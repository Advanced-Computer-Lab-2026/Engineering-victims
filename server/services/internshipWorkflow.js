/**
 * The internship status lifecycle (spec §5):
 *
 *   Draft > Submitted > Coordinator Review > Active > Final Review > Completed
 *
 * with Changes Requested, Rejected, On Hold and Withdrawn as the alternative
 * outcomes. This table is the only place a status can change, so no request
 * can skip a required approval stage, whatever the client sends.
 */
const TRANSITIONS = {
  submit: { from: ['Draft', 'Changes Requested'], to: 'Submitted', roles: ['Student'] },
  withdraw: { from: ['Draft', 'Submitted', 'Changes Requested', 'Active', 'On Hold'], to: 'Withdrawn', roles: ['Student'] },
  startReview: { from: ['Submitted'], to: 'Coordinator Review', roles: ['Coordinator'] },
  requestChanges: { from: ['Coordinator Review'], to: 'Changes Requested', roles: ['Coordinator'] },
  approve: { from: ['Coordinator Review'], to: 'Active', roles: ['Coordinator'] },
  rejectEligibility: { from: ['Coordinator Review'], to: 'Rejected', roles: ['Coordinator'] },
  hold: { from: ['Active'], to: 'On Hold', roles: ['Coordinator'] },
  resume: { from: ['On Hold'], to: 'Active', roles: ['Coordinator'] },
  submitFinal: { from: ['Active'], to: 'Final Review', roles: ['Student'] },
  complete: { from: ['Final Review'], to: 'Completed', roles: ['Coordinator'] },
  rejectFinal: { from: ['Final Review'], to: 'Rejected', roles: ['Coordinator'] },
  requestEvidence: { from: ['Final Review'], to: 'Active', roles: ['Coordinator'] },
};

/** The record's own fields can change only while the student holds it. */
const EDITABLE_STATUSES = ['Draft', 'Changes Requested'];
/** Students upload evidence while they hold the record or while it is being tracked. */
const UPLOAD_STATUSES = ['Draft', 'Changes Requested', 'Active'];
/** Hours and reports are logged only once tracking has been approved. */
const TRACKING_STATUSES = ['Active'];
/** Advisors may still decide on pending evidence while a record is paused or in final review. */
const ADVISOR_REVIEW_STATUSES = ['Active', 'On Hold', 'Final Review'];
const ADVISOR_ASSIGNABLE_STATUSES = ['Submitted', 'Coordinator Review', 'Active', 'On Hold', 'Final Review'];
const TERMINAL_STATUSES = ['Completed', 'Rejected', 'Withdrawn'];

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

const canTransition = (action, status, role) => {
  const rule = TRANSITIONS[action];
  return Boolean(rule && rule.roles.includes(role) && rule.from.includes(status));
};

/** Returns the next status, or throws a 403/409 explaining why the move is not allowed. */
const assertTransition = (action, status, role) => {
  const rule = TRANSITIONS[action];
  if (!rule) throw httpError(400, `Unknown internship action "${action}".`);
  if (!rule.roles.includes(role)) {
    throw httpError(403, `Only ${rule.roles.join(' or ')} accounts can do this.`);
  }
  if (!rule.from.includes(status)) {
    throw httpError(409, `This internship is ${status}, so it cannot move to ${rule.to} from here.`);
  }
  return rule.to;
};

module.exports = {
  TRANSITIONS,
  EDITABLE_STATUSES,
  UPLOAD_STATUSES,
  TRACKING_STATUSES,
  ADVISOR_REVIEW_STATUSES,
  ADVISOR_ASSIGNABLE_STATUSES,
  TERMINAL_STATUSES,
  canTransition,
  assertTransition,
  httpError,
};
