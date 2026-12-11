const crypto = require('crypto');

const idOf = (value) => String(value?._id ?? value ?? '');

/**
 * Deterministic seeded PRNG (SHA-256 stream) so equal-size merge leader picks
 * are genuinely random per project run (via random autofillSeed), yet stable
 * across reads during the 1-day notice window.
 */
function createSeededRandom(seed) {
  let counter = 0;
  const base = String(seed || 'default-seed');
  return () => {
    counter += 1;
    const digest = crypto.createHash('sha256').update(`${base}:${counter}`).digest();
    return digest.readUInt32BE(0) / 0x100000000;
  };
}

/**
 * Builds a clean snapshot of current teams & unassigned enrolled students
 * without running autofill (used when autofillEnabled is false).
 */
function buildManualReviewSnapshot({ project, teams, enrolledStudents, acceptedTeamIds = new Set() }) {
  const minTeamSize = Number(project.minTeamSize);
  const enrolledIds = new Set(enrolledStudents.map((s) => idOf(s._id ?? s.id)));
  const assignedIds = new Set();

  const planTeams = teams
    .filter((team) => team.status === 'Active')
    .map((team) => {
      const tid = idOf(team._id ?? team.id);
      const memberIds = [...new Set((team.members || []).map((m) => idOf(m.studentId ?? m)).filter((sid) => enrolledIds.has(sid)))];
      memberIds.forEach((sid) => assignedIds.add(sid));
      const accepted = Boolean(team.acceptedUnderMin || acceptedTeamIds.has(tid));
      const underMin = memberIds.length < minTeamSize;
      return {
        id: tid,
        isNew: false,
        name: team.name,
        visibility: team.visibility || 'Public',
        leaderId: memberIds.includes(idOf(team.leaderId)) ? idOf(team.leaderId) : (memberIds[0] || idOf(team.leaderId)),
        memberIds,
        originalMemberIds: [...memberIds],
        origin: team.origin || 'student',
        acceptedUnderMin: accepted,
        proposedAction: accepted && underMin ? 'accept_small' : 'keep',
        mergeTargetTeamId: null,
        mergeTargetTeamName: null,
        mergedFromTeamNames: [],
        leaderSelectionReason: null,
        note: underMin && !accepted
          ? `Under minimum size (${memberIds.length}/${minTeamSize}). Autofill is off; awaiting Coordinator decision.`
          : '',
      };
    });

  const unassignedStudentIds = enrolledStudents
    .map((s) => idOf(s._id ?? s.id))
    .filter((sid) => !assignedIds.has(sid));

  const warnings = [];
  const underMinCount = planTeams.filter((t) => t.memberIds.length < minTeamSize && !t.acceptedUnderMin).length;
  if (underMinCount > 0) {
    warnings.push(`${underMinCount} team${underMinCount === 1 ? '' : 's'} remain under the minimum size of ${minTeamSize}.`);
  }
  if (unassignedStudentIds.length > 0) {
    warnings.push(`${unassignedStudentIds.length} enrolled student${unassignedStudentIds.length === 1 ? '' : 's'} are not in a team.`);
  }

  return {
    generatedAt: new Date().toISOString(),
    autofillEnabled: false,
    seed: project.autofillSeed || '',
    teams: planTeams,
    memberMoves: [],
    unassignedStudentIds,
    warnings,
  };
}

/**
 * Pure post-deadline autofill, merge, and breakup planner.
 *
 * Rules implemented strictly in order:
 * 1. Respect teams manually accepted under minimum size (`acceptedUnderMin`).
 * 2. Merge incomplete teams (`size < minTeamSize`) with other incomplete teams
 *    whose combined size fits `<= maxTeamSize` (pairs exceeding maxTeamSize are
 *    never merged). Larger team stays intact & keeps leader; equal-sized teams
 *    pick the surviving leader randomly (deterministic via persisted seed).
 * 3. Place unassigned enrolled students (explicit autofill opt-ins first, then
 *    remaining ungrouped enrolled students):
 *    - ALWAYS prioritize filling incomplete teams (`size < minTeamSize`) first.
 *    - Then form new autofill teams if `>= minTeamSize` solo students remain,
 *      or distribute remaining solo students into teams with open seats.
 * 4. If any teams are STILL under `minTeamSize`, break up the SMALLEST teams
 *    first and distribute their members into larger incomplete teams first,
 *    then valid teams with spare seats (`< maxTeamSize`).
 */
