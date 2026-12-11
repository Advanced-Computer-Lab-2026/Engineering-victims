const mongoose = require('mongoose');
const Internship = require('../models/Internship');
const InternshipProgressReport = require('../models/InternshipProgressReport');
const InternshipReportShare = require('../models/InternshipReportShare');
const InternshipReportComment = require('../models/InternshipReportComment');
const Student = require('../models/Student');
const User = require('../models/User');
const { REPORT_KINDS } = InternshipProgressReport;
const { loadActor, loadInternshipFor, handle } = require('../services/internshipAccess');
const { TRACKING_STATUSES, ADVISOR_REVIEW_STATUSES, TERMINAL_STATUSES, httpError } = require('../services/internshipWorkflow');
const rules = require('../services/internshipRules');
const view = require('../services/internshipViewService');
const { recordInternshipAudit } = require('../services/internshipAuditService');
const { notify } = require('../services/notificationService');

const DAY_MS = rules.DAY_MS;
const MAX_SHARE_DAYS = 60;
const DEFAULT_SHARE_DAYS = 14;
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const reportLink = (report) => `/internship-reports/${report._id}`;
const userFields = 'fullName email role';

/** Validates report content (FR-06). Periods stay inside the internship and periodic ones never overlap. */
async function readReportInput(body, internship, reportId = null) {
  const errors = {};
  const kind = REPORT_KINDS.includes(body.kind) ? body.kind : 'Periodic';
  const periodStart = rules.parseDateOnly(body.periodStart);
  const periodEnd = rules.parseDateOnly(body.periodEnd);
  const summary = text(body.summary);
  const learningOutcomes = text(body.learningOutcomes);

  if (!periodStart) errors.periodStart = 'Choose the first day this report covers.';
  if (!periodEnd) errors.periodEnd = 'Choose the last day this report covers.';
  if (periodStart && periodEnd) {
    if (periodEnd < periodStart) errors.periodEnd = 'The period must end on or after it starts.';
    else if (periodStart < rules.parseDateOnly(internship.startDate) || periodEnd > rules.parseDateOnly(internship.endDate)) {
      errors.periodStart = `The period must fall within the internship (${rules.isoDate(internship.startDate)} to ${rules.isoDate(internship.endDate)}).`;
    }
  }
  if (summary.length < 40) errors.summary = 'Summarize the work in at least 40 characters.';
  if (learningOutcomes.length < 20) errors.learningOutcomes = 'Describe what you learned in at least 20 characters.';
  if (Object.keys(errors).length) throw httpError(400, 'Some report details need fixing.', { fieldErrors: errors });

  const others = await InternshipProgressReport.find({ internship: internship._id, _id: { $ne: reportId } }).lean();
  if (kind === 'Final' && others.some((r) => r.kind === 'Final')) {
    throw httpError(409, 'This internship already has a final report. Edit that one instead.');
  }
  if (kind === 'Periodic') {
    const clash = others.find((r) => r.kind === 'Periodic' && rules.parseDateOnly(r.periodStart) <= periodEnd && rules.parseDateOnly(r.periodEnd) >= periodStart);
    if (clash) throw httpError(409, `This period overlaps the report for ${rules.isoDate(clash.periodStart)} to ${rules.isoDate(clash.periodEnd)}.`);
  }
  return { kind, periodStart, periodEnd, summary: summary.slice(0, 6000), learningOutcomes: learningOutcomes.slice(0, 4000) };
}

/**
 * How the actor may see one report. Anyone with access to the internship can,
 * except that Drafts stay private to the owner; an Advising Student can only
 * through an active, unexpired share (spec §8).
 */
