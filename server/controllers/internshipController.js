const mongoose = require('mongoose');
const Internship = require('../models/Internship');
const InternshipDocument = require('../models/InternshipDocument');
const InternshipHourLog = require('../models/InternshipHourLog');
const InternshipProgressReport = require('../models/InternshipProgressReport');
const InternshipAuditEvent = require('../models/InternshipAuditEvent');
const InternshipPolicy = require('../models/InternshipPolicy');
const User = require('../models/User');
const { VERIFICATION_METHODS, RECOMMENDATIONS, FINAL_DECISIONS, WORK_MODES } = Internship;
const { loadActor, loadInternshipFor, handle } = require('../services/internshipAccess');
const { assertTransition, EDITABLE_STATUSES, ADVISOR_ASSIGNABLE_STATUSES, httpError } = require('../services/internshipWorkflow');
const rules = require('../services/internshipRules');
const view = require('../services/internshipViewService');
const { recordInternshipAudit } = require('../services/internshipAuditService');
const { notify, notifyRole } = require('../services/notificationService');

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const link = (internship) => `/internships/${internship._id}`;
const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** Requires a written reason of at least `min` characters. */
const reason = (value, min, label) => {
  const note = text(value);
  if (note.length < min) throw httpError(400, `${label} must be at least ${min} characters, so the next person knows what to do.`);
  return note.slice(0, 2000);
};

/**
 * Reads and validates the student's record fields (FR-01). Collects every
 * problem at once so the form can mark all fields in one round trip.
 */
function readRecordInput(body = {}) {
  const errors = {};
  const contact = body.companyContact || {};
  const value = {
    companyName: text(body.companyName),
    role: text(body.role),
    description: text(body.description),
    location: text(body.location),
    workMode: WORK_MODES.includes(body.workMode) ? body.workMode : null,
    startDate: rules.parseDateOnly(body.startDate),
    endDate: rules.parseDateOnly(body.endDate),
    expectedHours: Number(body.expectedHours),
    companyContact: {
      name: text(contact.name),
      email: text(contact.email).toLowerCase(),
      phone: text(contact.phone),
      jobTitle: text(contact.jobTitle),
    },
  };

  if (!value.companyName) errors.companyName = 'Enter the company name.';
  else if (value.companyName.length > 160) errors.companyName = 'Keep the company name under 160 characters.';
  if (!value.role) errors.role = 'Enter your internship role, for example Backend Engineering Intern.';
  if (value.description.length < 30) errors.description = 'Describe your responsibilities in at least 30 characters.';
  if (!value.workMode) errors.workMode = 'Choose On-site, Remote or Hybrid.';
  if (!value.startDate) errors.startDate = 'Choose the start date.';
  if (!value.endDate) errors.endDate = 'Choose the end date.';
  if (value.startDate && value.endDate) {
    if (value.endDate <= value.startDate) errors.endDate = 'The end date must be after the start date.';
    else if (rules.daysBetweenInclusive(value.startDate, value.endDate) > 366) errors.endDate = 'An internship can last at most one year.';
  }
  if (!Number.isInteger(value.expectedHours) || value.expectedHours < 1 || value.expectedHours > 2000) {
    errors.expectedHours = 'Enter expected hours as a whole number between 1 and 2000.';
  }
  if (!value.companyContact.name) errors['companyContact.name'] = 'Enter the name of your company contact.';
  if (!EMAIL_RE.test(value.companyContact.email)) errors['companyContact.email'] = 'Enter a valid email for the company contact.';

  if (Object.keys(errors).length) throw httpError(400, 'Some internship details need fixing.', { fieldErrors: errors });
  return value;
}

/** Moves the record through the workflow table and writes the audit event in the same step. */
async function transition(internship, action, actor, { auditAction, summary = '', metadata = {}, apply } = {}) {
  const from = internship.status;
  const to = assertTransition(action, from, actor.role);
  internship.status = to;
  if (apply) apply(internship);
  await internship.save();
  await recordInternshipAudit({ internship, actor, action: auditAction || action, fromStatus: from, toStatus: to, summary, metadata });
  return internship;
}

