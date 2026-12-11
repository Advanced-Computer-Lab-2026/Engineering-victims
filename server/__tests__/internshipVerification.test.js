// Internship Verification System: end-to-end acceptance criteria (spec §9)
// through the real routes, models and private file storage.
jest.setTimeout(180000);
process.env.JWT_SECRET = 'internship-verification-test';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.INTERNSHIP_STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'internship-docs-'));

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const express = require('express');
const http = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Student = require('../models/Student');
const Notification = require('../models/Notification');
const Internship = require('../models/Internship');
const InternshipDocument = require('../models/InternshipDocument');
const InternshipHourLog = require('../models/InternshipHourLog');
const InternshipProgressReport = require('../models/InternshipProgressReport');
const InternshipReportShare = require('../models/InternshipReportShare');
const InternshipReportComment = require('../models/InternshipReportComment');
const InternshipAuditEvent = require('../models/InternshipAuditEvent');
const InternshipPolicy = require('../models/InternshipPolicy');
const rules = require('../services/internshipRules');

const app = express();
app.use(express.json());
app.use('/api/internships', require('../routes/internshipRoutes'));
app.use('/api/hour-logs', require('../routes/hourLogRoutes'));
app.use('/api/progress-reports', require('../routes/progressReportRoutes'));

const bearer = (user) => `Bearer ${jwt.sign({ userId: String(user._id), role: user.role }, process.env.JWT_SECRET)}`;
const as = (user) => ({
  get: (url) => http(app).get(url).set('Authorization', bearer(user)),
  post: (url, body = {}) => http(app).post(url).set('Authorization', bearer(user)).send(body),
  patch: (url, body = {}) => http(app).patch(url).set('Authorization', bearer(user)).send(body),
  put: (url, body = {}) => http(app).put(url).set('Authorization', bearer(user)).send(body),
  del: (url) => http(app).delete(url).set('Authorization', bearer(user)),
  upload: (url, buffer, type = 'application/pdf') => http(app).post(url).set('Authorization', bearer(user)).set('Content-Type', type).send(buffer),
});

const PDF = (label) => Buffer.from(`%PDF-1.4\n% ${label}\n1 0 obj << /Type /Catalog >> endobj\n%%EOF`);
const today = rules.todayInCairo();
const shift = (days) => rules.isoDate(new Date(today.getTime() + days * rules.DAY_MS));
/** The n-th most recent past working day (Sunday–Thursday), so tests never hit the weekend rule. */
const pastWorkday = (n) => {
  let found = 0;
  for (let back = 1; back < 60; back += 1) {
    const date = new Date(today.getTime() - back * rules.DAY_MS);
    if (![5, 6].includes(date.getUTCDay()) && (found += 1) === n) return rules.isoDate(date);
  }
  throw new Error('no workday');
};

let mongo;
let ali; let peer; let other; let advisor; let otherAdvisor; let coordinator; let admin; let peerStudent;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri(), { dbName: 'internship_verification_test' });
  await Promise.all([User, Student, Notification, Internship, InternshipDocument, InternshipHourLog, InternshipProgressReport,
    InternshipReportShare, InternshipReportComment, InternshipAuditEvent, InternshipPolicy].map((m) => m.init()));

  const user = (fullName, email, role) => ({ fullName, email, role, password: 'password123' });
  [ali, peer, other, advisor, otherAdvisor, coordinator, admin] = await User.create([
    user('Ali Mostafa', 'ali.mostafa@student.guc.edu.eg', 'Student'),
    user('Nada Peer', 'nada.peer@student.guc.edu.eg', 'Student'),
    user('Omar Other', 'omar.other@student.guc.edu.eg', 'Student'),
    user('Dr. Karim Adel', 'karim.adel@guc.edu.eg', 'Advisor'),
    user('Dr. Mona Fathy', 'mona.fathy@guc.edu.eg', 'Advisor'),
    user('Hana Coordinator', 'hana.c@guc.edu.eg', 'Coordinator'),
    user('Admin User', 'admin@guc.edu.eg', 'Administrator'),
  ]);
  [, peerStudent] = await Student.create([
    { fullName: 'Ali Mostafa', email: ali.email, studentId: '61-10001', studentType: 'Normal Student', workflowStatus: 'Schedule Assigned', assignedAdvisor: advisor._id },
    { fullName: 'Nada Peer', email: peer.email, studentId: '61-10002', studentType: 'Advising Student' },
    { fullName: 'Omar Other', email: other.email, studentId: '61-10003', studentType: 'Normal Student', workflowStatus: 'Schedule Assigned' },
  ]);
  // A small target keeps the test short; the defaults are covered in internshipRules.test.js.
  await InternshipPolicy.create({ key: 'default', minimumHours: 14, reportIntervalDays: 120 });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
  fs.rmSync(process.env.INTERNSHIP_STORAGE_DIR, { recursive: true, force: true });
});