async function loadReportFor(actor, reportId) {
  if (!mongoose.isValidObjectId(reportId)) throw httpError(404, 'Report not found.');
  const report = await InternshipProgressReport.findById(reportId);
  if (!report) throw httpError(404, 'Report not found.');
  const internship = await Internship.findById(report.internship);
  if (!internship) throw httpError(404, 'Report not found.');

  try {
    const { access } = await loadInternshipFor(actor, internship._id);
    if (report.status === 'Draft' && access !== 'owner') throw httpError(404, 'Report not found.');
    return { report, internship, access, share: null };
  } catch (err) {
    if (actor.role !== 'Student') throw err;
  }
  const share = await InternshipReportShare.findOne({ report: report._id, sharedWithUser: actor._id, ...InternshipReportShare.activeFilter() });
  if (!share) throw httpError(404, 'This report is not shared with you, or the share has expired or been revoked.');
  return { report, internship, access: 'peer', share };
}

async function reportPayload(report, internship, access, share) {
  const [comments, shares, studentUser] = await Promise.all([
    InternshipReportComment.find({ report: report._id }).populate('author', 'fullName').sort({ createdAt: 1 }).lean(),
    access === 'owner' ? InternshipReportShare.find({ report: report._id }).populate('sharedWithStudent', 'fullName studentId').sort({ createdAt: -1 }).lean() : [],
    User.findById(internship.studentUser).select('fullName').lean(),
  ]);
  await report.populate('advisorReview.reviewer', userFields);
  const now = new Date();
  const editable = access === 'owner' && ['Draft', 'Changes Requested'].includes(report.status) && TRACKING_STATUSES.includes(internship.status);
  return {
    report: view.serializeReport(report.toObject()),
    internship: { id: String(internship._id), companyName: internship.companyName, role: internship.role, status: internship.status,
      startDate: rules.isoDate(internship.startDate), endDate: rules.isoDate(internship.endDate), studentName: studentUser?.fullName || 'Student' },
    access,
    shareExpiresAt: share?.expiresAt ?? null,
    permissions: {
      canEdit: editable,
      canSubmit: editable,
      canDelete: access === 'owner' && report.status === 'Draft' && !TERMINAL_STATUSES.includes(internship.status),
      canShare: access === 'owner' && !TERMINAL_STATUSES.includes(internship.status),
      canReview: access === 'advisor' && report.status === 'Submitted' && ADVISOR_REVIEW_STATUSES.includes(internship.status),
      canComment: ['owner', 'advisor', 'peer'].includes(access) && !TERMINAL_STATUSES.includes(internship.status),
    },
    comments: comments.map((c) => ({ id: String(c._id), body: c.body, authorLabel: c.authorLabel, author: { id: String(c.author?._id ?? c.author), fullName: c.author?.fullName || 'Former user' }, createdAt: c.createdAt })),
    shares: shares.map((s) => ({
      id: String(s._id),
      sharedWith: s.sharedWithStudent ? { id: String(s.sharedWithStudent._id), fullName: s.sharedWithStudent.fullName, studentId: s.sharedWithStudent.studentId } : null,
      expiresAt: s.expiresAt, revokedAt: s.revokedAt, createdAt: s.createdAt,
      state: s.revokedAt ? 'Revoked' : s.expiresAt <= now ? 'Expired' : 'Active',
    })),
  };
}

// ---------------------------------------------------------------- owner

exports.createReport = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['owner']);
  if (!TRACKING_STATUSES.includes(internship.status)) throw httpError(409, `Reports can be written only while the internship is Active; it is ${internship.status}.`);
  const value = await readReportInput(req.body || {}, internship);
  const submit = req.body?.submit === true;
  const report = await InternshipProgressReport.create({
    ...value, internship: internship._id, studentUser: actor._id,
    status: submit ? 'Submitted' : 'Draft', submittedAt: submit ? new Date() : null,
  });
  await recordInternshipAudit({ internship, actor, action: submit ? 'report.submitted' : 'report.created',
    summary: `${value.kind} report ${rules.isoDate(value.periodStart)} to ${rules.isoDate(value.periodEnd)}`, metadata: { reportId: String(report._id) } });
  if (submit) await notifyAdvisorOfReport(internship, report, actor);
  res.status(201).json(await reportPayload(report, internship, 'owner', null));
});