function computeAutofillPlan({
  project,
  teams,
  enrolledStudents,
  autofillOptIns = [],
  randomSeed,
  acceptedTeamIds = new Set(),
}) {
  if (!project.autofillEnabled) {
    return buildManualReviewSnapshot({ project, teams, enrolledStudents, acceptedTeamIds });
  }

  const minTeamSize = Number(project.minTeamSize);
  const maxTeamSize = Number(project.maxTeamSize);
  const seed = randomSeed || project.autofillSeed || crypto.randomBytes(16).toString('hex');
  const rng = createSeededRandom(seed);

  const enrolledIds = new Set(enrolledStudents.map((s) => idOf(s._id ?? s.id)));
  const assignedIds = new Set();

  // Build mutable working team nodes.
  const working = teams
    .filter((team) => team.status === 'Active')
    .map((team) => {
      const tid = idOf(team._id ?? team.id);
      const memberIds = [...new Set((team.members || []).map((m) => idOf(m.studentId ?? m)).filter((sid) => enrolledIds.has(sid)))];
      memberIds.forEach((sid) => assignedIds.add(sid));
      const accepted = Boolean(team.acceptedUnderMin || acceptedTeamIds.has(tid));
      return {
        id: tid,
        isNew: false,
        name: team.name,
        visibility: team.visibility || 'Public',
        leaderId: memberIds.includes(idOf(team.leaderId)) ? idOf(team.leaderId) : (memberIds[0] || idOf(team.leaderId)),
        memberIds: [...memberIds],
        originalMemberIds: [...memberIds],
        origin: team.origin || 'student',
        acceptedUnderMin: accepted,
        proposedAction: accepted && memberIds.length < minTeamSize ? 'accept_small' : 'keep',
        mergeTargetTeamId: null,
        mergeTargetTeamName: null,
        mergedFromTeamNames: [],
        leaderSelectionReason: null,
        note: accepted && memberIds.length < minTeamSize ? 'Accepted under minimum size by Coordinator.' : '',
        active: memberIds.length > 0,
      };
    })
    .filter((t) => t.active);

  const teamById = new Map(working.map((t) => [t.id, t]));
  const memberMoves = [];
  const warnings = [];

  // Ordered unassigned student pool: explicit autofill opt-ins first (FIFO), then other ungrouped enrolled students.
  const optInOrder = [...(autofillOptIns || [])]
    .sort((a, b) => new Date(a.optedInAt || 0).getTime() - new Date(b.optedInAt || 0).getTime())
    .map((entry) => idOf(entry.studentId));

  const optInSet = new Set(optInOrder);
  const soloPool = [];
  for (const sid of optInOrder) {
    if (enrolledIds.has(sid) && !assignedIds.has(sid) && !soloPool.includes(sid)) {
      soloPool.push(sid);
    }
  }
  for (const student of enrolledStudents) {
    const sid = idOf(student._id ?? student.id);
    if (!assignedIds.has(sid) && !optInSet.has(sid)) {
      soloPool.push(sid);
    }
  }

  const isEligibleIncomplete = (team) =>
    team.active && !team.acceptedUnderMin && team.memberIds.length > 0 && team.memberIds.length < minTeamSize;

  // ------------------------------------------------------------------ Stage 1: Merge incomplete teams
  let merged = true;
  while (merged) {
    merged = false;
    const incomplete = working
      .filter(isEligibleIncomplete)
      .sort((a, b) => b.memberIds.length - a.memberIds.length || a.name.localeCompare(b.name));

    if (incomplete.length < 2) break;

    let bestPair = null;
    for (let i = 0; i < incomplete.length; i += 1) {
      for (let j = i + 1; j < incomplete.length; j += 1) {
        const a = incomplete[i];
        const b = incomplete[j];
        const combined = a.memberIds.length + b.memberIds.length;
        if (combined > maxTeamSize) continue; // Exceeds max -> not a suitable candidate.

        const reachesMin = combined >= minTeamSize ? 1 : 0;
        const closeness = reachesMin ? maxTeamSize - combined : minTeamSize - combined;
        const candidate = { a, b, combined, reachesMin, closeness };
        if (
          !bestPair ||
          candidate.reachesMin > bestPair.reachesMin ||
          (candidate.reachesMin === bestPair.reachesMin && candidate.combined > bestPair.combined)
        ) {
          bestPair = candidate;
        }
      }
    }

    if (!bestPair) break;

    const { a, b } = bestPair;
    let host;
    let guest;
    let reason;

    if (a.memberIds.length > b.memberIds.length) {
      host = a;
      guest = b;
      reason = `Larger team (${host.name}, ${host.memberIds.length} members) kept its leader over ${guest.name} (${guest.memberIds.length}).`;
    } else if (b.memberIds.length > a.memberIds.length) {
      host = b;
      guest = a;
      reason = `Larger team (${host.name}, ${host.memberIds.length} members) kept its leader over ${guest.name} (${guest.memberIds.length}).`;
    } else {
      // Equal member count -> random leader choice (persisted via seed).
      const pickA = rng() < 0.5;
      host = pickA ? a : b;
      guest = pickA ? b : a;
      reason = `Equal team size (${host.memberIds.length} members each) — ${host.name}'s leader was randomly selected.`;
    }

    const movingMembers = [...guest.memberIds];
    for (const sid of movingMembers) {
      if (!host.memberIds.includes(sid)) host.memberIds.push(sid);
      memberMoves.push({
        studentId: sid,
        fromTeamId: guest.id,
        fromTeamName: guest.name,
        toTeamId: host.id,
        toTeamName: host.name,
        reason: 'merge',
      });
    }

    host.proposedAction = 'receive_merge';
    host.mergedFromTeamNames.push(guest.name);
    host.leaderSelectionReason = reason;
    host.note = `Absorbs ${host.mergedFromTeamNames.join(', ')}. ${reason}`;

    guest.memberIds = [];
    guest.active = false;
    guest.proposedAction = 'merge_into';
    guest.mergeTargetTeamId = host.id;
    guest.mergeTargetTeamName = host.name;
    guest.leaderSelectionReason = reason;
    guest.note = `Merges into ${host.name}. ${reason}`;

    merged = true;
  }

  // ------------------------------------------------------------------ Stage 2: Place unassigned students
  // Pass 2a: ALWAYS prioritize incomplete teams first to help them reach minTeamSize.
  while (soloPool.length > 0) {
    const incomplete = working
      .filter((t) => isEligibleIncomplete(t) && t.memberIds.length < maxTeamSize)
      .sort(
        (a, b) =>
          (minTeamSize - a.memberIds.length) - (minTeamSize - b.memberIds.length) ||
          b.memberIds.length - a.memberIds.length ||
          a.name.localeCompare(b.name)
      );
    if (!incomplete.length) break;

    const target = incomplete[0];
    const sid = soloPool.shift();
    target.memberIds.push(sid);
    memberMoves.push({
      studentId: sid,
      fromTeamId: null,
      fromTeamName: null,
      toTeamId: target.id,
      toTeamName: target.name,
      reason: 'autofill_fill',
    });
  }

  // Pass 2b: Remaining solo students -> fill existing teams with open seats OR form new autofill teams.
  let autofillTeamSeq = 1;
  while (soloPool.length > 0) {
    const openTeams = working
      .filter((t) => t.active && !t.acceptedUnderMin && t.memberIds.length < maxTeamSize)
      .sort((a, b) => a.memberIds.length - b.memberIds.length || a.name.localeCompare(b.name));

    if (openTeams.length > 0) {
      const target = openTeams[0];
      const sid = soloPool.shift();
      target.memberIds.push(sid);
      memberMoves.push({
        studentId: sid,
        fromTeamId: null,
        fromTeamName: null,
        toTeamId: target.id,
        toTeamName: target.name,
        reason: 'autofill_fill',
      });
    } else if (soloPool.length >= minTeamSize) {
      // Create a balanced new autofill team of size [minTeamSize..maxTeamSize].
      const remaining = soloPool.length;
      const numTeams = Math.ceil(remaining / maxTeamSize);
      const size = Math.max(minTeamSize, Math.min(maxTeamSize, Math.ceil(remaining / numTeams)));
      const chunk = soloPool.splice(0, size);
      const newId = `autofill-${autofillTeamSeq}`;
      const newName = `Autofill Team ${autofillTeamSeq}`;
      autofillTeamSeq += 1;
      const newTeam = {
        id: newId,
        isNew: true,
        name: newName,
        visibility: 'Public',
        leaderId: chunk[0],
        memberIds: [...chunk],
        originalMemberIds: [],
        origin: 'autofill',
        acceptedUnderMin: false,
        proposedAction: 'new_autofill_team',
        mergeTargetTeamId: null,
        mergeTargetTeamName: null,
        mergedFromTeamNames: [],
        leaderSelectionReason: 'Created automatically from unassigned students.',
        note: `New autofill team with ${chunk.length} members.`,
        active: true,
      };
      working.push(newTeam);
      teamById.set(newTeam.id, newTeam);
      for (const sid of chunk) {
        memberMoves.push({
          studentId: sid,
          fromTeamId: null,
          fromTeamName: null,
          toTeamId: newTeam.id,
          toTeamName: newTeam.name,
          reason: 'autofill_new_team',
        });
      }
    } else {
      // Fewer than minTeamSize solo students left and all existing teams are full.
      break;
    }
  }

  // ------------------------------------------------------------------ Stage 3: Break up still-incomplete teams (smallest first)
  let brokeUp = true;
  while (brokeUp) {
    brokeUp = false;
    const incomplete = working
      .filter(isEligibleIncomplete)
      .sort((a, b) => a.memberIds.length - b.memberIds.length || a.name.localeCompare(b.name));

    if (!incomplete.length) break;

    const smallest = incomplete[0];
    const recipients = working.filter((t) => t.active && t.id !== smallest.id && !t.acceptedUnderMin && t.memberIds.length < maxTeamSize);
    const totalSpareSeats = recipients.reduce((sum, t) => sum + (maxTeamSize - t.memberIds.length), 0);

    if (totalSpareSeats === 0) break;

    const membersToMove = [...smallest.memberIds];
    const placedHere = [];
    const leftover = [];

    for (const sid of membersToMove) {
      // Prioritize larger incomplete teams first, then valid teams with spare seats.
      const candidates = working
        .filter((t) => t.active && t.id !== smallest.id && !t.acceptedUnderMin && t.memberIds.length < maxTeamSize)
        .sort((a, b) => {
          const aInc = a.memberIds.length < minTeamSize ? 1 : 0;
          const bInc = b.memberIds.length < minTeamSize ? 1 : 0;
          if (aInc !== bInc) return bInc - aInc;
          if (aInc === 1) return b.memberIds.length - a.memberIds.length || a.name.localeCompare(b.name);
          return a.memberIds.length - b.memberIds.length || a.name.localeCompare(b.name);
        });

      if (!candidates.length) {
        leftover.push(sid);
        continue;
      }

      const dest = candidates[0];
      dest.memberIds.push(sid);
      placedHere.push({ sid, dest });
      memberMoves.push({
        studentId: sid,
        fromTeamId: smallest.id,
        fromTeamName: smallest.name,
        toTeamId: dest.id,
        toTeamName: dest.name,
        reason: 'breakup_reassign',
      });
    }

    if (leftover.length === 0) {
      smallest.memberIds = [];
      smallest.active = false;
      smallest.proposedAction = 'break_up';
      const targetNames = [...new Set(placedHere.map((p) => p.dest.name))];
      smallest.note = `Broken up (smallest incomplete team). Members moved to: ${targetNames.join(', ')}.`;
      brokeUp = true;
    } else {
      // Partial breakup if total course capacity wasn't enough to absorb every member.
      smallest.memberIds = leftover;
      smallest.proposedAction = 'break_up';
      smallest.note = `Partially broken up — ${leftover.length} member${leftover.length === 1 ? '' : 's'} still need manual Coordinator placement.`;
      warnings.push(
        `Team "${smallest.name}" could not be fully absorbed within the maximum team size (${maxTeamSize}). Coordinator manual adjustment is needed.`
      );
      break;
    }
  }

  // Final pass: if any teams still remain under minimum size or solo students couldn't fit, surface clear warnings.
  for (const team of working) {
    if (team.active && team.memberIds.length < minTeamSize && !team.acceptedUnderMin) {
      warnings.push(
        `Team "${team.name}" still has ${team.memberIds.length}/${minTeamSize} members and could not be merged or absorbed. Accept as a small team or adjust manually during the 1-day notice.`
      );
    }
  }
  if (soloPool.length > 0) {
    warnings.push(
      `${soloPool.length} unassigned student${soloPool.length === 1 ? '' : 's'} could not be placed without exceeding max team size (${maxTeamSize}) or creating an under-minimum team. Coordinator adjustment needed.`
    );
  }

  const serializedTeams = working.map(({ active, ...rest }) => {
    // Ensure leaderId stays a current member when team is still active.
    if (rest.memberIds.length > 0 && !rest.memberIds.includes(rest.leaderId)) {
      rest.leaderId = rest.memberIds[0];
    }
    return rest;
  });

  return {
    generatedAt: new Date().toISOString(),
    autofillEnabled: true,
    seed,
    teams: serializedTeams,
    memberMoves,
    unassignedStudentIds: [...soloPool],
    warnings,
  };
}