const draft = (overrides = {}) => ({
  companyName: 'Nile Embedded Systems', role: 'Embedded Software Intern', workMode: 'On-site', location: 'Smart Village, Giza',
  description: 'Writing and testing CAN bus diagnostics for automotive ECUs with the validation team.',
  startDate: shift(-45), endDate: shift(-1), expectedHours: 240,
  companyContact: { name: 'Sara Hamdy', email: 'sara.hamdy@nile-embedded.example', jobTitle: 'Engineering Manager' },
  ...overrides,
});

describe('internship verification lifecycle', () => {
  let id;
  let timesheetId;
  let logIds = [];
  let reportId;

  it('lets a student create and submit an internship and see its status', async () => {
    const created = await as(ali).post('/api/internships', draft()).expect(201);
    id = created.body.internship.id;
    expect(created.body.internship.status).toBe('Draft');
    expect(created.body.permissions).toMatchObject({ canEdit: true, canSubmit: true, canLogHours: false });

    const invalid = await as(ali).post('/api/internships', draft({ endDate: shift(-50), description: 'short' })).expect(400);
    expect(Object.keys(invalid.body.fieldErrors)).toEqual(expect.arrayContaining(['endDate', 'description']));

    const blocked = await as(ali).post(`/api/internships/${id}/submit`).expect(409);
    expect(blocked.body.message).toMatch(/offer letter or internship agreement/);

    await as(ali).upload(`/api/internships/${id}/documents?documentType=Offer%20letter&fileName=offer.pdf`, Buffer.from('not a pdf')).expect(415);
    await as(ali).upload(`/api/internships/${id}/documents?documentType=Offer%20letter&fileName=offer.pdf`, PDF('offer')).expect(201);

    const submitted = await as(ali).post(`/api/internships/${id}/submit`).expect(200);
    expect(submitted.body.internship.status).toBe('Submitted');
    expect(await Notification.countDocuments({ user: coordinator._id, link: `/internships/${id}` })).toBe(1);

    const list = await as(ali).get('/api/internships').expect(200);
    expect(list.body.internships).toEqual([expect.objectContaining({ id, status: 'Submitted' })]);
  });

  it("keeps a student out of another student's internship", async () => {
    await as(other).get(`/api/internships/${id}`).expect(404);
    await as(other).patch(`/api/internships/${id}`, draft()).expect(404);
    await as(other).post(`/api/internships/${id}/withdraw`).expect(404);
    expect((await as(other).get('/api/internships').expect(200)).body.internships).toHaveLength(0);
  });

  it('lets a coordinator request missing evidence and the student resubmit it', async () => {
    await as(coordinator).post(`/api/internships/${id}/verify-placement`, { method: 'Email to company contact', notes: 'Confirmed by email' }).expect(409);
    await as(coordinator).post(`/api/internships/${id}/start-review`).expect(200);
    const changes = await as(coordinator).post(`/api/internships/${id}/request-changes`, { message: 'Upload the signed internship agreement as well.' }).expect(200);
    expect(changes.body.internship).toMatchObject({ status: 'Changes Requested', pendingRequest: { stage: 'eligibility' } });

    await as(ali).upload(`/api/internships/${id}/documents?documentType=Internship%20agreement&fileName=agreement.pdf`, PDF('agreement')).expect(201);
    await as(ali).patch(`/api/internships/${id}`, draft({ expectedHours: 260 })).expect(200);
    const resubmitted = await as(ali).post(`/api/internships/${id}/submit`).expect(200);
    expect(resubmitted.body.internship).toMatchObject({ status: 'Submitted', pendingRequest: null, expectedHours: 260 });
  });

  it('approves tracking only after placement verification with an advisor assigned', async () => {
    await as(coordinator).post(`/api/internships/${id}/start-review`).expect(200);
    await as(admin).post(`/api/internships/${id}/verify-placement`, {}).expect(403);
    const noAdvisor = await as(coordinator).post(`/api/internships/${id}/verify-placement`, { method: 'Phone call to company contact', notes: 'Spoke to Sara Hamdy, placement confirmed.' }).expect(409);
    expect(noAdvisor.body.message).toMatch(/Assign an advisor/);

    const approved = await as(coordinator).post(`/api/internships/${id}/verify-placement`, {
      method: 'Phone call to company contact', notes: 'Spoke to Sara Hamdy, placement confirmed.', advisorId: String(advisor._id),
    }).expect(200);
    expect(approved.body.internship).toMatchObject({ status: 'Active', advisor: { id: String(advisor._id) }, placementVerification: { method: 'Phone call to company contact' } });
    expect(approved.body.documents.every((d) => d.reviewStatus === 'Accepted')).toBe(true);
  });

  it('calculates hours on the server and rejects overlapping or out-of-period entries', async () => {
    await as(ali).post(`/api/internships/${id}/hour-logs`, { workDate: pastWorkday(1), startTime: '09:00', endTime: '17:00', breakMinutes: 60, activities: 'Bench testing ECU firmware' }).expect(400);
    const sheet = await as(ali).upload(`/api/internships/${id}/documents?documentType=Signed%20timesheet&fileName=week.pdf`, PDF('timesheet')).expect(201);
    timesheetId = sheet.body.document.id;
    const log = (body) => as(ali).post(`/api/internships/${id}/hour-logs`, { breakMinutes: 60, activities: 'Bench testing ECU firmware', evidenceDocumentId: timesheetId, ...body });

    const first = await log({ workDate: pastWorkday(1), startTime: '09:00', endTime: '17:00' }).expect(201);
    expect(first.body.hourLog).toMatchObject({ hours: 7, status: 'Submitted' });
    const second = await log({ workDate: pastWorkday(2), startTime: '08:00', endTime: '17:00' }).expect(201);
    logIds = [first.body.hourLog.id, second.body.hourLog.id];

    expect((await log({ workDate: pastWorkday(1), startTime: '16:00', endTime: '18:00', breakMinutes: 0 }).expect(400)).body.message).toMatch(/overlaps/);
    expect((await log({ workDate: shift(-60), startTime: '09:00', endTime: '12:00' }).expect(400)).body.message).toMatch(/outside the approved internship period/);
    expect((await log({ workDate: pastWorkday(3), startTime: '09:00', endTime: '12:00', totalHours: 99 }).expect(400)).body.message).toMatch(/server calculates/);
  });

  it('lets only the assigned advisor review hour logs, and counts only approved ones', async () => {
    await as(otherAdvisor).post(`/api/hour-logs/${logIds[0]}/review`, { decision: 'Approved' }).expect(403);
    await as(coordinator).post(`/api/hour-logs/${logIds[0]}/review`, { decision: 'Approved' }).expect(403);
    await as(peer).post(`/api/hour-logs/${logIds[0]}/review`, { decision: 'Approved' }).expect(403);

    await as(advisor).post(`/api/hour-logs/${logIds[0]}/review`, { decision: 'Approved' }).expect(200);
    let detail = await as(ali).get(`/api/internships/${id}`).expect(200);
    expect(detail.body.summary).toMatchObject({ approvedHours: 7, pendingHours: 8 });

    await as(advisor).post(`/api/hour-logs/${logIds[0]}/review`, { decision: 'Rejected', comment: 'Changed my mind' }).expect(409);
    await as(advisor).post('/api/hour-logs/review-batch', { logIds: [logIds[1]], decision: 'Approved' }).expect(200);
    detail = await as(ali).get(`/api/internships/${id}`).expect(200);
    expect(detail.body.summary).toMatchObject({ approvedHours: 15, pendingHours: 0 });
  });

  it('lets an advising student comment on a shared report without approving, until the share ends', async () => {
    const created = await as(ali).post(`/api/internships/${id}/progress-reports`, {
      kind: 'Periodic', periodStart: shift(-45), periodEnd: shift(-20),
      summary: 'Built a CAN diagnostics harness and automated three regression suites for the body controller.',
      learningOutcomes: 'Learned AUTOSAR basics, CANoe scripting and writing traceable test cases.',
    }).expect(201);
    reportId = created.body.report.id;
    expect(created.body.report.status).toBe('Draft');
    await as(advisor).get(`/api/progress-reports/${reportId}`).expect(404);

    await as(peer).get(`/api/progress-reports/${reportId}`).expect(404);
    await as(ali).post(`/api/progress-reports/${reportId}/share`, { sharedWithStudentId: String(peerStudent._id) }).expect(201);

    const seen = await as(peer).get(`/api/progress-reports/${reportId}`).expect(200);
    expect(seen.body).toMatchObject({ access: 'peer', permissions: { canComment: true, canReview: false, canEdit: false }, shares: [] });
    const commented = await as(peer).post(`/api/progress-reports/${reportId}/comments`, { body: 'Add a sentence on how you measured test coverage.' }).expect(201);
    expect(commented.body.comments[0]).toMatchObject({ authorLabel: 'Peer feedback' });

    await as(peer).post(`/api/progress-reports/${reportId}/review`, { decision: 'Approved' }).expect(403);
    await as(peer).get(`/api/internships/${id}`).expect(404);
    await as(peer).get(`/api/internships/${id}/documents/${timesheetId}/file`).expect(404);
    await as(peer).get(`/api/internships/${id}/timeline`).expect(404);

    const shareId = (await as(ali).get(`/api/progress-reports/${reportId}`)).body.shares[0].id;
    await as(ali).post(`/api/progress-reports/${reportId}/shares/${shareId}/revoke`).expect(200);
    await as(peer).get(`/api/progress-reports/${reportId}`).expect(404);
    await as(peer).post(`/api/progress-reports/${reportId}/comments`, { body: 'Still here?' }).expect(404);

    await as(ali).post(`/api/progress-reports/${reportId}/share`, { sharedWithStudentId: String(peerStudent._id) }).expect(201);
    expect((await as(peer).get('/api/progress-reports/shared-with-me')).body.reports).toHaveLength(1);
    await InternshipReportShare.collection.updateMany({ report: new mongoose.Types.ObjectId(reportId) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await as(peer).get(`/api/progress-reports/${reportId}`).expect(404);
    expect((await as(peer).get('/api/progress-reports/shared-with-me')).body.reports).toHaveLength(0);

    await as(ali).post(`/api/progress-reports/${reportId}/submit`).expect(200);
    await as(advisor).post(`/api/progress-reports/${reportId}/review`, { decision: 'Approved', comment: 'Clear and well scoped.' }).expect(200);
  });

  it('serves documents only to people with access to the record', async () => {
    const file = await as(ali).get(`/api/internships/${id}/documents/${timesheetId}/file`).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(file.headers['cache-control']).toBe('private, no-store');
    expect(file.body.equals(PDF('timesheet'))).toBe(true);
    await as(advisor).get(`/api/internships/${id}/documents/${timesheetId}/file`).expect(200);
    await as(otherAdvisor).get(`/api/internships/${id}/documents/${timesheetId}/file`).expect(403);
    await as(other).get(`/api/internships/${id}/documents/${timesheetId}/file`).expect(404);
  });

  it('blocks completion until hours, reports, recommendation and documents are present', async () => {
    const noFinal = await as(ali).post(`/api/internships/${id}/submit-final`).expect(409);
    expect(noFinal.body.message).toMatch(/final report/);
    const finalReport = await as(ali).post(`/api/internships/${id}/progress-reports`, {
      kind: 'Final', periodStart: shift(-45), periodEnd: shift(-1), submit: true,
      summary: 'Delivered the diagnostics harness, handed over documentation and trained the next intern.',
      learningOutcomes: 'Professional testing practice and working with a distributed validation team.',
    }).expect(201);
    const finalId = finalReport.body.report.id;
    expect((await as(ali).post(`/api/internships/${id}/submit-final`).expect(409)).body.message).toMatch(/completion letter or evaluation form/);
    const letter = await as(ali).upload(`/api/internships/${id}/documents?documentType=Completion%20letter&fileName=completion.pdf`, PDF('completion')).expect(201);
    await as(ali).post(`/api/internships/${id}/submit-final`).expect(200);

    // Final-stage evidence request returns the record to Active, then the student resubmits.
    const more = await as(coordinator).post(`/api/internships/${id}/final-review`, { decision: 'Additional evidence required', comments: 'Ask the company to sign the completion letter.' }).expect(200);
    expect(more.body.internship).toMatchObject({ status: 'Active', pendingRequest: { stage: 'final' } });
    await as(ali).post(`/api/internships/${id}/submit-final`).expect(200);

    const early = await as(coordinator).post(`/api/internships/${id}/final-review`, { decision: 'Completed' }).expect(409);
    expect(early.body.unmet.map((c) => c.key)).toEqual(['final-report', 'completion-document', 'recommendation']);

    await as(coordinator).post(`/api/internships/${id}/advisor-recommendation`, { recommendation: 'Recommend completion', comments: 'Solid work' }).expect(403);
    const tooSoon = await as(advisor).post(`/api/internships/${id}/advisor-recommendation`, { recommendation: 'Recommend completion', comments: 'Solid internship overall.' }).expect(409);
    expect(tooSoon.body.message).toMatch(/Approve the final report/);
    await as(advisor).post(`/api/progress-reports/${finalId}/review`, { decision: 'Approved' }).expect(200);
    await as(advisor).post(`/api/internships/${id}/documents/${letter.body.document.id}/review`, { decision: 'Accepted' }).expect(200);
    await as(advisor).post(`/api/internships/${id}/advisor-recommendation`, { recommendation: 'Recommend completion', comments: 'Solid internship overall.' }).expect(200);

    await as(advisor).post(`/api/internships/${id}/final-review`, { decision: 'Completed' }).expect(403);
    const done = await as(coordinator).post(`/api/internships/${id}/final-review`, { decision: 'Completed', comments: 'All requirements met.' }).expect(200);
    expect(done.body.internship.status).toBe('Completed');
    expect(done.body.completionChecks.every((c) => c.met)).toBe(true);
  });

  it('records every key decision and status change in an append-only timeline', async () => {
    const timeline = await as(coordinator).get(`/api/internships/${id}/timeline`).expect(200);
    const actions = timeline.body.events.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining([
      'internship.created', 'internship.submitted', 'review.started', 'review.changes_requested', 'internship.resubmitted',
      'advisor.assigned', 'placement.verified', 'hour_log.submitted', 'hour_log.approved', 'report.shared', 'report.share_revoked',
      'report.commented', 'report.approved', 'final.submitted', 'final.evidence_requested', 'document.accepted',
      'recommendation.recorded', 'internship.completed',
    ]));
    const statuses = timeline.body.events.filter((e) => e.toStatus).map((e) => e.toStatus);
    expect(statuses).toEqual(['Draft', 'Submitted', 'Coordinator Review', 'Changes Requested', 'Submitted', 'Coordinator Review', 'Active', 'Final Review', 'Active', 'Final Review', 'Completed']);
    const verified = timeline.body.events.find((e) => e.action === 'placement.verified');
    expect(verified.actor).toMatchObject({ fullName: 'Hana Coordinator', role: 'Coordinator' });
    const comment = timeline.body.events.find((e) => e.action === 'report.commented');
    expect(comment.actor.role).toBe('Advising Student');

    await as(advisor).get(`/api/internships/${id}/timeline`).expect(200);
    await as(admin).get(`/api/internships/${id}/timeline`).expect(200);
    await as(otherAdvisor).get(`/api/internships/${id}/timeline`).expect(403);

    await expect(InternshipAuditEvent.updateOne({ internship: id }, { $set: { action: 'tampered' } })).rejects.toThrow(/append-only/);
    const event = await InternshipAuditEvent.findOne({ internship: id });
    event.summary = 'rewritten';
    await expect(event.save()).rejects.toThrow(/append-only/);
  });

  it('locks a completed record against further student changes', async () => {
    await as(ali).post(`/api/internships/${id}/hour-logs`, { workDate: pastWorkday(4), startTime: '09:00', endTime: '12:00', activities: 'More work after the end', evidenceDocumentId: timesheetId }).expect(409);
    await as(ali).upload(`/api/internships/${id}/documents?documentType=Other&fileName=x.pdf`, PDF('x')).expect(409);
    await as(ali).post(`/api/internships/${id}/withdraw`).expect(409);
  });
});

describe('internship policy', () => {
  it('is readable by every role and editable only by an Administrator', async () => {
    await as(ali).get('/api/internships/policy').expect(200);
    const body = { minimumHours: 280, maxHoursPerDay: 9, reportIntervalDays: 28, maxFileSizeMb: 8, countWeekends: false, countHolidays: false,
      countRemoteWork: true, requireTimesheetEvidence: true, weekendDays: [5, 6], holidays: ['2027-01-07'] };
    await as(coordinator).put('/api/internships/policy', body).expect(403);
    await as(admin).put('/api/internships/policy', { ...body, holidays: ['January 7'] }).expect(400);
    const saved = await as(admin).put('/api/internships/policy', body).expect(200);
    expect(saved.body.policy).toMatchObject({ minimumHours: 280, holidays: ['2027-01-07'] });
    expect(await InternshipAuditEvent.countDocuments({ action: 'policy.updated' })).toBe(1);
  });
});
