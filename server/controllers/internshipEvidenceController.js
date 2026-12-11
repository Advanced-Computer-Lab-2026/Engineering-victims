const mongoose = require('mongoose');
const InternshipDocument = require('../models/InternshipDocument');
const InternshipHourLog = require('../models/InternshipHourLog');
const InternshipPolicy = require('../models/InternshipPolicy');
const { DOCUMENT_TYPES } = InternshipDocument;
const { loadActor, loadInternshipFor, handle } = require('../services/internshipAccess');
const { UPLOAD_STATUSES, TRACKING_STATUSES, ADVISOR_REVIEW_STATUSES, TERMINAL_STATUSES, httpError } = require('../services/internshipWorkflow');
const rules = require('../services/internshipRules');
const storage = require('../services/internshipStorage');
const view = require('../services/internshipViewService');
const { recordInternshipAudit } = require('../services/internshipAuditService');
const { notify } = require('../services/notificationService');

const link = (internship) => `/internships/${internship._id}`;
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const userFields = 'fullName email role';

// ---------------------------------------------------------------- documents (FR-02)

/**
 * The body is the raw file (see routes/internshipRoutes.js); type, name and
 * note travel in the query string so no multipart parser is needed.
 */
exports.uploadDocument = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['owner']);
  if (!UPLOAD_STATUSES.includes(internship.status)) {
    throw httpError(409, `Evidence cannot be uploaded while the internship is ${internship.status}.`);
  }
  const documentType = text(req.query.documentType);
  if (!DOCUMENT_TYPES.includes(documentType)) throw httpError(400, `Choose a document type: ${DOCUMENT_TYPES.join(', ')}.`);

  const policy = await InternshipPolicy.current();
  const mimeType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const meta = storage.inspectUpload({ buffer: req.body, mimeType, fileName: req.query.fileName, maxBytes: policy.maxFileSizeMb * 1048576 });

  const storageKey = await storage.saveFile(req.body);
  let doc;
  try {
    doc = await InternshipDocument.create({
      internship: internship._id, uploadedBy: actor._id, documentType, mimeType, storageKey, ...meta,
      note: text(req.query.note).slice(0, 500),
    });
  } catch (err) {
    await storage.removeFile(storageKey);
    throw err;
  }
  await recordInternshipAudit({ internship, actor, action: 'document.uploaded', summary: `${documentType}: ${meta.originalName}`, metadata: { documentId: String(doc._id), sha256: meta.sha256 } });
  await doc.populate('uploadedBy', userFields);
  res.status(201).json({ document: view.serializeDocument(doc.toObject()) });
});

async function loadDocument(internship, documentId) {
  if (!mongoose.isValidObjectId(documentId)) throw httpError(404, 'Document not found.');
  const doc = await InternshipDocument.findOne({ _id: documentId, internship: internship._id });
  if (!doc) throw httpError(404, 'Document not found.');
  return doc;
}

/** Authorization runs on every download (spec §8); peers sharing a report never reach this route. */
exports.downloadDocument = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id);
  const doc = await loadDocument(internship, req.params.documentId);
  const bytes = await storage.readFile(doc.storageKey);
  res.set({
    'Content-Type': doc.mimeType,
    'Content-Length': String(bytes.length),
    'Content-Disposition': `attachment; filename="${doc.originalName.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(doc.originalName)}`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(bytes);
});

exports.deleteDocument = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['owner']);
  if (!UPLOAD_STATUSES.includes(internship.status)) throw httpError(409, `Evidence is locked while the internship is ${internship.status}.`);
  const doc = await loadDocument(internship, req.params.documentId);
  if (doc.reviewStatus === 'Accepted') throw httpError(409, 'This document was already accepted by the university, so it stays on the record.');
  const inUse = await InternshipHourLog.countDocuments({ evidenceDocument: doc._id, status: { $ne: 'Rejected' } });
  if (inUse) throw httpError(409, `This timesheet is the evidence for ${inUse} hour entr${inUse === 1 ? 'y' : 'ies'}. Delete those entries first.`);
  await doc.deleteOne();
  await storage.removeFile(doc.storageKey);
  await recordInternshipAudit({ internship, actor, action: 'document.deleted', summary: `${doc.documentType}: ${doc.originalName}`, metadata: { documentId: String(doc._id) } });
  res.status(204).end();
});