/**
 * Rebuilds warning list after a Coordinator manual override on `proposedPlan`.
 */
function recomputePlanWarnings(plan, minTeamSize, maxTeamSize) {
  const warnings = [];
  for (const team of plan.teams) {
    if (team.memberIds.length === 0) continue;
    if (team.memberIds.length < minTeamSize && !team.acceptedUnderMin) {
      warnings.push(`Team "${team.name}" is below the minimum size (${team.memberIds.length}/${minTeamSize}).`);
    }
    if (team.memberIds.length > maxTeamSize) {
      warnings.push(`Team "${team.name}" exceeds the maximum size (${team.memberIds.length}/${maxTeamSize}) by Coordinator override.`);
    }
  }
  if (plan.unassignedStudentIds.length > 0) {
    warnings.push(
      `${plan.unassignedStudentIds.length} enrolled student${plan.unassignedStudentIds.length === 1 ? '' : 's'} remain unassigned.`
    );
  }
  plan.warnings = warnings;
  return plan;
}

/**
 * Applies a Coordinator manual override to `project.proposedPlan` during the 1-day Notice window.
 */
function applyCoordinatorOverride({ project, teams, enrolledStudents, autofillOptIns, command, actorId }) {
  const minTeamSize = Number(project.minTeamSize);
  const maxTeamSize = Number(project.maxTeamSize);
  const enrolledIds = new Set(enrolledStudents.map((s) => idOf(s._id ?? s.id)));

  const currentPlan = project.proposedPlan
    ? JSON.parse(JSON.stringify(project.proposedPlan))
    : computeAutofillPlan({ project, teams, enrolledStudents, autofillOptIns });

  const fail = (status, message) => Object.assign(new Error(message), { status });
  const findTeam = (teamId) => currentPlan.teams.find((t) => t.id === String(teamId));

  const action = command?.action;
  let summary = '';

  if (action === 'rerun_autofill') {
    const lockedAccepted = new Set(
      currentPlan.teams.filter((t) => t.acceptedUnderMin && !t.isNew).map((t) => t.id)
    );
    const next = computeAutofillPlan({
      project,
      teams,
      enrolledStudents,
      autofillOptIns,
      randomSeed: project.autofillSeed,
      acceptedTeamIds: lockedAccepted,
    });
    next.lastEditedBy = idOf(actorId);
    next.lastEditedAt = new Date().toISOString();
    return { plan: next, summary: 'Re-ran autofill preview while preserving Coordinator-accepted small teams.' };
  }

  if (action === 'accept_small') {
    const teamId = String(command.teamId || '');
    const target = findTeam(teamId);
    if (!target) throw fail(404, 'Team not found in the notice plan.');

    // If the team was merged into/received a merge or broken up in the auto-plan,
    // restore it at its original size as accepted and re-run autofill around it.
    if (
      !target.isNew &&
      target.originalMemberIds.length > 0 &&
      (target.memberIds.length === 0 || target.proposedAction === 'receive_merge')
    ) {
      const lockedAccepted = new Set(
        currentPlan.teams.filter((t) => t.acceptedUnderMin && !t.isNew).map((t) => t.id)
      );
      lockedAccepted.add(teamId);
      const next = computeAutofillPlan({
        project,
        teams,
        enrolledStudents,
        autofillOptIns,
        randomSeed: project.autofillSeed,
        acceptedTeamIds: lockedAccepted,
      });
      next.lastEditedBy = idOf(actorId);
      next.lastEditedAt = new Date().toISOString();
      return {
        plan: next,
        summary: `Accepted "${target.name}" as a small team (${target.originalMemberIds.length} members) and updated the notice plan.`,
      };
    }

    target.acceptedUnderMin = true;
    target.proposedAction = 'accept_small';
    target.mergeTargetTeamId = null;
    target.mergeTargetTeamName = null;
    target.note = `Accepted under minimum size (${target.memberIds.length}/${minTeamSize}) by Coordinator.`;
    summary = `Accepted "${target.name}" as a small team (${target.memberIds.length} members).`;
  } else if (action === 'merge_teams') {
    const source = findTeam(command.sourceTeamId);
    const target = findTeam(command.targetTeamId);
    if (!source || !target) throw fail(404, 'Both source and target teams must exist in the plan.');
    if (source.id === target.id) throw fail(400, 'Choose two different teams to merge.');
    if (source.memberIds.length === 0 || target.memberIds.length === 0) {
      throw fail(409, 'Both teams must currently have members to merge.');
    }
    const moving = [...source.memberIds];
    for (const sid of moving) {
      if (!target.memberIds.includes(sid)) target.memberIds.push(sid);
      currentPlan.memberMoves.push({
        studentId: sid,
        fromTeamId: source.id,
        fromTeamName: source.name,
        toTeamId: target.id,
        toTeamName: target.name,
        reason: 'manual',
      });
    }
    if (command.leaderId && target.memberIds.includes(String(command.leaderId))) {
      target.leaderId = String(command.leaderId);
    }
    target.proposedAction = 'receive_merge';
    target.mergedFromTeamNames = [...new Set([...(target.mergedFromTeamNames || []), source.name])];
    target.note = `Coordinator merged ${source.name} into ${target.name}.`;

    source.memberIds = [];
    source.acceptedUnderMin = false;
    source.proposedAction = 'merge_into';
    source.mergeTargetTeamId = target.id;
    source.mergeTargetTeamName = target.name;
    source.note = `Coordinator merged this team into ${target.name}.`;
    summary = `Merged "${source.name}" into "${target.name}".`;
  } else if (action === 'break_up_team') {
    const target = findTeam(command.teamId);
    if (!target) throw fail(404, 'Team not found in the notice plan.');
    if (target.memberIds.length === 0) throw fail(409, 'This team has no remaining members to break up.');
    const assignments = command.assignments && typeof command.assignments === 'object' ? command.assignments : {};
    const moved = [...target.memberIds];
    target.memberIds = [];
    target.acceptedUnderMin = false;
    target.proposedAction = 'break_up';
    const destNames = new Set();

    for (const sid of moved) {
      const destId = assignments[sid] ? String(assignments[sid]) : null;
      if (destId && destId !== target.id) {
        const dest = findTeam(destId);
        if (!dest || dest.memberIds.length === 0) throw fail(400, 'Selected destination team is not active.');
        if (!dest.memberIds.includes(sid)) dest.memberIds.push(sid);
        destNames.add(dest.name);
        currentPlan.memberMoves.push({
          studentId: sid,
          fromTeamId: target.id,
          fromTeamName: target.name,
          toTeamId: dest.id,
          toTeamName: dest.name,
          reason: 'manual',
        });
      } else if (!currentPlan.unassignedStudentIds.includes(sid)) {
        currentPlan.unassignedStudentIds.push(sid);
      }
    }

    target.note = destNames.size
      ? `Broken up by Coordinator. Members moved to: ${[...destNames].join(', ')}.`
      : 'Broken up by Coordinator. Members moved to unassigned pool.';
    summary = `Broke up team "${target.name}".`;
  } else if (action === 'move_member') {
    const sid = String(command.studentId || '');
    if (!enrolledIds.has(sid)) throw fail(404, 'Student is not enrolled in this course offering.');
    const toTeamId = command.toTeamId ? String(command.toTeamId) : null;
    const dest = toTeamId ? findTeam(toTeamId) : null;
    if (toTeamId && !dest) throw fail(404, 'Destination team not found.');

    const from = currentPlan.teams.find((t) => t.memberIds.includes(sid)) || null;
    if (from && dest && from.id === dest.id) {
      return { plan: currentPlan, summary: 'Student is already in that team.' };
    }

    if (from) {
      from.memberIds = from.memberIds.filter((id) => id !== sid);
      if (from.memberIds.length === 0) {
        from.proposedAction = 'break_up';
        from.acceptedUnderMin = false;
        from.note = 'All members moved by Coordinator.';
      } else if (from.leaderId === sid) {
        from.leaderId = from.memberIds[0];
      }
    } else {
      currentPlan.unassignedStudentIds = currentPlan.unassignedStudentIds.filter((id) => id !== sid);
    }

    if (dest) {
      if (!dest.memberIds.includes(sid)) dest.memberIds.push(sid);
      if (dest.proposedAction === 'break_up' || dest.proposedAction === 'merge_into') {
        dest.proposedAction = 'keep';
        dest.mergeTargetTeamId = null;
        dest.mergeTargetTeamName = null;
      }
      if (!dest.leaderId || !dest.memberIds.includes(dest.leaderId)) dest.leaderId = sid;
      currentPlan.memberMoves.push({
        studentId: sid,
        fromTeamId: from ? from.id : null,
        fromTeamName: from ? from.name : null,
        toTeamId: dest.id,
        toTeamName: dest.name,
        reason: 'manual',
      });
      summary = `Moved student into "${dest.name}".`;
    } else {
      if (!currentPlan.unassignedStudentIds.includes(sid)) currentPlan.unassignedStudentIds.push(sid);
      summary = 'Moved student to unassigned pool.';
    }
  } else if (action === 'set_leader') {
    const target = findTeam(command.teamId);
    const leaderId = String(command.leaderId || '');
    if (!target) throw fail(404, 'Team not found.');
    if (!target.memberIds.includes(leaderId)) throw fail(400, 'Chosen leader must be a member of the team.');
    target.leaderId = leaderId;
    target.leaderSelectionReason = 'Leader assigned by Coordinator.';
    summary = `Updated team leader for "${target.name}".`;
  } else if (action === 'create_team') {
    const name = String(command.name || '').trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 80) throw fail(400, 'Team name must be between 2 and 80 characters.');
    if (currentPlan.teams.some((t) => t.memberIds.length > 0 && t.name.toLowerCase() === name.toLowerCase())) {
      throw fail(409, 'Another active team already uses that name.');
    }
    const rawMembers = [...new Set((command.memberIds || []).map(String))].filter((sid) => enrolledIds.has(sid));
    if (!rawMembers.length) throw fail(400, 'Select at least one enrolled student for the new team.');

    // Remove selected students from any prior teams or unassigned pool.
    for (const sid of rawMembers) {
      const prior = currentPlan.teams.find((t) => t.memberIds.includes(sid));
      if (prior) {
        prior.memberIds = prior.memberIds.filter((id) => id !== sid);
        if (prior.memberIds.length === 0) {
          prior.proposedAction = 'break_up';
          prior.acceptedUnderMin = false;
        } else if (prior.leaderId === sid) {
          prior.leaderId = prior.memberIds[0];
        }
      }
      currentPlan.unassignedStudentIds = currentPlan.unassignedStudentIds.filter((id) => id !== sid);
    }

    const newId = `manual-${crypto.randomBytes(4).toString('hex')}`;
    const leaderId = command.leaderId && rawMembers.includes(String(command.leaderId))
      ? String(command.leaderId)
      : rawMembers[0];
    const accepted = rawMembers.length < minTeamSize ? Boolean(command.acceptUnderMin) : false;

    currentPlan.teams.push({
      id: newId,
      isNew: true,
      name,
      visibility: command.visibility === 'Private' ? 'Private' : 'Public',
      leaderId,
      memberIds: rawMembers,
      originalMemberIds: [],
      origin: 'coordinator',
      acceptedUnderMin: accepted,
      proposedAction: accepted ? 'accept_small' : 'keep',
      mergeTargetTeamId: null,
      mergeTargetTeamName: null,
      mergedFromTeamNames: [],
      leaderSelectionReason: 'Created manually by Coordinator.',
      note: 'Created manually by Coordinator during notice period.',
    });
    for (const sid of rawMembers) {
      currentPlan.memberMoves.push({
        studentId: sid,
        fromTeamId: null,
        fromTeamName: null,
        toTeamId: newId,
        toTeamName: name,
        reason: 'manual',
      });
    }
    summary = `Created team "${name}" with ${rawMembers.length} member${rawMembers.length === 1 ? '' : 's'}.`;
  } else {
    throw fail(400, 'Unsupported override action.');
  }

  recomputePlanWarnings(currentPlan, minTeamSize, maxTeamSize);
  currentPlan.lastEditedBy = idOf(actorId);
  currentPlan.lastEditedAt = new Date().toISOString();
  return { plan: currentPlan, summary };
}

