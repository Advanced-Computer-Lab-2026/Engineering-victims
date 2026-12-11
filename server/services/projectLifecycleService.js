const crypto = require('crypto');
const CourseProject = require('../models/CourseProject');
const ProjectTeam = require('../models/ProjectTeam');
const ProjectJoinRequest = require('../models/ProjectJoinRequest');
const ProjectMatchmakingAuditEvent = require('../models/ProjectMatchmakingAuditEvent');
const { notify, notifyMany, notifyRole } = require('./notificationService');
const {
  idOf,
  getEnrolledStudentsForOffering,
  resolveUserIdsForStudents,
} = require('./projectEnrollmentService');
const { computeAutofillPlan, buildNoticeStatusForStudent } = require('./projectAutofillService');

const HOUR_MS = 60 * 60 * 1000;

async function recordAudit({ projectId, actor, action, summary, metadata = {} }) {
  try {
    await ProjectMatchmakingAuditEvent.create({
      projectId,
      actor: actor?._id || null,
      actorName: actor?.fullName || 'System',
      actorRole: actor?.role || 'System',
      action,
      summary,
      metadata,
    });
  } catch (error) {
    console.error('[project-matchmaking] Audit write failed:', error.message);
  }
}

/**
 * Generates a readable 8-character uppercase team join code (e.g. "K7M2-P9QX").
 */
function generateJoinCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i += 1) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/**
 * Transitions an Open project to the 1-day Notice phase, generating the
 * autofill/merge/breakup preview plan and notifying all enrolled students.
 */
