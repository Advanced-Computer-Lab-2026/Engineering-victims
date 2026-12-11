const PDFDocument = require('pdfkit');
const User = require('../models/User');
const Student = require('../models/Student');
const Internship = require('../models/Internship');
const InternshipDocument = require('../models/InternshipDocument');
const InternshipHourLog = require('../models/InternshipHourLog');
const InternshipProgressReport = require('../models/InternshipProgressReport');
const InternshipReportShare = require('../models/InternshipReportShare');
const InternshipReportComment = require('../models/InternshipReportComment');
const InternshipAuditEvent = require('../models/InternshipAuditEvent');
const InternshipPolicy = require('../models/InternshipPolicy');
const storage = require('../services/internshipStorage');
const rules = require('../services/internshipRules');

/**
 * Internship Verification System demo: one internship at every stage, so each
 * role opens the feature with real work waiting.
 *
 *   Samy Elgedaily   Submitted          → Coordinator verifies and assigns an advisor
 *   Mariam Fouad     Changes Requested  → student fixes and resubmits
 *   Laila Hassan     Active             → advisor reviews pending hours; a draft is shared with Omar
 *   Ahmed Sherif     Final Review       → advisor approves the final report and recommends
 *   Omar Nabil       Completed          → full history on the timeline
 *
 * Companies are fictional and every generated PDF is stamped as a demo file.
 * Re-running replaces the tagged fixtures (demoKey "internship-demo:*") only.
 */
const DEMO_PREFIX = 'internship-demo:';
const DAY = rules.DAY_MS;
const HOLIDAYS = ['2026-10-06', '2027-01-07', '2027-01-25'];