const respondWithDetail = async (res, internship, access, status = 200) => {
  res.status(status).json(await view.buildDetail(internship, access));
};

// ---------------------------------------------------------------- reads

exports.listInternships = handle(async (req, res) => {
  const actor = await loadActor(req);
  const scope = {};
  if (actor.role === 'Student') scope.studentUser = actor._id;
  else if (actor.role === 'Advisor') scope.advisor = actor._id;

  const filter = { ...scope };
  const groups = { 'needs-review': ['Submitted', 'Coordinator Review'], tracking: ['Active', 'On Hold'], closed: ['Completed', 'Rejected', 'Withdrawn'] };
  if (groups[req.query.status]) filter.status = { $in: groups[req.query.status] };
  else if (Internship.STATUSES.includes(req.query.status)) filter.status = req.query.status;

  const q = text(req.query.q);
  if (q && actor.role !== 'Student') {
    const safe = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 80), 'i');
    const students = await mongoose.model('Student').find({ $or: [{ fullName: safe }, { studentId: safe }] }).select('_id').lean();
    filter.$or = [{ companyName: safe }, { role: safe }, { student: { $in: students.map((s) => s._id) } }];
  }

  const [rows, statusCounts] = await Promise.all([
    Internship.find(filter)
      .populate('student', 'fullName studentId studentType')
      .populate('advisor', 'fullName email')
      .sort({ updatedAt: -1 })
      .limit(300)
      .lean(),
    Internship.aggregate([{ $match: scope }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  const ids = rows.map((r) => r._id);
  const [logTotals, reportTotals] = await Promise.all([
    InternshipHourLog.aggregate([
      { $match: { internship: { $in: ids } } },
      { $group: { _id: { internship: '$internship', status: '$status' }, minutes: { $sum: '$minutes' }, count: { $sum: 1 } } },
    ]),
    InternshipProgressReport.aggregate([
      { $match: { internship: { $in: ids }, status: 'Submitted' } },
      { $group: { _id: '$internship', count: { $sum: 1 } } },
    ]),
  ]);
  const totals = new Map();
  for (const row of logTotals) {
    const key = String(row._id.internship);
    const entry = totals.get(key) || { approvedMinutes: 0, pendingLogs: 0 };
    if (row._id.status === 'Approved') entry.approvedMinutes += row.minutes;
    if (row._id.status === 'Submitted') entry.pendingLogs += row.count;
    totals.set(key, entry);
  }
  const pendingReports = new Map(reportTotals.map((r) => [String(r._id), r.count]));

  res.json({
    internships: rows.map((row) => {
      const t = totals.get(String(row._id)) || { approvedMinutes: 0, pendingLogs: 0 };
      return {
        id: String(row._id),
        companyName: row.companyName,
        role: row.role,
        status: row.status,
        startDate: rules.isoDate(row.startDate),
        endDate: rules.isoDate(row.endDate),
        expectedHours: row.expectedHours,
        student: row.student ? { id: String(row.student._id), fullName: row.student.fullName, studentId: row.student.studentId, studentType: row.student.studentType } : null,
        advisor: view.person(row.advisor),
        verifiedHours: rules.toHours(t.approvedMinutes),
        pendingLogs: t.pendingLogs,
        pendingReports: pendingReports.get(String(row._id)) || 0,
        needsRecommendation: row.status === 'Final Review' && !row.advisorRecommendation?.recommendation,
        updatedAt: row.updatedAt,
      };
    }),
    statusCounts: Object.fromEntries(statusCounts.map((s) => [s._id, s.count])),
  });
});

exports.getInternship = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship, access } = await loadInternshipFor(actor, req.params.id);
  await respondWithDetail(res, internship, access);
});