exports.reviewDocument = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship, access } = await loadInternshipFor(actor, req.params.id, ['coordinator', 'advisor']);
  const open = access === 'coordinator' ? !TERMINAL_STATUSES.includes(internship.status) : ADVISOR_REVIEW_STATUSES.includes(internship.status);
  if (!open) throw httpError(409, `Documents cannot be reviewed while the internship is ${internship.status}.`);
  const { decision } = req.body || {};
  if (!['Accepted', 'Rejected'].includes(decision)) throw httpError(400, 'Choose Accept or Reject.');
  const note = text(req.body?.note).slice(0, 1000);
  if (decision === 'Rejected' && note.length < 10) throw httpError(400, 'Explain in at least 10 characters why the document is rejected, so the student can replace it.');

  const doc = await loadDocument(internship, req.params.documentId);
  const previous = doc.reviewStatus;
  Object.assign(doc, { reviewStatus: decision, reviewNote: note, reviewedBy: actor._id, reviewedAt: new Date() });
  await doc.save();
  await recordInternshipAudit({ internship, actor, action: decision === 'Accepted' ? 'document.accepted' : 'document.rejected',
    summary: `${doc.documentType}: ${doc.originalName}${note ? ` (${note})` : ''}`, metadata: { documentId: String(doc._id), previous } });
  if (decision === 'Rejected') {
    await notify(internship.studentUser, { type: 'warning', title: 'Internship document rejected', message: `${doc.documentType} "${doc.originalName}": ${note}`, link: link(internship) });
  }
  await doc.populate('uploadedBy reviewedBy', userFields);
  res.json({ document: view.serializeDocument(doc.toObject()) });
});

// ---------------------------------------------------------------- hour logs (FR-05)

exports.createHourLog = handle(async (req, res) => {
  const actor = await loadActor(req);
  const { internship } = await loadInternshipFor(actor, req.params.id, ['owner']);
  if (!TRACKING_STATUSES.includes(internship.status)) {
    throw httpError(409, `Hours can be logged only while the internship is Active; it is ${internship.status}.`);
  }
  const body = req.body || {};
  const activities = text(body.activities);
  if (activities.length < 10) throw httpError(400, 'Describe what you worked on in at least 10 characters.');
  if (body.totalHours !== undefined || body.hours !== undefined) {
    // Never trust a client total (spec §8); say so instead of silently ignoring it.
    throw httpError(400, 'Send start time, end time and break; the server calculates the hours.');
  }

  const policy = await InternshipPolicy.current();
  let evidenceDocument = null;
  if (body.evidenceDocumentId) {
    if (!mongoose.isValidObjectId(body.evidenceDocumentId)) throw httpError(400, 'Choose a signed timesheet from this internship.');
    evidenceDocument = await InternshipDocument.findOne({ _id: body.evidenceDocumentId, internship: internship._id }).lean();
    if (!evidenceDocument || evidenceDocument.documentType !== 'Signed timesheet') throw httpError(400, 'The evidence must be a signed timesheet uploaded to this internship.');
    if (evidenceDocument.reviewStatus === 'Rejected') throw httpError(400, 'That timesheet was rejected. Upload a corrected one.');
  } else if (policy.requireTimesheetEvidence) {
    throw httpError(400, 'University policy requires a company-signed timesheet for every hour entry. Attach one.');
  }

  const workDate = rules.parseDateOnly(body.workDate);
  const sameDayLogs = workDate
    ? await InternshipHourLog.find({ studentUser: actor._id, workDate, status: { $ne: 'Rejected' } }).select('startTime endTime minutes').lean()
    : [];
  const checked = rules.validateHourEntry({ entry: body, internship, policy, sameDayLogs });
  const hadPending = await InternshipHourLog.exists({ internship: internship._id, status: 'Submitted' });

  const log = await InternshipHourLog.create({
    internship: internship._id, studentUser: actor._id, workDate: checked.workDate,
    startTime: body.startTime, endTime: body.endTime, breakMinutes: Number(body.breakMinutes) || 0,
    workMode: checked.workMode, activities: activities.slice(0, 1000), minutes: checked.minutes,
    evidenceDocument: evidenceDocument?._id ?? null,
  });
  await recordInternshipAudit({ internship, actor, action: 'hour_log.submitted',
    summary: `${rules.isoDate(checked.workDate)} ${body.startTime}–${body.endTime}: ${rules.toHours(checked.minutes)} h`, metadata: { logId: String(log._id) } });
  if (!hadPending && internship.advisor) {
    await notify(internship.advisor, { type: 'approval', title: 'Internship hours to review', message: `${actor.fullName} logged hours for ${internship.companyName}.`, link: `${link(internship)}?tab=hours` });
  }
  await log.populate('evidenceDocument', 'originalName');
  res.status(201).json({ hourLog: view.serializeLog(log.toObject()) });
});

