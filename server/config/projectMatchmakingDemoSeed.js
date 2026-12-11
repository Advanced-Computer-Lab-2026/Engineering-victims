require('../models/Course');
require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const CourseProject = require('../models/CourseProject');
const ProjectTeam = require('../models/ProjectTeam');
const ProjectJoinRequest = require('../models/ProjectJoinRequest');
const ProjectMatchmakingAuditEvent = require('../models/ProjectMatchmakingAuditEvent');
const User = require('../models/User');
const { getEnrolledStudentsForOffering } = require('../services/projectEnrollmentService');
const { computeAutofillPlan } = require('../services/projectAutofillService');

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Rich, idempotent demo seeder for Group Project Matchmaking.
 *
 * Replaces only its own `project-demo:*` fixtures and populates up to 12
 * published course offerings across every major/semester cohort and every
 * lifecycle stage (`Draft`, `Open` with Autofill ON/OFF, `1-Day Notice` with
 * Autofill ON/OFF, and `Finalized`), while keeping remaining offerings free
 * so Coordinators can also test creating projects from scratch.
 */
async function seedProjectMatchmakingDemo({ now = new Date() } = {}) {
  const coordinator = await User.findOne({ role: 'Coordinator', isActive: true }).lean();
  if (!coordinator) return { projects: 0, teams: 0, details: [] };

  // Remove only our own demo fixtures so re-running is completely safe and idempotent.
  const existingDemo = await CourseProject.find({ demoKey: /^project-demo:/ }).select('_id').lean();
  if (existingDemo.length) {
    const ids = existingDemo.map((p) => p._id);
    await Promise.all([
      ProjectMatchmakingAuditEvent.deleteMany({ projectId: { $in: ids } }),
      ProjectJoinRequest.deleteMany({ projectId: { $in: ids } }),
      ProjectTeam.deleteMany({ projectId: { $in: ids } }),
      CourseProject.deleteMany({ _id: { $in: ids } }),
    ]);
  }

  const offerings = await CourseOffering.find({ publicationStatus: 'Published' })
    .populate('courseId', 'code name isActive')
    .populate('termId', 'academicYear season')
    .lean();

  const pool = [];
  for (const offering of offerings) {
    if (!offering.courseId || offering.courseId.isActive === false || !offering.termId) continue;
    const existsOther = await CourseProject.exists({ offeringId: offering._id });
    if (existsOther) continue;
    const enrolled = await getEnrolledStudentsForOffering(offering._id);
    if (enrolled.length >= 4) {
      pool.push({ offering, enrolled, code: offering.courseId.code });
    }
  }

  pool.sort((a, b) => b.enrolled.length - a.enrolled.length || a.code.localeCompare(b.code));
  if (!pool.length) return { projects: 0, teams: 0, details: [] };

  const usedOfferingIds = new Set();
  const pickCandidate = (preferredCodes = [], minEnrolled = 4) => {
    for (const code of preferredCodes) {
      const hit = pool.find(
        (c) => c.code === code && c.enrolled.length >= minEnrolled && !usedOfferingIds.has(String(c.offering._id))
      );
      if (hit) {
        usedOfferingIds.add(String(hit.offering._id));
        return hit;
      }
    }
    const fallback = pool.find(
      (c) => c.enrolled.length >= minEnrolled && !usedOfferingIds.has(String(c.offering._id))
    );
    if (fallback) {
      usedOfferingIds.add(String(fallback.offering._id));
      return fallback;
    }
    return null;
  };

  let projectCount = 0;
  let teamCount = 0;
  const details = [];

  const createOpenRich = async ({
    key,
    preferredCodes,
    minEnrolled,
    titleSuffix,
    description,
    minTeamSize,
    maxTeamSize,
    autofillEnabled,
    daysAhead,
    teamSpecs,
    pendingSpec,
    optInIndexes = [],
  }) => {
    const picked = pickCandidate(preferredCodes, minEnrolled);
    if (!picked) return;
    const { offering, enrolled } = picked;
    const deadline = new Date(now.getTime() + daysAhead * DAY_MS);

    const optIns = autofillEnabled
      ? optInIndexes
          .filter((idx) => enrolled[idx])
          .map((idx, n) => ({ studentId: enrolled[idx]._id, optedInAt: new Date(now.getTime() - (n + 1) * HOUR_MS) }))
      : [];

    const project = await CourseProject.create({
      offeringId: offering._id,
      courseId: offering.courseId._id,
      termId: offering.termId._id,
      title: `${offering.courseId.name} — ${titleSuffix}`,
      description,
      minTeamSize,
      maxTeamSize,
      autofillEnabled,
      formationDeadline: deadline,
      noticeWindowHours: 24,
      status: 'Open',
      publishedAt: new Date(now.getTime() - DAY_MS),
      autofillOptIns: optIns,
      createdBy: coordinator._id,
      demoKey: `project-demo:${key}`,
    });
    projectCount += 1;

    const createdTeams = [];
    for (let i = 0; i < teamSpecs.length; i += 1) {
      const spec = teamSpecs[i];
      const memberStudents = spec.indexes.map((idx) => enrolled[idx]).filter(Boolean);
      if (!memberStudents.length) continue;
      const team = await ProjectTeam.create({
        projectId: project._id,
        name: spec.name,
        visibility: spec.visibility,
        joinCode: spec.visibility === 'Private' ? spec.joinCode : null,
        leaderId: memberStudents[0]._id,
        members: memberStudents.map((stu, mIdx) => ({
          studentId: stu._id,
          joinedAt: new Date(now.getTime() - (20 - mIdx * 2) * HOUR_MS),
          addedBy: mIdx === 0 ? 'creator' : spec.visibility === 'Private' ? 'code_approval' : 'join',
        })),
        status: 'Active',
        origin: 'student',
        demoKey: `project-demo:${key}:t${i + 1}`,
      });
      createdTeams.push(team);
      teamCount += 1;
    }

    if (pendingSpec && createdTeams[pendingSpec.teamIndex] && enrolled[pendingSpec.studentIndex]) {
      await ProjectJoinRequest.create({
        projectId: project._id,
        teamId: createdTeams[pendingSpec.teamIndex]._id,
        studentId: enrolled[pendingSpec.studentIndex]._id,
        status: 'Pending',
      });
    }

    await ProjectMatchmakingAuditEvent.create({
      projectId: project._id,
      actor: coordinator._id,
      actorName: coordinator.fullName,
      actorRole: coordinator.role,
      action: 'project.published',
      summary: `Published "${project.title}" (size ${minTeamSize}–${maxTeamSize}, autofill ${autofillEnabled ? 'ON' : 'OFF'}).`,
    });

    details.push({
      code: offering.courseId.code,
      status: 'Open',
      autofill: autofillEnabled,
      enrolled: enrolled.length,
      teams: createdTeams.length,
      privateCodes: teamSpecs.filter((s) => s.visibility === 'Private').map((s) => `${s.name}: ${s.joinCode}`),
    });
  };

  const createNoticeRich = async ({
    key,
    preferredCodes,
    minEnrolled,
    titleSuffix,
    description,
    minTeamSize,
    maxTeamSize,
    autofillEnabled,
    seed,
    teamSpecs,
    optInIndexes = [],
  }) => {
    const picked = pickCandidate(preferredCodes, minEnrolled);
    if (!picked) return;
    const { offering, enrolled } = picked;
    const deadline = new Date(now.getTime() - 2 * HOUR_MS);
    const noticeEndsAt = new Date(deadline.getTime() + 24 * HOUR_MS);

    const optIns = autofillEnabled
      ? optInIndexes
          .filter((idx) => enrolled[idx])
          .map((idx, n) => ({ studentId: enrolled[idx]._id, optedInAt: new Date(now.getTime() - (n + 5) * HOUR_MS) }))
      : [];

    const project = await CourseProject.create({
      offeringId: offering._id,
      courseId: offering.courseId._id,
      termId: offering.termId._id,
      title: `${offering.courseId.name} — ${titleSuffix}`,
      description,
      minTeamSize,
      maxTeamSize,
      autofillEnabled,
      formationDeadline: deadline,
      noticeWindowHours: 24,
      status: 'Notice',
      publishedAt: new Date(now.getTime() - 6 * DAY_MS),
      noticeStartedAt: deadline,
      noticeEndsAt,
      autofillSeed: seed,
      autofillOptIns: optIns,
      createdBy: coordinator._id,
      demoKey: `project-demo:${key}`,
    });
    projectCount += 1;

    const seededTeams = [];
    for (let i = 0; i < teamSpecs.length; i += 1) {
      const spec = teamSpecs[i];
      const memberStudents = spec.indexes.map((idx) => enrolled[idx]).filter(Boolean);
      if (!memberStudents.length) continue;
      const team = await ProjectTeam.create({
        projectId: project._id,
        name: spec.name,
        visibility: spec.visibility,
        joinCode: spec.visibility === 'Private' ? spec.joinCode : null,
        leaderId: memberStudents[0]._id,
        members: memberStudents.map((stu, mIdx) => ({
          studentId: stu._id,
          addedBy: mIdx === 0 ? 'creator' : 'join',
        })),
        status: 'Active',
        origin: 'student',
        demoKey: `project-demo:${key}:t${i + 1}`,
      });
      seededTeams.push(team);
      teamCount += 1;
    }

    const plan = computeAutofillPlan({
      project,
      teams: seededTeams.map((t) => t.toObject()),
      enrolledStudents: enrolled,
      autofillOptIns: optIns,
      randomSeed: seed,
    });
    project.proposedPlan = plan;
    project.markModified('proposedPlan');
    await project.save();

    await ProjectMatchmakingAuditEvent.create({
      projectId: project._id,
      actor: null,
      actorName: 'System',
      actorRole: 'System',
      action: 'notice.started',
      summary: `Formation deadline reached; 24h notice period started${autofillEnabled ? ' with autofill preview.' : ' (autofill OFF — awaiting Coordinator review).'}`,
    });

    details.push({
      code: offering.courseId.code,
      status: 'Notice',
      autofill: autofillEnabled,
      enrolled: enrolled.length,
      teams: seededTeams.length,
      warnings: plan.warnings.length,
    });
  };

  // =========================================================================
  // 1. OPEN (Autofill ON) — Largest course (CSEN 701, 19 enrolled)
  //    Full public team + open public teams + 2 private teams + pending request + opt-ins + ungrouped
  // =========================================================================
  await createOpenRich({
    key: 'open-csen701',
    preferredCodes: ['CSEN 701'],
    minEnrolled: 4,
    titleSuffix: 'Term Group Project',
    description:
      'Form teams of 3 to 4 students. Join an open public team, enter a private team code to request leader approval, host your own team, or opt into post-deadline autofill.',
    minTeamSize: 3,
    maxTeamSize: 4,
    autofillEnabled: true,
    daysAhead: 5,
    teamSpecs: [
      { name: 'Kernel Crafters', visibility: 'Public', indexes: [0, 1, 2, 3] }, // full 4/4
      { name: 'RTOS Runners', visibility: 'Public', indexes: [4, 5] },          // incomplete 2/4
      { name: 'FPGA Wizards', visibility: 'Public', indexes: [6, 7, 8] },       // valid 3/4, 1 seat left
      { name: 'Silicon Vault', visibility: 'Private', joinCode: 'DEMO-7011', indexes: [9, 10] },
      { name: 'Edge Nodes', visibility: 'Private', joinCode: 'DEMO-7012', indexes: [11, 12] },
    ],
    pendingSpec: { teamIndex: 3, studentIndex: 13 },
    optInIndexes: [14, 15],
  });

  // =========================================================================
  // 2. 1-DAY NOTICE (Autofill ON) — CSEN 503 (17 enrolled)
  //    Showcases equal-size merge, larger-absorbs-smaller, autofill fill, and smallest breakup!
  // =========================================================================
  await createNoticeRich({
    key: 'notice-csen503',
    preferredCodes: ['CSEN 503'],
    minEnrolled: 6,
    titleSuffix: 'Network Protocol Lab',
    description:
      'Formation closed. Inspect the 24-hour notice preview showing equal-size merges, autofill fills, and smallest-team breakups before finalization.',
    minTeamSize: 3,
    maxTeamSize: 4,
    autofillEnabled: true,
    seed: 'notice-seed-csen503',
    teamSpecs: [
      { name: 'Packet Sniffers', visibility: 'Public', indexes: [0, 1, 2] },   // valid 3/4
      { name: 'Alpha Routers', visibility: 'Public', indexes: [3, 4] },        // incomplete 2 -> equal merge
      { name: 'Beta Switches', visibility: 'Public', indexes: [5, 6] },        // incomplete 2 -> equal merge
      { name: 'TCP Guardians', visibility: 'Public', indexes: [7, 8] },        // incomplete 2 -> larger absorbs Solo
      { name: 'Solo Socket', visibility: 'Private', joinCode: 'SOLO-5031', indexes: [9] }, // incomplete 1
      { name: 'UDP Sparks', visibility: 'Public', indexes: [10, 11, 12] },     // valid 3/4
      { name: 'Tiny Ping', visibility: 'Private', joinCode: 'PING-5032', indexes: [13] }, // smallest incomplete -> breakup/fill
    ],
    optInIndexes: [14, 15],
  });

  // =========================================================================
  // 3. OPEN (Autofill ON) — CSEN 501 Data Base I (15 enrolled: Samy, Mariam, Laila, Omar...)
  // =========================================================================
  await createOpenRich({
    key: 'open-csen501',
    preferredCodes: ['CSEN 501'],
    minEnrolled: 4,
    titleSuffix: 'Database Engine Project',
    description:
      'Build a relational schema & query engine in teams of 2 to 4 students. Autofill is enabled for anyone still ungrouped after the deadline.',
    minTeamSize: 2,
    maxTeamSize: 4,
    autofillEnabled: true,
    daysAhead: 4,
    teamSpecs: [
      { name: 'B-Tree Builders', visibility: 'Public', indexes: [0, 1] },
      { name: 'Query Optimizers', visibility: 'Public', indexes: [2, 3, 4] },
      { name: 'Index Ninjas', visibility: 'Public', indexes: [5] },
      { name: 'ACID Squad', visibility: 'Private', joinCode: 'DEMO-5011', indexes: [6, 7] },
    ],
    pendingSpec: { teamIndex: 3, studentIndex: 8 },
    optInIndexes: [9, 10],
  });

  // =========================================================================
  // 4. OPEN (Autofill OFF) — CSEN 605 Digital System Design (17 enrolled)
  //    2-option student UI (Join / Host only — no Autofill option)
  // =========================================================================
  await createOpenRich({
    key: 'open-manual-csen605',
    preferredCodes: ['CSEN 605'],
    minEnrolled: 4,
    titleSuffix: 'Hardware Synthesis Project',
    description:
      'Self-formed teams only (autofill is turned off). Join an open public team, enter a private team code, or host your own team before the deadline.',
    minTeamSize: 2,
    maxTeamSize: 4,
    autofillEnabled: false,
    daysAhead: 6,
    teamSpecs: [
      { name: 'Logic Gates', visibility: 'Public', indexes: [0, 1, 2] },
      { name: 'Flip-Flop Crew', visibility: 'Public', indexes: [3, 4] },
      { name: 'Verilog Vault', visibility: 'Private', joinCode: 'DEMO-6051', indexes: [5, 6] },
    ],
    pendingSpec: { teamIndex: 2, studentIndex: 7 },
    optInIndexes: [],
  });

  // =========================================================================
  // 5. 1-DAY NOTICE (Autofill ON) — CSEN 703 Algorithms (15 enrolled)
  //    Second notice project for testing Coordinator overrides & Finalize now!
  // =========================================================================
  await createNoticeRich({
    key: 'notice-csen703',
    preferredCodes: ['CSEN 703'],
    minEnrolled: 6,
    titleSuffix: 'Algorithmic Optimization Challenge',
    description:
      'Team formation has closed. Review projected team merges and breakups during the 1-day notice period.',
    minTeamSize: 3,
    maxTeamSize: 4,
    autofillEnabled: true,
    seed: 'notice-seed-csen703',
    teamSpecs: [
      { name: 'Dynamic Programmers', visibility: 'Public', indexes: [0, 1, 2] },
      { name: 'Graph Walkers', visibility: 'Public', indexes: [3, 4, 5] },
      { name: 'Greedy Pair', visibility: 'Public', indexes: [6, 7] },
      { name: 'Divide & Conquer', visibility: 'Public', indexes: [8, 9] },
      { name: 'Lone Heuristic', visibility: 'Private', joinCode: 'HEUR-7031', indexes: [10] },
    ],
    optInIndexes: [11, 12],
  });

  // =========================================================================
  // 6. FINALIZED — CSEN 502 Theory of Computation (12 enrolled)
  //    Locked teams with Merged & Dissolved resolution summaries and audit trail
  // =========================================================================
  const finalizedPick = pickCandidate(['CSEN 502'], 6);
  if (finalizedPick) {
    const { offering, enrolled } = finalizedPick;
    const deadline = new Date(now.getTime() - 3 * DAY_MS);
    const noticeEndsAt = new Date(deadline.getTime() + 24 * HOUR_MS);

    const project = await CourseProject.create({
      offeringId: offering._id,
      courseId: offering.courseId._id,
      termId: offering.termId._id,
      title: `${offering.courseId.name} — Automata Compiler Project`,
      description: 'Finalized team rosters. All merges and autofill placements have been committed.',
      minTeamSize: 3,
      maxTeamSize: 4,
      autofillEnabled: true,
      formationDeadline: deadline,
      noticeWindowHours: 24,
      status: 'Finalized',
      publishedAt: new Date(now.getTime() - 8 * DAY_MS),
      noticeStartedAt: deadline,
      noticeEndsAt,
      finalizedAt: noticeEndsAt,
      autofillSeed: 'finalized-seed-csen502',
      createdBy: coordinator._id,
      demoKey: 'project-demo:finalized-csen502',
    });
    projectCount += 1;

    const f1 = await ProjectTeam.create({
      projectId: project._id,
      name: 'Turing Machines',
      visibility: 'Public',
      leaderId: enrolled[0]._id,
      members: enrolled.slice(0, 4).map((s, idx) => ({
        studentId: s._id,
        addedBy: idx < 2 ? 'creator' : 'autofill',
      })),
      status: 'Active',
      origin: 'student',
      resolutionSummary: {
        action: 'received_merge',
        note: 'Absorbed DFA Pair during 1-day notice autofill.',
      },
      demoKey: 'project-demo:finalized-csen502:t1',
    });

    await ProjectTeam.create({
      projectId: project._id,
      name: 'DFA Pair',
      visibility: 'Public',
      leaderId: enrolled[2]._id,
      members: [],
      status: 'Merged',
      origin: 'student',
      resolutionSummary: {
        action: 'merged_into',
        targetTeamId: f1._id,
        targetTeamName: f1.name,
        note: 'Equal team size (2 members each) — merged into Turing Machines.',
      },
      demoKey: 'project-demo:finalized-csen502:t2',
    });

    if (enrolled.length >= 8) {
      await ProjectTeam.create({
        projectId: project._id,
        name: 'Context-Free Crew',
        visibility: 'Private',
        joinCode: 'CFG-5021',
        leaderId: enrolled[4]._id,
        members: enrolled.slice(4, 8).map((s, idx) => ({
          studentId: s._id,
          addedBy: idx === 0 ? 'creator' : 'code_approval',
        })),
        status: 'Active',
        origin: 'student',
        resolutionSummary: { action: 'kept', note: 'Met minimum team size and stayed intact.' },
        demoKey: 'project-demo:finalized-csen502:t3',
      });
    }

    if (enrolled.length >= 10) {
      await ProjectTeam.create({
        projectId: project._id,
        name: 'Lambda Builders',
        visibility: 'Public',
        leaderId: enrolled[8]._id,
        members: enrolled.slice(8).map((s, idx) => ({
          studentId: s._id,
          addedBy: idx === 0 ? 'creator' : 'autofill',
        })),
        status: 'Active',
        acceptedUnderMin: enrolled.slice(8).length < 3,
        origin: 'autofill',
        resolutionSummary: {
          action: enrolled.slice(8).length < 3 ? 'accepted_small' : 'created_by_autofill',
          note: 'Finalized after 1-day notice review.',
        },
        demoKey: 'project-demo:finalized-csen502:t4',
      });
    }
    teamCount += 4;

    await ProjectMatchmakingAuditEvent.insertMany([
      {
        projectId: project._id,
        actor: coordinator._id,
        actorName: coordinator.fullName,
        actorRole: coordinator.role,
        action: 'project.published',
        summary: `Published "${project.title}" (3–4 members, autofill ON).`,
        timestamp: new Date(now.getTime() - 8 * DAY_MS),
      },
      {
        projectId: project._id,
        actor: null,
        actorName: 'System',
        actorRole: 'System',
        action: 'notice.started',
        summary: 'Formation deadline reached; 24h notice period started with autofill preview.',
        timestamp: deadline,
      },
      {
        projectId: project._id,
        actor: coordinator._id,
        actorName: coordinator.fullName,
        actorRole: coordinator.role,
        action: 'project.finalized',
        summary: 'Coordinator finalized project teams.',
        timestamp: noticeEndsAt,
      },
    ]);

    details.push({ code: offering.courseId.code, status: 'Finalized', autofill: true, enrolled: enrolled.length, teams: 4 });
  }

  // =========================================================================
  // 7. OPEN (Autofill ON) — CSEN 301 Data Structures & Algorithms (8 enrolled)
  // =========================================================================
  await createOpenRich({
    key: 'open-csen301',
    preferredCodes: ['CSEN 301'],
    minEnrolled: 4,
    titleSuffix: 'Data Structures Visualizer',
    description: 'Teams of 2 to 3 students. Build an interactive tree, heap, and graph visualizer.',
    minTeamSize: 2,
    maxTeamSize: 3,
    autofillEnabled: true,
    daysAhead: 3,
    teamSpecs: [
      { name: 'AVL Trees', visibility: 'Public', indexes: [0, 1] },
      { name: 'Heap Masters', visibility: 'Private', joinCode: 'DEMO-3011', indexes: [2] },
    ],
    pendingSpec: { teamIndex: 1, studentIndex: 3 },
    optInIndexes: [4],
  });

  // =========================================================================
  // 8. OPEN (Autofill ON) — DMET 704 Multimedia & Networking (6 DMET students)
  // =========================================================================
  await createOpenRich({
    key: 'open-dmet704',
    preferredCodes: ['DMET 704'],
    minEnrolled: 4,
    titleSuffix: 'Live Streaming Studio Project',
    description: 'DMET group project (2–3 students per team). Public teams can be joined directly; private teams require a code.',
    minTeamSize: 2,
    maxTeamSize: 3,
    autofillEnabled: true,
    daysAhead: 5,
    teamSpecs: [
      { name: 'Stream Engines', visibility: 'Public', indexes: [0] },
      { name: 'Codec Studio', visibility: 'Private', joinCode: 'DEMO-7041', indexes: [1, 2] },
    ],
    pendingSpec: { teamIndex: 1, studentIndex: 3 },
    optInIndexes: [4],
  });

  // =========================================================================
  // 9. 1-DAY NOTICE (Autofill ON) — DMET 502 Computer Graphics (6 enrolled)
  // =========================================================================
  await createNoticeRich({
    key: 'notice-dmet502',
    preferredCodes: ['DMET 502'],
    minEnrolled: 4,
    titleSuffix: '3D OpenGL Scene Project',
    description: 'Formation closed for Computer Graphics. Review the 1-day notice merge & autofill assignments.',
    minTeamSize: 2,
    maxTeamSize: 3,
    autofillEnabled: true,
    seed: 'notice-seed-dmet502',
    teamSpecs: [
      { name: 'Ray Tracers', visibility: 'Public', indexes: [0, 1] },
      { name: 'Shader Solo', visibility: 'Public', indexes: [2] },
      { name: 'Mesh Micro', visibility: 'Private', joinCode: 'MESH-5021', indexes: [3] },
    ],
    optInIndexes: [4],
  });

  // =========================================================================
  // 10. DRAFT — DMET 702 Visualization & Animation (ready to edit & publish)
  // =========================================================================
  const draftPick = pickCandidate(['DMET 702'], 4);
  if (draftPick) {
    const { offering, enrolled } = draftPick;
    const project = await CourseProject.create({
      offeringId: offering._id,
      courseId: offering.courseId._id,
      termId: offering.termId._id,
      title: `${offering.courseId.name} — Interactive Animation Showcase`,
      description: 'Draft project ready for Coordinator review and publication to DMET students.',
      minTeamSize: 2,
      maxTeamSize: 3,
      autofillEnabled: true,
      formationDeadline: new Date(now.getTime() + 9 * DAY_MS),
      noticeWindowHours: 24,
      status: 'Draft',
      createdBy: coordinator._id,
      demoKey: 'project-demo:draft-dmet702',
    });
    projectCount += 1;

    await ProjectMatchmakingAuditEvent.create({
      projectId: project._id,
      actor: coordinator._id,
      actorName: coordinator.fullName,
      actorRole: coordinator.role,
      action: 'project.created',
      summary: `Created draft project "${project.title}" (2–3 members, autofill ON).`,
    });

    details.push({ code: offering.courseId.code, status: 'Draft', autofill: true, enrolled: enrolled.length, teams: 0 });
  }

  // =========================================================================
  // 11. OPEN (Autofill OFF) — CSEN 102 Intro to CS (6 Sem-1 students)
  // =========================================================================
  await createOpenRich({
    key: 'open-manual-csen102',
    preferredCodes: ['CSEN 102'],
    minEnrolled: 4,
    titleSuffix: 'Mini Game Project',
    description: 'First-semester project (2–3 students). Autofill is disabled — form teams with your classmates before the deadline.',
    minTeamSize: 2,
    maxTeamSize: 3,
    autofillEnabled: false,
    daysAhead: 7,
    teamSpecs: [
      { name: 'Pixel Starters', visibility: 'Public', indexes: [0, 1] },
      { name: 'Hello Worlders', visibility: 'Private', joinCode: 'DEMO-1021', indexes: [2] },
    ],
    pendingSpec: null,
    optInIndexes: [],
  });

  // =========================================================================
  // 12. 1-DAY NOTICE (Autofill OFF) — ELCT 301 Electric Circuits I (4 students)
  //     Demonstrates 1-day notice when Autofill was turned OFF (manual Coordinator assignment)
  // =========================================================================
  await createNoticeRich({
    key: 'notice-manual-elct301',
    preferredCodes: ['ELCT 301'],
    minEnrolled: 4,
    titleSuffix: 'Circuit Simulation Lab',
    description: 'Autofill was turned off. Incomplete teams and unassigned students await Coordinator arrangement during the 1-day notice window.',
    minTeamSize: 2,
    maxTeamSize: 3,
    autofillEnabled: false,
    seed: 'notice-seed-elct301',
    teamSpecs: [
      { name: 'Ohm Sweet Ohm', visibility: 'Public', indexes: [0, 1] },
      { name: 'Lone Resistor', visibility: 'Public', indexes: [2] },
    ],
    optInIndexes: [],
  });

  return { projects: projectCount, teams: teamCount, details };
}

module.exports = { seedProjectMatchmakingDemo };