async function notifyAdvisorOfReport(internship, report, actor) {
  if (!internship.advisor) return;
  await notify(internship.advisor, { type: 'approval', title: `${report.kind} internship report to review`,
    message: `${actor.fullName} submitted a ${report.kind.toLowerCase()} report for ${internship.companyName}.`, link: reportLink(report) });
}

exports.updateReport = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { report, internship, access } = await loadReportFor(actor, req.params.reportId);
  if (access !== 'owner') throw httpError(403, 'Only the student who wrote this report can edit it.');
  if (!['Draft', 'Changes Requested'].includes(report.status)) throw httpError(409, `A ${report.status} report can no longer be edited.`);
  if (!TRACKING_STATUSES.includes(internship.status)) throw httpError(409, `Reports are locked while the internship is ${internship.status}.`);
  Object.assign(report, await readReportInput({ ...req.body, kind: report.kind }, internship, report._id));
  await report.save();
  await recordInternshipAudit({ internship, actor, action: 'report.updated', summary: `${report.kind} report ${rules.isoDate(report.periodStart)} to ${rules.isoDate(report.periodEnd)}`, metadata: { reportId: String(report._id) } });
  res.json(await reportPayload(report, internship, 'owner', null));
});

exports.submitReport = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { report, internship, access } = await loadReportFor(actor, req.params.reportId);
  if (access !== 'owner') throw httpError(403, 'Only the student who wrote this report can submit it.');
  if (!['Draft', 'Changes Requested'].includes(report.status)) throw httpError(409, `This report is already ${report.status}.`);
  if (!TRACKING_STATUSES.includes(internship.status)) throw httpError(409, `Reports can be submitted only while the internship is Active; it is ${internship.status}.`);
  const from = report.status;
  report.status = 'Submitted';
  report.submittedAt = new Date();
  await report.save();
  await recordInternshipAudit({ internship, actor, action: from === 'Draft' ? 'report.submitted' : 'report.resubmitted', fromStatus: null, toStatus: null,
    summary: `${report.kind} report ${rules.isoDate(report.periodStart)} to ${rules.isoDate(report.periodEnd)}`, metadata: { reportId: String(report._id) } });
  await notifyAdvisorOfReport(internship, report, actor);
  res.json(await reportPayload(report, internship, 'owner', null));
});

exports.deleteReport = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { report, internship, access } = await loadReportFor(actor, req.params.reportId);
  if (access !== 'owner') throw httpError(403, 'Only the student who wrote this report can delete it.');
  if (TERMINAL_STATUSES.includes(internship.status)) throw httpError(409, `The internship is ${internship.status}, so its reports are locked.`);
  if (report.status !== 'Draft') throw httpError(409, 'Only draft reports can be deleted.');
  await Promise.all([report.deleteOne(), InternshipReportShare.deleteMany({ report: report._id }), InternshipReportComment.deleteMany({ report: report._id })]);
  await recordInternshipAudit({ internship, actor, action: 'report.deleted', summary: `Draft ${report.kind.toLowerCase()} report deleted`, metadata: { reportId: String(report._id) } });
  res.status(204).end();
});

// ---------------------------------------------------------------- advisor