const FIXTURES = [
  {
    key: 'samy-submitted', student: 'samy.elgedaily@student.guc.edu.eg', status: 'Submitted',
    companyName: 'Nile Embedded Systems', role: 'Embedded Software Intern', workMode: 'On-site', location: 'Smart Village, Giza',
    description: 'Writing and testing CAN bus diagnostics for automotive ECUs with the validation team, and maintaining the hardware-in-the-loop bench.',
    start: '2027-01-31', end: '2027-04-29', expectedHours: 300,
    contact: { name: 'Sara Hamdy', email: 'sara.hamdy@nile-embedded.example', phone: '+20 2 3535 1100', jobTitle: 'Validation Manager' },
    documents: [{ type: 'Offer letter', name: 'nile-embedded-offer-letter.pdf' }],
  },
  {
    key: 'mariam-changes', student: 'mariam.fouad@student.guc.edu.eg', status: 'Changes Requested',
    companyName: 'Cairo Fintech Labs', role: 'Backend Engineering Intern', workMode: 'Hybrid', location: 'New Cairo',
    description: 'Building payment reconciliation services in Node.js and writing integration tests for the settlement pipeline.',
    start: '2027-02-07', end: '2027-04-08', expectedHours: 200,
    contact: { name: 'Karim Zaki', email: 'karim.zaki@cairo-fintech.example', jobTitle: 'Engineering Lead' },
    documents: [{ type: 'Offer letter', name: 'cairo-fintech-offer.pdf' }],
    changes: 'The offer letter does not state the end date or weekly hours. Upload the signed internship agreement, and raise expected hours to at least 240 to meet the minimum.',
  },
  {
    key: 'laila-active', student: 'laila.hassan@student.guc.edu.eg', advisor: 'mona.adel@guc.edu.eg', status: 'Active',
    companyName: 'Delta Data Analytics', role: 'Data Engineering Intern', workMode: 'Hybrid', location: 'Maadi, Cairo',
    description: 'Designing ETL jobs in Python and Airflow for retail sales data, and building the data-quality dashboard used by the analytics team.',
    start: '2026-10-04', end: '2027-01-28', expectedHours: 320,
    contact: { name: 'Mai Fawzy', email: 'mai.fawzy@delta-analytics.example', phone: '+20 2 2525 4400', jobTitle: 'Head of Data' },
    documents: [{ type: 'Internship agreement', name: 'delta-internship-agreement.pdf', accepted: true }],
    hours: { approvedUntil: '2026-11-19' },
    reports: [
      { kind: 'Periodic', start: '2026-10-04', end: '2026-11-02', status: 'Approved',
        summary: 'Onboarded to the data platform, rebuilt the nightly sales ingestion job in Airflow and cut its runtime from 50 to 18 minutes by partitioning the extract.',
        outcomes: 'Airflow DAG design, incremental loading patterns, and how the analytics team defines data freshness SLAs.',
        advisorComment: 'Good, concrete progress. Keep linking outcomes to the hours you log.' },
      { kind: 'Periodic', start: '2026-11-03', end: '2026-12-02', status: 'Draft', shareWith: 'omar.nabil@student.guc.edu.eg',
        summary: 'Built the first version of the data-quality dashboard: null-rate, duplicate and freshness checks for the five core tables, with Slack alerts when a check fails.',
        outcomes: 'Great Expectations, writing checks people actually read, and presenting findings to non-engineers.',
        peerComment: 'Clear summary. Maybe add one example of a problem the dashboard caught, so the impact is visible.' },
    ],
  },
  {
    key: 'ahmed-final', student: 'ahmed.sherif@student.guc.edu.eg', advisor: 'advisor@guc.edu.eg', status: 'Final Review',
    companyName: 'Pyramid Cloud Services', role: 'DevOps Intern', workMode: 'On-site', location: 'Dokki, Giza',
    description: 'Automating infrastructure with Terraform, maintaining CI pipelines in GitHub Actions and improving monitoring alerts for the platform team.',
    start: '2026-07-05', end: '2026-09-24', expectedHours: 280,
    contact: { name: 'Hossam Rizk', email: 'hossam.rizk@pyramid-cloud.example', jobTitle: 'Platform Team Lead' },
    documents: [{ type: 'Offer letter', name: 'pyramid-cloud-offer.pdf', accepted: true }, { type: 'Completion letter', name: 'pyramid-cloud-completion-letter.pdf' }],
    hours: { approvedUntil: '2026-09-24' },
    reports: [
      { kind: 'Periodic', start: '2026-07-05', end: '2026-08-03', status: 'Approved', summary: 'Migrated three staging services to Terraform modules and added drift detection to the nightly pipeline.', outcomes: 'Infrastructure as code, module boundaries and safe plan/apply workflows.', advisorComment: 'Approved.' },
      { kind: 'Periodic', start: '2026-08-04', end: '2026-09-02', status: 'Approved', summary: 'Reworked CI to cache dependencies and run tests in parallel, cutting median pipeline time from 22 to 9 minutes.', outcomes: 'CI performance analysis and measuring before optimizing.', advisorComment: 'Approved; good use of numbers.' },
      { kind: 'Final', start: '2026-07-05', end: '2026-09-24', status: 'Submitted', summary: 'Over twelve weeks I moved staging to Terraform, halved CI time and rewrote the paging alerts so on-call noise fell by about 60 percent. I handed over runbooks for each change.', outcomes: 'Operating production-like systems, writing runbooks, and communicating change to a platform team.' },
    ],
  },
  {
    key: 'omar-completed', student: 'omar.nabil@student.guc.edu.eg', advisor: 'mona.adel@guc.edu.eg', status: 'Completed',
    companyName: 'Sinai Robotics', role: 'Computer Vision Intern', workMode: 'On-site', location: 'Sheikh Zayed',
    description: 'Training and evaluating object-detection models for warehouse robots and labelling a new dataset of pallet images.',
    start: '2026-06-07', end: '2026-08-27', expectedHours: 280,
    contact: { name: 'Nada Shawky', email: 'nada.shawky@sinai-robotics.example', jobTitle: 'Research Engineer' },
    documents: [{ type: 'Internship agreement', name: 'sinai-robotics-agreement.pdf', accepted: true }, { type: 'Evaluation form', name: 'sinai-robotics-evaluation.pdf', accepted: true }],
    hours: { approvedUntil: '2026-08-27' },
    reports: [
      { kind: 'Periodic', start: '2026-06-07', end: '2026-07-06', status: 'Approved', summary: 'Built the labelling workflow and annotated 4,000 pallet images with a two-pass review to keep label quality high.', outcomes: 'Dataset design, inter-annotator agreement and active learning basics.', advisorComment: 'Approved.' },
      { kind: 'Periodic', start: '2026-07-07', end: '2026-08-05', status: 'Approved', summary: 'Fine-tuned a YOLO model on the new dataset; mAP on held-out pallets rose from 0.61 to 0.78.', outcomes: 'Training pipelines, evaluation splits and error analysis.', advisorComment: 'Approved.' },
      { kind: 'Final', start: '2026-06-07', end: '2026-08-27', status: 'Approved', summary: 'Delivered a labelled dataset and a detection model that the robotics team now uses in its warehouse pilot, with documentation for retraining.', outcomes: 'End-to-end ML delivery and working with hardware constraints.', advisorComment: 'Excellent final report.' },
    ],
    recommendation: 'Hours match the signed timesheets and the evaluation form is strongly positive. I recommend completion.',
  },
];