exports.getTimeline = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id);
  const events = await InternshipAuditEvent.find({ internship: internship._id }).sort({ timestamp: 1 }).lean();
  res.json({
    status: internship.status,
    events: events.map((e) => ({
      id: String(e._id), action: e.action, summary: e.summary, fromStatus: e.fromStatus, toStatus: e.toStatus,
      actor: { id: String(e.actor), fullName: e.actorName, role: e.actorRole }, timestamp: e.timestamp, metadata: e.metadata,
    })),
  });
});

exports.listAdvisors = handle(async (req, res) => {
  const advisors = await User.find({ role: 'Advisor', isActive: true }).select('fullName email').sort({ fullName: 1 }).lean();
  const loads = await Internship.aggregate([
    { $match: { advisor: { $in: advisors.map((a) => a._id) }, status: { $in: ['Active', 'On Hold', 'Final Review'] } } },
    { $group: { _id: '$advisor', count: { $sum: 1 } } },
  ]);
  const byId = new Map(loads.map((l) => [String(l._id), l.count]));
  res.json({ advisors: advisors.map((a) => ({ ...view.person(a), activeInternships: byId.get(String(a._id)) || 0 })) });
});

// ---------------------------------------------------------------- policy

exports.getPolicy = handle(async (req, res) => {
  res.json({ policy: view.serializePolicy(await InternshipPolicy.current()) });
});

exports.updatePolicy = handle(async (req, res) => {
  const actor = await loadActor(req);
  const body = req.body || {};
  const errors = {};
  const int = (key, min, max) => {
    const n = Number(body[key]);
    if (!Number.isInteger(n) || n < min || n > max) errors[key] = `Enter a whole number from ${min} to ${max}.`;
    return n;
  };
  const next = {
    minimumHours: int('minimumHours', 1, 2000),
    maxHoursPerDay: int('maxHoursPerDay', 1, 16),
    reportIntervalDays: int('reportIntervalDays', 7, 120),
    maxFileSizeMb: int('maxFileSizeMb', 1, 25),
    countWeekends: Boolean(body.countWeekends),
    countHolidays: Boolean(body.countHolidays),
    countRemoteWork: Boolean(body.countRemoteWork),
    requireTimesheetEvidence: Boolean(body.requireTimesheetEvidence),
    weekendDays: Array.isArray(body.weekendDays) ? [...new Set(body.weekendDays.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort() : [5, 6],
    holidays: Array.isArray(body.holidays) ? [...new Set(body.holidays.map(String).map((d) => d.trim()))].filter(Boolean) : [],
  };
  const badHoliday = next.holidays.find((d) => !rules.parseDateOnly(d));
  if (badHoliday) errors.holidays = `"${badHoliday}" is not a date in YYYY-MM-DD form.`;
  if (Object.keys(errors).length) throw httpError(400, 'Some policy values need fixing.', { fieldErrors: errors });

  const before = await InternshipPolicy.current();
  const policy = await InternshipPolicy.findOneAndUpdate({ key: 'default' }, { ...next, updatedBy: actor._id }, { new: true, upsert: true }).lean();
  const changed = Object.keys(next).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(next[key]));
  await recordInternshipAudit({ actor, action: 'policy.updated', summary: changed.length ? `Changed ${changed.join(', ')}` : 'Saved without changes',
    metadata: { changed: Object.fromEntries(changed.map((k) => [k, { from: before[k], to: next[k] }])) } });
  res.json({ policy: view.serializePolicy(policy) });
});

// ---------------------------------------------------------------- student: record

exports.createInternship = handle(async (req, res) => {
  const actor = await loadActor(req);
  if (!actor.student) throw httpError(403, 'Your account has no student directory record, so it cannot register an internship. Contact a Coordinator.');
  const value = readRecordInput(req.body);
  const internship = await Internship.create({ ...value, student: actor.student._id, studentUser: actor._id, status: 'Draft' });
  await recordInternshipAudit({ internship, actor, action: 'internship.created', toStatus: 'Draft', summary: `Registered ${value.role} at ${value.companyName}` });
  await respondWithDetail(res, internship, 'owner', 201);
});

exports.updateInternship = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['owner']);
  if (!EDITABLE_STATUSES.includes(internship.status)) {
    throw httpError(409, `This internship is ${internship.status}; its details are locked while the university reviews or tracks it.`);
  }
  const value = readRecordInput(req.body);
  const changed = Object.keys(value).filter((key) => JSON.stringify(internship[key]?.toObject?.() ?? internship[key]) !== JSON.stringify(value[key]));
  Object.assign(internship, value);
  await internship.save();
  await recordInternshipAudit({ internship, actor, action: 'internship.updated', summary: changed.length ? `Edited ${changed.join(', ')}` : 'Saved without changes', metadata: { changed } });
  await respondWithDetail(res, internship, 'owner');
});