exports.reviewReport = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { report, internship, access } = await loadReportFor(actor, req.params.reportId);
  if (access !== 'advisor') throw httpError(403, 'Only the advisor assigned to this internship can review its reports.');
  if (report.status !== 'Submitted') throw httpError(409, `This report is ${report.status}, so there is nothing to review.`);
  if (!ADVISOR_REVIEW_STATUSES.includes(internship.status)) throw httpError(409, `Reports cannot be reviewed while the internship is ${internship.status}.`);
  const { decision } = req.body || {};
  if (!['Approved', 'Changes Requested'].includes(decision)) throw httpError(400, 'Choose Approve or Request changes.');
  const comment = text(req.body?.comment).slice(0, 2000);
  if (decision === 'Changes Requested' && comment.length < 10) throw httpError(400, 'Tell the student what to change in at least 10 characters.');

  report.status = decision;
  report.advisorReview = { decision, comment, reviewer: actor._id, reviewedAt: new Date() };
  await report.save();
  await recordInternshipAudit({ internship, actor, action: decision === 'Approved' ? 'report.approved' : 'report.changes_requested',
    summary: `${report.kind} report ${rules.isoDate(report.periodStart)} to ${rules.isoDate(report.periodEnd)}${comment ? `: ${comment}` : ''}`, metadata: { reportId: String(report._id) } });
  await notify(internship.studentUser, { type: decision === 'Approved' ? 'success' : 'warning',
    title: decision === 'Approved' ? 'Internship report approved' : 'Changes requested on your report',
    message: `${report.kind} report for ${internship.companyName}${comment ? `: ${comment}` : '.'}`, link: reportLink(report) });
  res.json(await reportPayload(report, internship, 'advisor', null));
});

// ---------------------------------------------------------------- peer feedback (FR-07)

exports.getReport = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { report, internship, access, share } = await loadReportFor(actor, req.params.reportId);
  res.json(await reportPayload(report, internship, access, share));
});

exports.listSharePeers = handle(async (req, res) => {
  const actor = await loadActor(req);
  const peers = await Student.find({ studentType: 'Advising Student', isActive: true, email: { $ne: actor.email.toLowerCase() } })
    .select('fullName studentId major').sort({ fullName: 1 }).lean();
  res.json({ peers: peers.map((p) => ({ id: String(p._id), fullName: p.fullName, studentId: p.studentId, major: p.major })) });
});

exports.shareReport = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { report, internship, access } = await loadReportFor(actor, req.params.reportId);
  if (access !== 'owner') throw httpError(403, 'Only the student who wrote this report can share it.');
  if (TERMINAL_STATUSES.includes(internship.status)) throw httpError(409, `The internship is ${internship.status}, so its reports can no longer be shared.`);
  const { sharedWithStudentId } = req.body || {};
  if (!mongoose.isValidObjectId(sharedWithStudentId)) throw httpError(400, 'Choose an Advising Student to share with.');
  const peer = await Student.findOne({ _id: sharedWithStudentId, isActive: true }).lean();
  if (!peer || peer.studentType !== 'Advising Student') throw httpError(400, 'Reports can be shared only with an active Advising Student.');
  if (peer.email.toLowerCase() === actor.email.toLowerCase()) throw httpError(400, 'You already have access to your own report.');
  const peerUser = await User.findOne({ email: peer.email.toLowerCase(), role: 'Student', isActive: true }).select('_id').lean();
  if (!peerUser) throw httpError(400, `${peer.fullName} has no active portal account yet.`);

  let expiresAt = new Date(Date.now() + DEFAULT_SHARE_DAYS * DAY_MS);
  if (req.body?.expiresAt) {
    const chosen = new Date(req.body.expiresAt);
    if (Number.isNaN(chosen.getTime()) || chosen <= new Date()) throw httpError(400, 'Choose an expiry date in the future.');
    if (chosen > new Date(Date.now() + MAX_SHARE_DAYS * DAY_MS)) throw httpError(400, `A share can last at most ${MAX_SHARE_DAYS} days.`);
    expiresAt = chosen;
  }

  const existing = await InternshipReportShare.findOne({ report: report._id, sharedWithUser: peerUser._id, ...InternshipReportShare.activeFilter() });
  if (existing) throw httpError(409, `This report is already shared with ${peer.fullName} until ${rules.isoDate(existing.expiresAt)}.`);
  const share = await InternshipReportShare.create({ report: report._id, internship: internship._id, sharedBy: actor._id, sharedWithUser: peerUser._id, sharedWithStudent: peer._id, expiresAt });
  await recordInternshipAudit({ internship, actor, action: 'report.shared', summary: `Shared the ${report.kind.toLowerCase()} report with ${peer.fullName} until ${rules.isoDate(expiresAt)}`,
    metadata: { reportId: String(report._id), shareId: String(share._id) } });
  await notify(peerUser._id, { type: 'info', title: 'A report was shared with you for feedback',
    message: `${actor.fullName} asked for your peer feedback on an internship report. Access ends ${rules.isoDate(expiresAt)}.`, link: reportLink(report) });
  res.status(201).json(await reportPayload(report, internship, 'owner', null));
});

