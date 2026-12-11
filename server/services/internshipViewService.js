const InternshipDocument = require('../models/InternshipDocument');
const InternshipHourLog = require('../models/InternshipHourLog');
const InternshipProgressReport = require('../models/InternshipProgressReport');
const InternshipReportShare = require('../models/InternshipReportShare');
const InternshipPolicy = require('../models/InternshipPolicy');
const Student = require('../models/Student');
const User = require('../models/User');
const workflow = require('./internshipWorkflow');
const rules = require('./internshipRules');

const id = (value) => (value ? String(value._id ?? value) : null);
const person = (user) => (user && user._id ? { id: id(user), fullName: user.fullName, email: user.email } : null);
const day = (value) => (value ? rules.isoDate(value) : null);

const serializeDocument = (doc) => ({
  id: id(doc),
  documentType: doc.documentType,
  originalName: doc.originalName,
  mimeType: doc.mimeType,
  sizeBytes: doc.sizeBytes,
  note: doc.note,
  uploadedAt: doc.uploadedAt,
  uploadedBy: person(doc.uploadedBy),
  reviewStatus: doc.reviewStatus,
  reviewNote: doc.reviewNote,
  reviewedBy: person(doc.reviewedBy),
  reviewedAt: doc.reviewedAt,
});

const serializeLog = (log) => ({
  id: id(log),
  workDate: day(log.workDate),
  startTime: log.startTime,
  endTime: log.endTime,
  breakMinutes: log.breakMinutes,
  workMode: log.workMode,
  activities: log.activities,
  hours: rules.toHours(log.minutes),
  evidenceDocument: log.evidenceDocument ? { id: id(log.evidenceDocument), originalName: log.evidenceDocument.originalName } : null,
  status: log.status,
  submittedAt: log.createdAt,
  reviews: (log.reviews || []).map((r) => ({ reviewer: person(r.reviewer), decision: r.decision, comment: r.comment, reviewedAt: r.reviewedAt })),
});

const serializeReport = (report, extras = {}) => ({
  id: id(report),
  internshipId: id(report.internship),
  kind: report.kind,
  periodStart: day(report.periodStart),
  periodEnd: day(report.periodEnd),
  summary: report.summary,
  learningOutcomes: report.learningOutcomes,
  status: report.status,
  submittedAt: report.submittedAt,
  updatedAt: report.updatedAt,
  advisorReview: report.advisorReview?.decision
    ? { decision: report.advisorReview.decision, comment: report.advisorReview.comment, reviewer: person(report.advisorReview.reviewer), reviewedAt: report.advisorReview.reviewedAt }
    : null,
  ...extras,
});

const serializePolicy = (policy) => ({
  minimumHours: policy.minimumHours,
  maxHoursPerDay: policy.maxHoursPerDay,
  countWeekends: policy.countWeekends,
  weekendDays: policy.weekendDays,
  countHolidays: policy.countHolidays,
  holidays: policy.holidays,
  countRemoteWork: policy.countRemoteWork,
  requireTimesheetEvidence: policy.requireTimesheetEvidence,
  reportIntervalDays: policy.reportIntervalDays,
  maxFileSizeMb: policy.maxFileSizeMb,
  updatedAt: policy.updatedAt ?? null,
});

/** Every action the viewer may take right now, so the UI never guesses (and the API re-checks). */
const permissionsFor = (internship, access) => {
  const s = internship.status;
  const owner = access === 'owner';
  const coordinator = access === 'coordinator';
  const advisor = access === 'advisor';
  return {
    canEdit: owner && workflow.EDITABLE_STATUSES.includes(s),
    canSubmit: owner && workflow.canTransition('submit', s, 'Student'),
    canWithdraw: owner && workflow.canTransition('withdraw', s, 'Student'),
    canUpload: owner && workflow.UPLOAD_STATUSES.includes(s),
    canLogHours: owner && workflow.TRACKING_STATUSES.includes(s),
    canWriteReports: owner && workflow.TRACKING_STATUSES.includes(s),
    canSubmitFinal: owner && workflow.canTransition('submitFinal', s, 'Student'),
    canStartReview: coordinator && workflow.canTransition('startReview', s, 'Coordinator'),
    canDecideEligibility: coordinator && s === 'Coordinator Review',
    canAssignAdvisor: coordinator && workflow.ADVISOR_ASSIGNABLE_STATUSES.includes(s),
    canHold: coordinator && workflow.canTransition('hold', s, 'Coordinator'),
    canResume: coordinator && workflow.canTransition('resume', s, 'Coordinator'),
    canFinalReview: coordinator && s === 'Final Review',
    canReviewHours: advisor && workflow.ADVISOR_REVIEW_STATUSES.includes(s),
    canReviewReports: advisor && workflow.ADVISOR_REVIEW_STATUSES.includes(s),
    canReviewDocuments: (coordinator && !workflow.TERMINAL_STATUSES.includes(s)) || (advisor && workflow.ADVISOR_REVIEW_STATUSES.includes(s)),
    canRecommend: advisor && s === 'Final Review',
  };
};