exports.submitInternship = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['owner']);
  readRecordInput(internship.toObject());
  const documents = await InternshipDocument.find({ internship: internship._id }).lean();
  if (!rules.hasDocument(documents, rules.REGISTRATION_TYPES, ['Pending', 'Accepted'])) {
    throw httpError(409, 'Upload your offer letter or internship agreement before submitting.');
  }
  const resubmission = internship.status === 'Changes Requested';
  await transition(internship, 'submit', actor, {
    auditAction: resubmission ? 'internship.resubmitted' : 'internship.submitted',
    summary: resubmission ? 'Resubmitted after requested changes' : 'Submitted for coordinator review',
    apply: (doc) => {
      doc.submittedAt = new Date();
      doc.pendingRequest = { stage: null, message: '', requestedBy: null, requestedAt: null };
    },
  });
  await notifyRole('Coordinator', {
    type: 'approval',
    title: resubmission ? 'Internship resubmitted' : 'New internship to verify',
    message: `${actor.fullName} ${resubmission ? 'resubmitted' : 'submitted'} ${internship.role} at ${internship.companyName} for eligibility review.`,
    link: link(internship),
  });
  await respondWithDetail(res, internship, 'owner');
});

exports.withdrawInternship = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['owner']);
  const why = text(req.body?.reason).slice(0, 1000);
  await transition(internship, 'withdraw', actor, { auditAction: 'internship.withdrawn', summary: why || 'Withdrawn by the student' });
  if (internship.advisor) {
    await notify(internship.advisor, { type: 'info', title: 'Internship withdrawn', message: `${actor.fullName} withdrew ${internship.role} at ${internship.companyName}.`, link: link(internship) });
  }
  await respondWithDetail(res, internship, 'owner');
});

exports.submitFinal = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['owner']);
  const [finalReport, documents] = await Promise.all([
    InternshipProgressReport.findOne({ internship: internship._id, kind: 'Final', status: { $in: ['Submitted', 'Approved'] } }).lean(),
    InternshipDocument.find({ internship: internship._id }).lean(),
  ]);
  if (!finalReport) throw httpError(409, 'Submit your final report before sending the internship for final review.');
  if (!rules.hasDocument(documents, rules.COMPLETION_TYPES, ['Pending', 'Accepted'])) {
    throw httpError(409, 'Upload the company-issued completion letter or evaluation form before sending the internship for final review.');
  }
  await transition(internship, 'submitFinal', actor, {
    auditAction: 'final.submitted', summary: 'Final report and completion evidence submitted',
    apply: (doc) => {
      doc.finalSubmittedAt = new Date();
      doc.pendingRequest = { stage: null, message: '', requestedBy: null, requestedAt: null };
      doc.advisorRecommendation = { recommendation: null, comments: '', advisor: null, submittedAt: null };
    },
  });
  const message = `${actor.fullName} submitted the final package for ${internship.role} at ${internship.companyName}.`;
  if (internship.advisor) await notify(internship.advisor, { type: 'approval', title: 'Final internship review: recommendation needed', message, link: link(internship) });
  await notifyRole('Coordinator', { type: 'approval', title: 'Internship in final review', message, link: link(internship) });
  await respondWithDetail(res, internship, 'owner');
});