/** A small, honest PDF: what it represents, and that it is a seeded demo file. */
const renderPdf = (title, lines) => new Promise((resolve, reject) => {
  const pdf = new PDFDocument({ size: 'A4', margin: 56, info: { Title: title, Author: 'University Schedule Management System demo seed' } });
  const chunks = [];
  pdf.on('data', (c) => chunks.push(c));
  pdf.on('end', () => resolve(Buffer.concat(chunks)));
  pdf.on('error', reject);
  pdf.font('Helvetica-Bold').fontSize(18).text(title);
  pdf.moveDown();
  pdf.font('Helvetica').fontSize(11);
  lines.forEach((line) => { pdf.text(line); pdf.moveDown(0.4); });
  pdf.moveDown();
  pdf.fontSize(9).fillColor('#666666').text('Demo document generated by the portal seed for the Internship Verification System. Fictional company; not a real record.');
  pdf.end();
});

const workdays = (from, to) => {
  const days = [];
  for (let t = rules.parseDateOnly(from).getTime(); t <= rules.parseDateOnly(to).getTime(); t += DAY) {
    const d = new Date(t);
    if (![5, 6].includes(d.getUTCDay()) && !HOLIDAYS.includes(rules.isoDate(d))) days.push(d);
  }
  return days;
};

async function clearDemo() {
  const existing = await Internship.find({ demoKey: new RegExp(`^${DEMO_PREFIX}`) }).select('_id').lean();
  const ids = existing.map((i) => i._id);
  if (!ids.length) return;
  const [docs, reports] = await Promise.all([
    InternshipDocument.find({ internship: { $in: ids } }).select('storageKey').lean(),
    InternshipProgressReport.find({ internship: { $in: ids } }).select('_id').lean(),
  ]);
  await Promise.all(docs.map((d) => storage.removeFile(d.storageKey)));
  await Promise.all([
    InternshipDocument.deleteMany({ internship: { $in: ids } }),
    InternshipHourLog.deleteMany({ internship: { $in: ids } }),
    InternshipReportShare.deleteMany({ internship: { $in: ids } }),
    InternshipReportComment.deleteMany({ report: { $in: reports.map((r) => r._id) } }),
    InternshipProgressReport.deleteMany({ internship: { $in: ids } }),
    InternshipAuditEvent.deleteMany({ internship: { $in: ids } }),
    Internship.deleteMany({ _id: { $in: ids } }),
  ]);
}