/**
 * Computes a clear, student-facing notice status for one enrolled student.
 */
function buildNoticeStatusForStudent(plan, studentId, teamByIdMap = new Map()) {
  if (!plan) return null;
  const sid = String(studentId);
  const originalTeam = plan.teams.find((t) => (t.originalMemberIds || []).includes(sid)) || null;
  const finalTeam = plan.teams.find((t) => (t.memberIds || []).includes(sid)) || null;

  if (originalTeam && finalTeam && originalTeam.id === finalTeam.id) {
    if (finalTeam.proposedAction === 'accept_small') {
      return {
        kind: 'accepted_small',
        headline: `${finalTeam.name} is accepted as a small team`,
        detail: finalTeam.note || 'The Coordinator approved your team below the minimum size.',
        finalTeamId: finalTeam.id,
        finalTeamName: finalTeam.name,
      };
    }
    if (finalTeam.proposedAction === 'receive_merge') {
      return {
        kind: 'receiving_merge',
        headline: `${finalTeam.name} stays intact and absorbs ${(finalTeam.mergedFromTeamNames || []).join(', ')}`,
        detail: finalTeam.note || 'Smaller incomplete team(s) are scheduled to merge into yours.',
        finalTeamId: finalTeam.id,
        finalTeamName: finalTeam.name,
      };
    }
    return {
      kind: 'kept',
      headline: `${finalTeam.name} will stay intact`,
      detail: finalTeam.note || 'Your team meets the requirements and stays together.',
      finalTeamId: finalTeam.id,
      finalTeamName: finalTeam.name,
    };
  }

  if (originalTeam && originalTeam.proposedAction === 'merge_into') {
    const destName = finalTeam?.name || originalTeam.mergeTargetTeamName || 'another team';
    return {
      kind: 'merging_into',
      headline: `${originalTeam.name} will merge into ${destName}`,
      detail: originalTeam.note || `Your incomplete team is scheduled to merge into ${destName}.`,
      fromTeamId: originalTeam.id,
      fromTeamName: originalTeam.name,
      finalTeamId: finalTeam?.id || originalTeam.mergeTargetTeamId || null,
      finalTeamName: destName,
    };
  }

  if (originalTeam && originalTeam.proposedAction === 'break_up') {
    if (finalTeam) {
      return {
        kind: 'breaking_up',
        headline: `${originalTeam.name} will be broken up — you move to ${finalTeam.name}`,
        detail: originalTeam.note || `Your team could not be completed, so you are slated to join ${finalTeam.name}.`,
        fromTeamId: originalTeam.id,
        fromTeamName: originalTeam.name,
        finalTeamId: finalTeam.id,
        finalTeamName: finalTeam.name,
      };
    }
    return {
      kind: 'breaking_up',
      headline: `${originalTeam.name} is scheduled for breakup — awaiting Coordinator placement`,
      detail: originalTeam.note || 'The Coordinator will finalize your placement before the notice window ends.',
      fromTeamId: originalTeam.id,
      fromTeamName: originalTeam.name,
      finalTeamId: null,
      finalTeamName: null,
    };
  }

  if (!originalTeam && finalTeam) {
    return {
      kind: 'autofill_assigned',
      headline: `You are slated to join ${finalTeam.name}`,
      detail: finalTeam.isNew
        ? 'Autofill placed you into a new team with other unassigned classmates.'
        : `Autofill assigned you to ${finalTeam.name} to help complete the team.`,
      finalTeamId: finalTeam.id,
      finalTeamName: finalTeam.name,
    };
  }

  if (originalTeam && finalTeam && originalTeam.id !== finalTeam.id) {
    return {
      kind: 'moved',
      headline: `You were moved from ${originalTeam.name} to ${finalTeam.name}`,
      detail: 'Updated by the Coordinator during the 1-day notice period.',
      fromTeamId: originalTeam.id,
      fromTeamName: originalTeam.name,
      finalTeamId: finalTeam.id,
      finalTeamName: finalTeam.name,
    };
  }

  return {
    kind: 'unassigned',
    headline: 'You are currently unassigned',
    detail: plan.autofillEnabled
      ? 'No open team seat fit within the maximum size; the Coordinator will resolve your placement during the 1-day notice.'
      : 'Autofill is turned off for this project; the Coordinator will assign remaining students during the 1-day notice.',
    finalTeamId: null,
    finalTeamName: null,
  };
}

module.exports = {
  createSeededRandom,
  computeAutofillPlan,
  applyCoordinatorOverride,
  recomputePlanWarnings,
  buildNoticeStatusForStudent,
};