// ---------------------------------------------------------------- coordinator: eligibility

exports.startReview = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['coordinator']);
  await transition(internship, 'startReview', actor, { auditAction: 'review.started', summary: 'Eligibility review started', apply: (doc) => { doc.reviewer = actor._id; } });
  await respondWithDetail(res, internship, 'coordinator');
});

exports.requestChanges = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['coordinator']);
  const message = reason(req.body?.message, 10, 'The change request');
  await transition(internship, 'requestChanges', actor, {
    auditAction: 'review.changes_requested', summary: message,
    apply: (doc) => {
      doc.pendingRequest = { stage: 'eligibility', message, requestedBy: actor._id, requestedAt: new Date() };
      doc.reviews.push({ stage: 'eligibility', decision: 'Changes requested', comments: message, coordinator: actor._id });
    },
  });
  await notify(internship.studentUser, { type: 'warning', title: 'Changes requested on your internship', message: `${internship.companyName}: ${message}`, link: link(internship) });
  await respondWithDetail(res, internship, 'coordinator');
});

exports.rejectEligibility = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['coordinator']);
  const comments = reason(req.body?.comments, 10, 'The rejection reason');
  await transition(internship, 'rejectEligibility', actor, {
    auditAction: 'internship.rejected', summary: comments, metadata: { stage: 'eligibility' },
    apply: (doc) => doc.reviews.push({ stage: 'eligibility', decision: 'Rejected', comments, coordinator: actor._id }),
  });
  await notify(internship.studentUser, { type: 'warning', title: 'Internship not approved', message: `${internship.companyName}: ${comments}`, link: link(internship) });
  await respondWithDetail(res, internship, 'coordinator');
});

async function loadAdvisor(advisorId) {
  if (!mongoose.isValidObjectId(advisorId)) throw httpError(400, 'Choose an advisor to assign.');
  const advisor = await User.findOne({ _id: advisorId, role: 'Advisor', isActive: true }).select('fullName email').lean();
  if (!advisor) throw httpError(400, 'That account is not an active advisor.');
  return advisor;
}

async function applyAdvisor(internship, advisor, actor) {
  const previous = internship.advisor ? String(internship.advisor) : null;
  if (previous === String(advisor._id)) return false;
  internship.advisor = advisor._id;
  internship.advisorAssignedBy = actor._id;
  internship.advisorAssignedAt = new Date();
  await internship.save();
  await recordInternshipAudit({ internship, actor, action: 'advisor.assigned', summary: `Assigned ${advisor.fullName}`, metadata: { advisorId: String(advisor._id), previousAdvisorId: previous } });
  await notify(advisor._id, { type: 'info', title: 'Internship assigned to you', message: `You now review hours and reports for ${internship.role} at ${internship.companyName}.`, link: link(internship) });
  return true;
}

exports.assignAdvisor = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['coordinator']);
  if (!ADVISOR_ASSIGNABLE_STATUSES.includes(internship.status)) throw httpError(409, `An advisor cannot be assigned while the internship is ${internship.status}.`);
  const advisor = await loadAdvisor(req.body?.advisorId);
  if (await applyAdvisor(internship, advisor, actor)) {
    await notify(internship.studentUser, { type: 'info', title: 'Internship advisor assigned', message: `${advisor.fullName} will review your hours and reports for ${internship.companyName}.`, link: link(internship) });
  }
  await respondWithDetail(res, internship, 'coordinator');
});

