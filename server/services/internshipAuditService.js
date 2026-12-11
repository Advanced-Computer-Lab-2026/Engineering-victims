const InternshipAuditEvent = require('../models/InternshipAuditEvent');

/**
 * Records one audit event (FR-10). Unlike notifications, audit is part of the
 * action: if it cannot be written the caller's request fails, because an
 * approval with no history would break the spec's accountability rule.
 */
async function recordInternshipAudit({ internship = null, actor, action, fromStatus = null, toStatus = null, summary = '', metadata = {} }) {
  return InternshipAuditEvent.create({
    internship: internship?._id ?? internship,
    actor: actor._id,
    actorName: actor.fullName || actor.email || 'Unknown user',
    actorRole: actor.roleLabel || actor.role,
    action,
    fromStatus,
    toStatus,
    summary,
    metadata,
    timestamp: new Date(),
  });
}

module.exports = { recordInternshipAudit };