async function loadLog(logId) {
  if (!mongoose.isValidObjectId(logId)) throw httpError(404, 'Hour entry not found.');
  const log = await InternshipHourLog.findById(logId);
  if (!log) throw httpError(404, 'Hour entry not found.');
  return log;
}

exports.deleteHourLog = handle(async (req, res) => {
  const actor = await loadActor(req);
  const log = await loadLog(req.params.logId);
  const { internship } = await loadInternshipFor(actor, log.internship, ['owner']);
  if (log.status === 'Approved') throw httpError(409, 'Approved hours stay on the record. Ask your advisor if one is wrong.');
  if (TERMINAL_STATUSES.includes(internship.status)) throw httpError(409, `The internship is ${internship.status}, so its hours are locked.`);
  await log.deleteOne();
  await recordInternshipAudit({ internship, actor, action: 'hour_log.deleted', summary: `${rules.isoDate(log.workDate)} ${log.startTime}–${log.endTime} (${log.status})`, metadata: { logId: String(log._id) } });
  res.status(204).end();
});

/**
 * Only the assigned advisor decides on hours (spec §8): Coordinators,
 * Administrators, other advisors and peers are all refused by loadInternshipFor.
 */
async function reviewLogs(actor, logs, decision, comment) {
  if (!['Approved', 'Rejected'].includes(decision)) throw httpError(400, 'Choose Approve or Reject.');
  if (decision === 'Rejected' && comment.length < 5) throw httpError(400, 'Tell the student why the hours are rejected (at least 5 characters).');
  const internshipIds = [...new Set(logs.map((l) => String(l.internship)))];
  if (internshipIds.length !== 1) throw httpError(400, 'Review hour entries from one internship at a time.');
  const { internship } = await loadInternshipFor(actor, internshipIds[0], ['advisor']);
  if (!ADVISOR_REVIEW_STATUSES.includes(internship.status)) throw httpError(409, `Hours cannot be reviewed while the internship is ${internship.status}.`);
  const decided = logs.filter((l) => l.status !== 'Submitted');
  if (decided.length) throw httpError(409, `${decided.length} of these entries ${decided.length === 1 ? 'was' : 'were'} already reviewed.`);

  for (const log of logs) {
    log.status = decision;
    log.reviews.push({ reviewer: actor._id, decision, comment });
    await log.save();
    await recordInternshipAudit({ internship, actor, action: decision === 'Approved' ? 'hour_log.approved' : 'hour_log.rejected',
      summary: `${rules.isoDate(log.workDate)} ${log.startTime}–${log.endTime}: ${rules.toHours(log.minutes)} h${comment ? ` (${comment})` : ''}`, metadata: { logId: String(log._id) } });
  }
  const hours = rules.toHours(logs.reduce((t, l) => t + l.minutes, 0));
  await notify(internship.studentUser, {
    type: decision === 'Approved' ? 'success' : 'warning',
    title: decision === 'Approved' ? 'Internship hours approved' : 'Internship hours rejected',
    message: `${logs.length} entr${logs.length === 1 ? 'y' : 'ies'} (${hours} h) for ${internship.companyName}${comment ? `: ${comment}` : '.'}`,
    link: `${link(internship)}?tab=hours`,
  });
  await InternshipHourLog.populate(logs, [{ path: 'reviews.reviewer', select: userFields }, { path: 'evidenceDocument', select: 'originalName' }]);
  return logs.map((l) => view.serializeLog(l.toObject()));
}

exports.reviewHourLog = handle(async (req, res) => {
  const actor = await loadActor(req);
  const log = await loadLog(req.params.logId);
  const [hourLog] = await reviewLogs(actor, [log], req.body?.decision, text(req.body?.comment).slice(0, 1000));
  res.json({ hourLog });
});

exports.reviewHourLogsBatch = handle(async (req, res) => {
  const actor = await loadActor(req);
  const ids = Array.isArray(req.body?.logIds) ? [...new Set(req.body.logIds.map(String))] : [];
  if (!ids.length || ids.length > 200 || !ids.every((value) => mongoose.isValidObjectId(value))) throw httpError(400, 'Choose between 1 and 200 hour entries.');
  const logs = await InternshipHourLog.find({ _id: { $in: ids } });
  if (logs.length !== ids.length) throw httpError(404, 'Some hour entries no longer exist. Refresh and try again.');
  const hourLogs = await reviewLogs(actor, logs, req.body?.decision, text(req.body?.comment).slice(0, 1000));
  res.json({ hourLogs });
});