exports.verifyPlacement = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['coordinator']);
  assertTransition('approve', internship.status, actor.role);
  const { method, advisorId } = req.body || {};
  if (!VERIFICATION_METHODS.includes(method)) throw httpError(400, 'Choose how you verified the placement.');
  const notes = reason(req.body?.notes, 10, 'Verification notes');

  const [policy, documents] = await Promise.all([InternshipPolicy.current(), InternshipDocument.find({ internship: internship._id })]);
  const unmet = rules.eligibilityChecks({ internship, documents, policy }).filter((check) => !check.met);
  if (unmet.length) throw httpError(409, `This internship does not meet the rules yet: ${unmet.map((c) => c.label).join('; ')}.`, { unmet });

  if (advisorId) await applyAdvisor(internship, await loadAdvisor(advisorId), actor);
  if (!internship.advisor) throw httpError(409, 'Assign an advisor before approving the internship for tracking.');

  const accepted = [];
  for (const doc of documents) {
    if (rules.REGISTRATION_TYPES.includes(doc.documentType) && doc.reviewStatus === 'Pending') {
      Object.assign(doc, { reviewStatus: 'Accepted', reviewNote: 'Accepted during placement verification.', reviewedBy: actor._id, reviewedAt: new Date() });
      await doc.save();
      accepted.push(doc.originalName);
    }
  }

  await transition(internship, 'approve', actor, {
    auditAction: 'placement.verified', summary: `${method}: ${notes}`, metadata: { method, acceptedDocuments: accepted },
    apply: (doc) => {
      doc.placementVerification = { method, notes, coordinator: actor._id, verifiedAt: new Date() };
      doc.reviews.push({ stage: 'eligibility', decision: 'Approved for tracking', comments: notes, coordinator: actor._id });
    },
  });
  const advisor = await User.findById(internship.advisor).select('fullName').lean();
  await notify(internship.studentUser, {
    type: 'success', title: 'Internship approved for tracking',
    message: `${internship.companyName} is verified. Start logging hours; ${advisor?.fullName || 'your advisor'} reviews them.`, link: link(internship),
  });
  await respondWithDetail(res, internship, 'coordinator');
});

exports.holdInternship = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['coordinator']);
  const why = reason(req.body?.reason, 10, 'The reason for the hold');
  await transition(internship, 'hold', actor, { auditAction: 'internship.on_hold', summary: why });
  await notify(internship.studentUser, { type: 'warning', title: 'Internship put on hold', message: `${internship.companyName}: ${why}`, link: link(internship) });
  await respondWithDetail(res, internship, 'coordinator');
});

exports.resumeInternship = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['coordinator']);
  await transition(internship, 'resume', actor, { auditAction: 'internship.resumed', summary: text(req.body?.note) || 'Tracking resumed' });
  await notify(internship.studentUser, { type: 'info', title: 'Internship tracking resumed', message: `You can log hours and reports for ${internship.companyName} again.`, link: link(internship) });
  await respondWithDetail(res, internship, 'coordinator');
});

// ---------------------------------------------------------------- advisor and coordinator: completion

exports.recordRecommendation = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['advisor']);
  if (internship.status !== 'Final Review') throw httpError(409, 'A recommendation can be recorded only once the student submits the final package.');
  const { recommendation } = req.body || {};
  if (!RECOMMENDATIONS.includes(recommendation)) throw httpError(400, 'Choose whether you recommend completion.');
  const comments = reason(req.body?.comments, 10, 'Recommendation comments');

  if (recommendation === 'Recommend completion') {
    const [finalReport, pendingLogs] = await Promise.all([
      InternshipProgressReport.findOne({ internship: internship._id, kind: 'Final' }).select('status').lean(),
      InternshipHourLog.countDocuments({ internship: internship._id, status: 'Submitted' }),
    ]);
    if (finalReport?.status !== 'Approved') throw httpError(409, 'Approve the final report before recommending completion.');
    if (pendingLogs) throw httpError(409, `Review the ${pendingLogs} pending hour entr${pendingLogs === 1 ? 'y' : 'ies'} before recommending completion.`);
  }

  const revised = Boolean(internship.advisorRecommendation?.recommendation);
  internship.advisorRecommendation = { recommendation, comments, advisor: actor._id, submittedAt: new Date() };
  await internship.save();
  await recordInternshipAudit({ internship, actor, action: revised ? 'recommendation.revised' : 'recommendation.recorded', summary: `${recommendation}: ${comments}`, metadata: { recommendation } });
  await notifyRole('Coordinator', {
    type: 'approval', title: 'Advisor recommendation recorded',
    message: `${actor.fullName}: ${recommendation} for ${internship.role} at ${internship.companyName}.`, link: link(internship),
  });
  await respondWithDetail(res, internship, 'advisor');
});