const serializeInternship = (internship, { student, advisor, users }) => {
  const userRef = (value) => (value ? person(users.get(id(value))) : null);
  return {
    id: id(internship),
    companyName: internship.companyName,
    role: internship.role,
    description: internship.description,
    location: internship.location,
    workMode: internship.workMode,
    startDate: day(internship.startDate),
    endDate: day(internship.endDate),
    expectedHours: internship.expectedHours,
    companyContact: internship.companyContact,
    status: internship.status,
    pendingRequest: internship.pendingRequest?.stage
      ? { stage: internship.pendingRequest.stage, message: internship.pendingRequest.message, requestedBy: userRef(internship.pendingRequest.requestedBy), requestedAt: internship.pendingRequest.requestedAt }
      : null,
    submittedAt: internship.submittedAt,
    finalSubmittedAt: internship.finalSubmittedAt,
    completedAt: internship.completedAt,
    createdAt: internship.createdAt,
    updatedAt: internship.updatedAt,
    student: student
      ? { id: id(student), fullName: student.fullName, studentId: student.studentId, studentType: student.studentType, major: student.major, email: student.email }
      : null,
    advisor: person(advisor),
    advisorAssignedAt: internship.advisorAssignedAt,
    advisorAssignedBy: userRef(internship.advisorAssignedBy),
    reviewer: userRef(internship.reviewer),
    placementVerification: internship.placementVerification?.verifiedAt
      ? { ...internship.placementVerification, coordinator: userRef(internship.placementVerification.coordinator) }
      : null,
    advisorRecommendation: internship.advisorRecommendation?.recommendation
      ? { ...internship.advisorRecommendation, advisor: userRef(internship.advisorRecommendation.advisor) }
      : null,
    reviews: (internship.reviews || []).map((r) => ({ stage: r.stage, decision: r.decision, comments: r.comments, reviewedAt: r.reviewedAt, coordinator: userRef(r.coordinator) })),
  };
};

const userFields = 'fullName email role';

/** The full workspace payload for one internship, scoped to the viewer's access. */
async function buildDetail(internship, access) {
  const plain = internship.toObject ? internship.toObject() : internship;
  const [policy, documents, logs, reports, student] = await Promise.all([
    InternshipPolicy.current(),
    InternshipDocument.find({ internship: plain._id }).populate('uploadedBy reviewedBy', userFields).sort({ uploadedAt: -1 }).lean(),
    InternshipHourLog.find({ internship: plain._id }).populate('reviews.reviewer', userFields).populate('evidenceDocument', 'originalName').sort({ workDate: -1, startTime: -1 }).lean(),
    InternshipProgressReport.find({ internship: plain._id }).populate('advisorReview.reviewer', userFields).sort({ periodStart: -1 }).lean(),
    Student.findById(plain.student).select('fullName studentId studentType major email assignedAdvisor').lean(),
  ]);

  const refIds = [plain.advisor, plain.advisorAssignedBy, plain.reviewer, plain.pendingRequest?.requestedBy,
    plain.placementVerification?.coordinator, plain.advisorRecommendation?.advisor, student?.assignedAdvisor,
    ...(plain.reviews || []).map((r) => r.coordinator)].filter(Boolean);
  const users = new Map((await User.find({ _id: { $in: refIds } }).select(userFields).lean()).map((u) => [id(u), u]));

  let shareCounts = new Map();
  if (access === 'owner') {
    const shares = await InternshipReportShare.find({ internship: plain._id, ...InternshipReportShare.activeFilter() }).select('report').lean();
    shareCounts = shares.reduce((map, s) => map.set(id(s.report), (map.get(id(s.report)) || 0) + 1), new Map());
  }

  // Draft reports are the student's private work until submitted.
  const visibleReports = access === 'owner' ? reports : reports.filter((r) => r.status !== 'Draft');
  const context = { internship: plain, logs, reports, documents, policy };

  return {
    internship: serializeInternship(plain, { student, advisor: users.get(id(plain.advisor)), users }),
    access,
    permissions: permissionsFor(plain, access),
    policy: serializePolicy(policy),
    summary: rules.summarizeHours(logs, policy, plain),
    flags: rules.computeFlags(context),
    eligibilityChecks: rules.eligibilityChecks(context),
    completionChecks: rules.completionChecks(context),
    expectedPeriodicReports: rules.expectedPeriodicReports(plain, policy),
    suggestedAdvisor: student?.assignedAdvisor ? person(users.get(id(student.assignedAdvisor))) : null,
    documents: documents.map(serializeDocument),
    hourLogs: logs.map(serializeLog),
    reports: visibleReports.map((r) => serializeReport(r, access === 'owner' ? { activeShares: shareCounts.get(id(r)) || 0 } : {})),
  };
}

module.exports = { id, person, day, serializeDocument, serializeLog, serializeReport, serializePolicy, serializeInternship, permissionsFor, buildDetail };