async function enterNoticePhase(projectId, { now = new Date(), actor = null, manual = false } = {}) {
  const seed = crypto.randomBytes(16).toString('hex');
  const existing = await CourseProject.findById(projectId).populate('courseId', 'code name');
  if (!existing || existing.status !== 'Open') return existing;

  const noticeHours = Number(existing.noticeWindowHours || 24);
  const startedAt = now;
  const noticeEndsAt = new Date(startedAt.getTime() + noticeHours * HOUR_MS);

  // Atomic guard so concurrent requests / worker ticks never run twice.
  const locked = await CourseProject.findOneAndUpdate(
    { _id: existing._id, status: 'Open' },
    {
      $set: {
        status: 'Notice',
        noticeStartedAt: startedAt,
        noticeEndsAt,
        autofillSeed: existing.autofillSeed || seed,
      },
    },
    { new: true }
  ).populate('courseId', 'code name');
  if (!locked) return CourseProject.findById(projectId).populate('courseId', 'code name');

  const [teams, enrolledStudents] = await Promise.all([
    ProjectTeam.find({ projectId: locked._id, status: 'Active' }).lean(),
    getEnrolledStudentsForOffering(locked.offeringId),
  ]);

  // Cancel any unanswered private join requests once formation closes.
  await ProjectJoinRequest.updateMany(
    { projectId: locked._id, status: 'Pending' },
    { $set: { status: 'Cancelled', reviewedAt: now, note: 'Formation deadline closed.' } }
  );

  const plan = computeAutofillPlan({
    project: locked,
    teams,
    enrolledStudents,
    autofillOptIns: locked.autofillOptIns || [],
    randomSeed: locked.autofillSeed,
  });

  locked.proposedPlan = plan;
  locked.markModified('proposedPlan');
  await locked.save();

  const courseLabel = locked.courseId ? `${locked.courseId.code} — ${locked.title}` : locked.title;
  await recordAudit({
    projectId: locked._id,
    actor,
    action: 'notice.started',
    summary: manual
      ? `Coordinator closed formation early and started the ${noticeHours}h notice period.`
      : `Formation deadline reached; ${noticeHours}h notice period started${locked.autofillEnabled ? ' with autofill preview.' : '.'}`,
    metadata: {
      noticeEndsAt: noticeEndsAt.toISOString(),
      warnings: plan.warnings.length,
      moves: plan.memberMoves.length,
    },
  });

  // Notify every enrolled student of their individual proposed fate.
  const userIdsByEmail = await resolveUserIdsForStudents(enrolledStudents);
  const link = `/projects/${locked._id}`;
  await Promise.all(
    enrolledStudents.map((student) => {
      const uid = userIdsByEmail.get(String(student.email || '').toLowerCase());
      if (!uid) return null;
      const fate = buildNoticeStatusForStudent(plan, student._id);
      return notify(uid, {
        type: fate?.kind === 'breaking_up' || fate?.kind === 'unassigned' ? 'warning' : 'info',
        title: `Project team notice: ${courseLabel}`,
        message: `${fate?.headline || 'Team formation closed.'} Review before ${noticeEndsAt.toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
        link,
      });
    })
  );

  await notifyRole('Coordinator', {
    type: plan.warnings.length > 0 ? 'warning' : 'info',
    title: `1-day notice active: ${courseLabel}`,
    message: plan.warnings.length
      ? `Formation closed with ${plan.warnings.length} item${plan.warnings.length === 1 ? '' : 's'} to review before finalization.`
      : 'Formation closed cleanly. Review or override teams during the 1-day notice window.',
    link,
  });

  return locked;
}

/**
 * Commits `proposedPlan` into live ProjectTeam records and locks the project as Finalized.
 */
async function finalizeProject(projectId, { now = new Date(), actor = null, manual = false } = {}) {
  const locked = await CourseProject.findOneAndUpdate(
    { _id: projectId, status: 'Notice' },
    { $set: { status: 'Finalized', finalizedAt: now } },
    { new: true }
  ).populate('courseId', 'code name');
  if (!locked) return CourseProject.findById(projectId).populate('courseId', 'code name');

  const [existingTeams, enrolledStudents] = await Promise.all([
    ProjectTeam.find({ projectId: locked._id }),
    getEnrolledStudentsForOffering(locked.offeringId),
  ]);

  const plan = locked.proposedPlan || computeAutofillPlan({
    project: locked,
    teams: existingTeams.map((t) => t.toObject()),
    enrolledStudents,
    autofillOptIns: locked.autofillOptIns || [],
    randomSeed: locked.autofillSeed,
  });

  const existingById = new Map(existingTeams.map((t) => [idOf(t._id), t]));
  const realIdByPlanId = new Map();

  // Pass 1: Create any new teams (autofill or manual Coordinator teams).
  for (const planTeam of plan.teams) {
    if (!planTeam.isNew) {
      realIdByPlanId.set(planTeam.id, planTeam.id);
      continue;
    }
    if (!planTeam.memberIds.length) continue;

    const created = await ProjectTeam.create({
      projectId: locked._id,
      name: planTeam.name,
      visibility: planTeam.visibility || 'Public',
      joinCode: planTeam.visibility === 'Private' ? generateJoinCode() : null,
      leaderId: planTeam.leaderId || planTeam.memberIds[0],
      members: planTeam.memberIds.map((sid) => ({
        studentId: sid,
        joinedAt: now,
        addedBy: planTeam.origin === 'coordinator' ? 'coordinator' : 'autofill',
      })),
      status: 'Active',
      acceptedUnderMin: Boolean(planTeam.acceptedUnderMin),
      origin: planTeam.origin || 'autofill',
      resolutionSummary: {
        action: planTeam.origin === 'autofill' ? 'created_by_autofill' : (planTeam.acceptedUnderMin ? 'accepted_small' : 'kept'),
        note: planTeam.note || '',
      },
    });
    realIdByPlanId.set(planTeam.id, idOf(created._id));
  }

  // Pass 2: Update all pre-existing teams according to the committed plan.
  for (const planTeam of plan.teams) {
    if (planTeam.isNew) continue;
    const doc = existingById.get(planTeam.id);
    if (!doc) continue;

    if (planTeam.memberIds.length === 0) {
      doc.members = [];
      doc.status = planTeam.proposedAction === 'merge_into' ? 'Merged' : 'Dissolved';
      doc.acceptedUnderMin = false;
      const targetRealId = planTeam.mergeTargetTeamId ? realIdByPlanId.get(planTeam.mergeTargetTeamId) || null : null;
      doc.resolutionSummary = {
        action: planTeam.proposedAction === 'merge_into' ? 'merged_into' : 'broken_up',
        targetTeamId: targetRealId,
        targetTeamName: planTeam.mergeTargetTeamName || '',
        note: planTeam.note || '',
      };
      await doc.save();
    } else {
      const priorByStudent = new Map(doc.members.map((m) => [idOf(m.studentId), m]));
      doc.members = planTeam.memberIds.map((sid) => {
        const prev = priorByStudent.get(sid);
        if (prev) return prev;
        return {
          studentId: sid,
          joinedAt: now,
          addedBy: plan.lastEditedBy ? 'coordinator' : 'autofill',
        };
      });
      doc.leaderId = planTeam.memberIds.includes(planTeam.leaderId) ? planTeam.leaderId : planTeam.memberIds[0];
      doc.status = 'Active';
      doc.acceptedUnderMin = Boolean(planTeam.acceptedUnderMin);
      doc.resolutionSummary = {
        action: planTeam.proposedAction === 'accept_small'
          ? 'accepted_small'
          : planTeam.proposedAction === 'receive_merge'
            ? 'received_merge'
            : 'kept',
        note: planTeam.note || '',
      };
      await doc.save();
    }
  }

  // Ensure no pending requests linger.
  await ProjectJoinRequest.updateMany(
    { projectId: locked._id, status: 'Pending' },
    { $set: { status: 'Cancelled', reviewedAt: now, note: 'Project teams finalized.' } }
  );

  const courseLabel = locked.courseId ? `${locked.courseId.code} — ${locked.title}` : locked.title;
  await recordAudit({
    projectId: locked._id,
    actor,
    action: 'project.finalized',
    summary: manual ? 'Coordinator finalized project teams.' : '1-day notice period ended; project teams finalized automatically.',
    metadata: {
      activeTeams: plan.teams.filter((t) => t.memberIds.length > 0).length,
      unassigned: plan.unassignedStudentIds.length,
    },
  });

  // Notify all enrolled students of their final team.
  const userIdsByEmail = await resolveUserIdsForStudents(enrolledStudents);
  const finalTeamsByStudent = new Map();
  for (const planTeam of plan.teams) {
    for (const sid of planTeam.memberIds) {
      finalTeamsByStudent.set(sid, planTeam);
    }
  }
  const link = `/projects/${locked._id}`;
  await Promise.all(
    enrolledStudents.map((student) => {
      const uid = userIdsByEmail.get(String(student.email || '').toLowerCase());
      if (!uid) return null;
      const team = finalTeamsByStudent.get(idOf(student._id));
      return notify(uid, {
        type: team ? 'success' : 'warning',
        title: `Project teams finalized: ${courseLabel}`,
        message: team
          ? `Your final team is "${team.name}" (${team.memberIds.length} member${team.memberIds.length === 1 ? '' : 's'}).`
          : 'Teams have been finalized and you were not placed in a team. Contact your Coordinator.',
        link,
      });
    })
  );

  return locked;
}

/**
 * Lazy per-project deadline check so reads/writes immediately reflect elapsed
 * formation or notice deadlines without waiting for the background interval.
 */
async function syncProjectLifecycle(project, now = new Date()) {
  if (!project) return null;
  let current = project;
  if (current.status === 'Open' && current.formationDeadline && new Date(current.formationDeadline) <= now) {
    current = await enterNoticePhase(current._id, { now });
  }
  if (current && current.status === 'Notice' && current.noticeEndsAt && new Date(current.noticeEndsAt) <= now) {
    current = await finalizeProject(current._id, { now });
  }
  return current;
}

/**
 * Background sweep transitioning any overdue Open -> Notice and Notice -> Finalized projects.
 */
async function runProjectLifecycleSweep(now = new Date(), { onError = console.error } = {}) {
  const summary = { enteredNotice: 0, finalized: 0, failed: 0 };
  const dueOpen = await CourseProject.find({
    status: 'Open',
    formationDeadline: { $lte: now },
  }).select('_id').lean();

  for (const row of dueOpen) {
    try {
      const updated = await enterNoticePhase(row._id, { now });
      if (updated?.status === 'Notice') summary.enteredNotice += 1;
    } catch (error) {
      summary.failed += 1;
      onError('[project-matchmaking] Could not enter Notice phase:', error.message);
    }
  }

  const dueNotice = await CourseProject.find({
    status: 'Notice',
    noticeEndsAt: { $lte: now },
  }).select('_id').lean();

  for (const row of dueNotice) {
    try {
      const updated = await finalizeProject(row._id, { now });
      if (updated?.status === 'Finalized') summary.finalized += 1;
    } catch (error) {
      summary.failed += 1;
      onError('[project-matchmaking] Could not finalize project:', error.message);
    }
  }

  return summary;
}

function startProjectMatchmakingWorker({ intervalMs = 60 * 1000, onError = console.error } = {}) {
  let busy = false;
  let stopped = false;
  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      await runProjectLifecycleSweep(new Date(), { onError });
    } catch (error) {
      onError('[project-matchmaking] Lifecycle sweep failed:', error.message);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  void tick();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

module.exports = {
  recordAudit,
  generateJoinCode,
  enterNoticePhase,
  finalizeProject,
  syncProjectLifecycle,
  runProjectLifecycleSweep,
  startProjectMatchmakingWorker,
};