async function seedInternshipDemo({ now = new Date() } = {}) {
  await InternshipPolicy.findOneAndUpdate({ key: 'default' }, { $setOnInsert: { key: 'default', holidays: HOLIDAYS } }, { upsert: true });
  await clearDemo();

  const coordinator = await User.findOne({ email: 'coordinator@guc.edu.eg' }).lean();
  if (!coordinator) return { internships: 0, skipped: 'No coordinator account' };
  const today = rules.todayInCairo(now);
  let created = 0;
  let hourLogs = 0;

  for (const fx of FIXTURES) {
    const [studentUser, student, advisor] = await Promise.all([
      User.findOne({ email: fx.student, role: 'Student' }).lean(),
      Student.findOne({ email: fx.student }).lean(),
      fx.advisor ? User.findOne({ email: fx.advisor, role: 'Advisor' }).lean() : null,
    ]);
    if (!studentUser || !student || (fx.advisor && !advisor)) continue;

    const start = rules.parseDateOnly(fx.start);
    const end = rules.parseDateOnly(fx.end);
    const at = (base, days) => new Date(base.getTime() + days * DAY + 9 * 3600000);
    const registered = at(start, -30);
    const tracking = ['Active', 'Final Review', 'Completed'].includes(fx.status);
    const events = [];
    const audit = (actor, action, timestamp, extra = {}) => events.push({ actor: actor._id, actorName: actor.fullName, actorRole: extra.role || actor.role, action, timestamp, summary: extra.summary || '', fromStatus: extra.from || null, toStatus: extra.to || null, metadata: extra.metadata || {} });
    const studentActor = { ...studentUser, role: student.studentType === 'Advising Student' ? 'Advising Student' : 'Student' };

    const internship = await Internship.create({
      demoKey: `${DEMO_PREFIX}${fx.key}`, student: student._id, studentUser: studentUser._id,
      companyName: fx.companyName, role: fx.role, description: fx.description, location: fx.location, workMode: fx.workMode,
      startDate: start, endDate: end, expectedHours: fx.expectedHours, companyContact: fx.contact, status: fx.status,
      submittedAt: at(registered, 1),
    });
    audit(studentActor, 'internship.created', registered, { to: 'Draft', summary: `Registered ${fx.role} at ${fx.companyName}` });

    const docIds = {};
    for (const [index, doc] of fx.documents.entries()) {
      const buffer = await renderPdf(doc.type, [`Company: ${fx.companyName}`, `Intern: ${student.fullName} (${student.studentId})`, `Role: ${fx.role}`,
        `Period: ${fx.start} to ${fx.end}`, `Contact: ${fx.contact.name}, ${fx.contact.jobTitle}`]);
      const final = ['Completion letter', 'Evaluation form'].includes(doc.type);
      const uploadedAt = final ? at(end, 2) : at(registered, 0.5 + index * 0.1);
      const meta = storage.inspectUpload({ buffer, mimeType: 'application/pdf', fileName: doc.name, maxBytes: 25 * 1048576 });
      const storageKey = await storage.saveFile(buffer);
      const reviewer = final ? advisor : coordinator;
      const record = await InternshipDocument.create({
        internship: internship._id, uploadedBy: studentUser._id, documentType: doc.type, mimeType: 'application/pdf', storageKey, ...meta,
        reviewStatus: doc.accepted ? 'Accepted' : 'Pending', reviewedBy: doc.accepted ? reviewer._id : null, reviewedAt: doc.accepted ? at(uploadedAt, 3) : null,
        reviewNote: doc.accepted ? (final ? 'Signed by the company supervisor.' : 'Accepted during placement verification.') : '',
      });
      await InternshipDocument.collection.updateOne({ _id: record._id }, { $set: { uploadedAt } });
      docIds[doc.type] = record._id;
      audit(studentActor, 'document.uploaded', uploadedAt, { summary: `${doc.type}: ${meta.originalName}` });
    }

    audit(studentActor, 'internship.submitted', at(registered, 1), { from: 'Draft', to: 'Submitted', summary: 'Submitted for coordinator review' });
    if (fx.status === 'Changes Requested') {
      audit(coordinator, 'review.started', at(registered, 2), { from: 'Submitted', to: 'Coordinator Review', summary: 'Eligibility review started' });
      audit(coordinator, 'review.changes_requested', at(registered, 2.2), { from: 'Coordinator Review', to: 'Changes Requested', summary: fx.changes });
      Object.assign(internship, {
        reviewer: coordinator._id,
        pendingRequest: { stage: 'eligibility', message: fx.changes, requestedBy: coordinator._id, requestedAt: at(registered, 2.2) },
        reviews: [{ stage: 'eligibility', decision: 'Changes requested', comments: fx.changes, coordinator: coordinator._id, reviewedAt: at(registered, 2.2) }],
      });
    }

    if (tracking) {
      const verifiedAt = at(registered, 4);
      const notes = `Called ${fx.contact.name}; confirmed role, dates and supervisor match the ${fx.documents[0].type.toLowerCase()}.`;
      audit(coordinator, 'review.started', at(registered, 3), { from: 'Submitted', to: 'Coordinator Review', summary: 'Eligibility review started' });
      audit(coordinator, 'advisor.assigned', verifiedAt, { summary: `Assigned ${advisor.fullName}` });
      audit(coordinator, 'placement.verified', verifiedAt, { from: 'Coordinator Review', to: 'Active', summary: `Phone call to company contact: ${notes}` });
      Object.assign(internship, {
        reviewer: coordinator._id, advisor: advisor._id, advisorAssignedBy: coordinator._id, advisorAssignedAt: verifiedAt,
        placementVerification: { method: 'Phone call to company contact', notes, coordinator: coordinator._id, verifiedAt },
        reviews: [{ stage: 'eligibility', decision: 'Approved for tracking', comments: notes, coordinator: coordinator._id, reviewedAt: verifiedAt }],
      });

      // Hours: one 7-hour day per working day, each backed by that fortnight's signed timesheet.
      const lastDay = new Date(Math.min(end.getTime(), today.getTime() - DAY));
      const days = workdays(fx.start, rules.isoDate(lastDay));
      const sheets = new Map();
      const logs = [];
      for (const day of days) {
        const fortnight = Math.floor((day - start) / (14 * DAY));
        if (!sheets.has(fortnight)) {
          const from = rules.isoDate(new Date(start.getTime() + fortnight * 14 * DAY));
          const buffer = await renderPdf('Signed timesheet', [`Company: ${fx.companyName}`, `Intern: ${student.fullName}`, `Fortnight starting ${from}`, `Approved by ${fx.contact.name}`]);
          const meta = storage.inspectUpload({ buffer, mimeType: 'application/pdf', fileName: `timesheet-${from}.pdf`, maxBytes: 25 * 1048576 });
          const sheet = await InternshipDocument.create({ internship: internship._id, uploadedBy: studentUser._id, documentType: 'Signed timesheet', mimeType: 'application/pdf',
            storageKey: await storage.saveFile(buffer), ...meta, note: `Fortnight starting ${from}`, reviewStatus: 'Pending' });
          sheets.set(fortnight, sheet._id);
        }
        const approved = rules.isoDate(day) <= (fx.hours.approvedUntil || '');
        const loggedAt = at(day, 0.4);
        logs.push({
          internship: internship._id, studentUser: studentUser._id, workDate: day, startTime: '09:00', endTime: '17:00', breakMinutes: 60, minutes: 420,
          workMode: fx.workMode === 'Hybrid' && day.getUTCDay() === 3 ? 'Remote' : 'On-site',
          activities: `${fx.role.replace(' Intern', '')} work: ${['planning and stand-up, then implementation', 'implementation and code review', 'testing and documentation', 'pairing with the team lead', 'debugging and fixes'][day.getUTCDay() % 5]}.`,
          evidenceDocument: sheets.get(fortnight), status: approved ? 'Approved' : 'Submitted',
          reviews: approved ? [{ reviewer: advisor._id, decision: 'Approved', comment: '', reviewedAt: at(day, 5) }] : [],
          createdAt: loggedAt, updatedAt: loggedAt,
        });
      }
      if (logs.length) {
        await InternshipHourLog.insertMany(logs);
        hourLogs += logs.length;
        const approvedLogs = logs.filter((l) => l.status === 'Approved');
        audit(studentActor, 'hour_log.submitted', logs[logs.length - 1].createdAt, { summary: `${logs.length} entries logged with ${sheets.size} signed timesheets` });
        if (approvedLogs.length) audit(advisor, 'hour_log.approved', approvedLogs[approvedLogs.length - 1].reviews[0].reviewedAt, { summary: `${approvedLogs.length} entries (${approvedLogs.length * 7} h) approved against the timesheets` });
      }

      for (const r of fx.reports || []) {
        const periodEnd = rules.parseDateOnly(r.end);
        const submittedAt = r.status === 'Draft' ? null : at(periodEnd, 2);
        const report = await InternshipProgressReport.create({
          internship: internship._id, studentUser: studentUser._id, kind: r.kind, periodStart: rules.parseDateOnly(r.start), periodEnd,
          summary: r.summary, learningOutcomes: r.outcomes, status: r.status, submittedAt,
          advisorReview: r.status === 'Approved' ? { decision: 'Approved', comment: r.advisorComment || '', reviewer: advisor._id, reviewedAt: at(periodEnd, 5) } : undefined,
        });
        audit(studentActor, r.status === 'Draft' ? 'report.created' : 'report.submitted', submittedAt || at(periodEnd, 7), { summary: `${r.kind} report ${r.start} to ${r.end}` });
        if (r.status === 'Approved') audit(advisor, 'report.approved', at(periodEnd, 5), { summary: `${r.kind} report ${r.start} to ${r.end}${r.advisorComment ? `: ${r.advisorComment}` : ''}` });
        if (r.shareWith) {
          const [peerUser, peerStudent] = await Promise.all([User.findOne({ email: r.shareWith }).lean(), Student.findOne({ email: r.shareWith }).lean()]);
          if (peerUser && peerStudent) {
            const sharedAt = at(today, -2);
            await InternshipReportShare.create({ report: report._id, internship: internship._id, sharedBy: studentUser._id, sharedWithUser: peerUser._id,
              sharedWithStudent: peerStudent._id, expiresAt: new Date(today.getTime() + 14 * DAY) });
            audit(studentActor, 'report.shared', sharedAt, { summary: `Shared the periodic report with ${peerStudent.fullName}` });
            await InternshipReportComment.create({ report: report._id, author: peerUser._id, authorLabel: 'Peer feedback', body: r.peerComment });
            audit({ ...peerUser, role: 'Advising Student' }, 'report.commented', at(today, -1), { summary: 'Peer feedback comment on the periodic report' });
          }
        }
      }
    }

    if (['Final Review', 'Completed'].includes(fx.status)) {
      const finalAt = at(end, 3);
      internship.finalSubmittedAt = finalAt;
      audit(studentActor, 'final.submitted', finalAt, { from: 'Active', to: 'Final Review', summary: 'Final report and completion evidence submitted' });
    }
    if (fx.status === 'Completed') {
      const recommendedAt = at(end, 8);
      const completedAt = at(end, 12);
      internship.advisorRecommendation = { recommendation: 'Recommend completion', comments: fx.recommendation, advisor: advisor._id, submittedAt: recommendedAt };
      internship.reviews.push({ stage: 'final', decision: 'Completed', comments: 'All requirements met.', coordinator: coordinator._id, reviewedAt: completedAt });
      internship.completedAt = completedAt;
      await InternshipDocument.updateMany({ internship: internship._id, documentType: 'Signed timesheet' }, { reviewStatus: 'Accepted', reviewedBy: advisor._id, reviewedAt: recommendedAt });
      audit(advisor, 'recommendation.recorded', recommendedAt, { summary: `Recommend completion: ${fx.recommendation}` });
      audit(coordinator, 'internship.completed', completedAt, { from: 'Final Review', to: 'Completed', summary: 'All requirements met.' });
    }

    await internship.save();
    await InternshipAuditEvent.insertMany(events.sort((a, b) => a.timestamp - b.timestamp).map((e) => ({ ...e, internship: internship._id })));
    created += 1;
  }
  return { internships: created, hourLogs };
}

module.exports = { seedInternshipDemo, DEMO_PREFIX, FIXTURES };
