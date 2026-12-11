const ExamAuditEvent = require('../models/ExamAuditEvent');

async function recordExamAudit({
  periodId = null,
  examId = null,
  conflictId = null,
  actor,
  action,
  details = {},
}) {
  if (!actor || !action) return null;
  try {
    return await ExamAuditEvent.create({
      periodId,
      examId,
      conflictId,
      actorId: actor._id || actor.userId || actor.id,
      actorName: actor.fullName || actor.email || 'Unknown user',
      actorRole: actor.role || 'Coordinator',
      action,
      details,
      timestamp: new Date(),
    });
  } catch (err) {
    console.error('[exam-audit] Failed to record audit event:', err.message);
    return null;
  }
}

module.exports = { recordExamAudit };