exports.finalReview = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['coordinator']);
  const { decision } = req.body || {};
  if (!FINAL_DECISIONS.includes(decision)) throw httpError(400, 'Choose Completed, Rejected or Additional evidence required.');
  const comments = text(req.body?.comments).slice(0, 2000);

  if (decision === 'Completed') {
    assertTransition('complete', internship.status, actor.role);
    const [policy, logs, reports, documents] = await Promise.all([
      InternshipPolicy.current(),
      InternshipHourLog.find({ internship: internship._id }).lean(),
      InternshipProgressReport.find({ internship: internship._id }).lean(),
      InternshipDocument.find({ internship: internship._id }).lean(),
    ]);
    const unmet = rules.completionChecks({ internship, logs, reports, documents, policy }).filter((check) => !check.met);
    if (unmet.length) throw httpError(409, `The internship cannot be completed yet: ${unmet.map((c) => c.label).join('; ')}.`, { unmet });
    // The advisor advises; the Coordinator decides (spec §8). Overriding advice needs a reason.
    if (internship.advisorRecommendation.recommendation === 'Do not recommend' && comments.length < 20) {
      throw httpError(400, 'The advisor did not recommend completion. Explain in at least 20 characters why you are completing it anyway.');
    }
    await transition(internship, 'complete', actor, {
      auditAction: 'internship.completed', summary: comments || 'Completion requirements met',
      metadata: { advisorRecommendation: internship.advisorRecommendation.recommendation },
      apply: (doc) => {
        doc.completedAt = new Date();
        doc.reviews.push({ stage: 'final', decision: 'Completed', comments, coordinator: actor._id });
      },
    });
    await notify(internship.studentUser, { type: 'success', title: 'Internship completed', message: `The university marked ${internship.role} at ${internship.companyName} as completed.`, link: link(internship) });
  } else if (decision === 'Rejected') {
    const why = reason(comments, 10, 'The rejection reason');
    await transition(internship, 'rejectFinal', actor, {
      auditAction: 'internship.rejected', summary: why, metadata: { stage: 'final' },
      apply: (doc) => doc.reviews.push({ stage: 'final', decision: 'Rejected', comments: why, coordinator: actor._id }),
    });
    await notify(internship.studentUser, { type: 'warning', title: 'Internship not completed', message: `${internship.companyName}: ${why}`, link: link(internship) });
  } else {
    const why = reason(comments, 10, 'The evidence request');
    await transition(internship, 'requestEvidence', actor, {
      auditAction: 'final.evidence_requested', summary: why,
      apply: (doc) => {
        doc.pendingRequest = { stage: 'final', message: why, requestedBy: actor._id, requestedAt: new Date() };
        doc.advisorRecommendation = { recommendation: null, comments: '', advisor: null, submittedAt: null };
        doc.reviews.push({ stage: 'final', decision: 'Additional evidence required', comments: why, coordinator: actor._id });
      },
    });
    await notify(internship.studentUser, { type: 'warning', title: 'More internship evidence needed', message: `${internship.companyName}: ${why}`, link: link(internship) });
  }
  if (internship.advisor) {
    await notify(internship.advisor, { type: 'info', title: `Internship decision: ${decision}`, message: `${internship.role} at ${internship.companyName}.`, link: link(internship) });
  }
  await respondWithDetail(res, internship, 'coordinator');
});

module.exports.readRecordInput = readRecordInput;