exports.revokeShare = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { report, internship, access } = await loadReportFor(actor, req.params.reportId);
  if (access !== 'owner') throw httpError(403, 'Only the student who wrote this report can revoke a share.');
  if (!mongoose.isValidObjectId(req.params.shareId)) throw httpError(404, 'Share not found.');
  const share = await InternshipReportShare.findOne({ _id: req.params.shareId, report: report._id }).populate('sharedWithStudent', 'fullName');
  if (!share) throw httpError(404, 'Share not found.');
  if (share.revokedAt) throw httpError(409, 'This share was already revoked.');
  share.revokedAt = new Date();
  await share.save();
  await recordInternshipAudit({ internship, actor, action: 'report.share_revoked', summary: `Revoked access for ${share.sharedWithStudent?.fullName || 'a peer'}`,
    metadata: { reportId: String(report._id), shareId: String(share._id) } });
  res.json(await reportPayload(report, internship, 'owner', null));
});

exports.listSharedWithMe = handle(async (req, res) => {
  const actor = await loadActor(req);
  const shares = await InternshipReportShare.find({ sharedWithUser: actor._id, ...InternshipReportShare.activeFilter() })
    .populate('report', 'kind periodStart periodEnd status updatedAt')
    .populate('internship', 'companyName role')
    .populate('sharedBy', 'fullName')
    .sort({ createdAt: -1 })
    .lean();
  res.json({
    reports: shares.filter((s) => s.report && s.internship).map((s) => ({
      shareId: String(s._id), reportId: String(s.report._id), kind: s.report.kind, status: s.report.status,
      periodStart: rules.isoDate(s.report.periodStart), periodEnd: rules.isoDate(s.report.periodEnd),
      companyName: s.internship.companyName, role: s.internship.role, owner: s.sharedBy?.fullName || 'Student', expiresAt: s.expiresAt,
    })),
  });
});

exports.addComment = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { report, internship, access, share } = await loadReportFor(actor, req.params.reportId);
  const labels = { owner: 'Student', advisor: 'Advisor', peer: 'Peer feedback' };
  if (!labels[access]) throw httpError(403, 'Only the student, the assigned advisor or a peer the report is shared with can comment.');
  if (TERMINAL_STATUSES.includes(internship.status)) throw httpError(409, `The internship is ${internship.status}, so comments are closed.`);
  const body = text(req.body?.body);
  if (body.length < 2) throw httpError(400, 'Write a comment first.');
  const comment = await InternshipReportComment.create({ report: report._id, author: actor._id, authorLabel: labels[access], body: body.slice(0, 2000) });
  await recordInternshipAudit({ internship, actor, action: 'report.commented', summary: `${labels[access]} comment on the ${report.kind.toLowerCase()} report`,
    metadata: { reportId: String(report._id), commentId: String(comment._id) } });
  if (access !== 'owner') {
    await notify(internship.studentUser, { type: 'info', title: access === 'peer' ? 'New peer feedback on your report' : 'Your advisor commented on your report',
      message: `${actor.fullName}: ${body.slice(0, 140)}`, link: reportLink(report) });
  }
  res.status(201).json(await reportPayload(report, internship, access, share));
});

module.exports.loadReportFor = loadReportFor;
module.exports.MAX_SHARE_DAYS = MAX_SHARE_DAYS;
