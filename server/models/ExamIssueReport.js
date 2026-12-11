const mongoose = require('mongoose');

const ISSUE_TYPES = [
  'Missing Exam',
  'Incorrect Enrollment',
  'Wrong Time or Room',
  'Unreported Conflict',
  'Other',
];
const ISSUE_STATUSES = ['Open', 'In Review', 'Resolved', 'Dismissed'];

const examIssueReportSchema = new mongoose.Schema(
  {
    demoKey: { type: String, trim: true },
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamPeriod', default: null, index: true },
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamEvent', default: null },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    issueType: { type: String, enum: ISSUE_TYPES, required: true },
    description: { type: String, required: 'Description is required.', trim: true, minlength: 5, maxlength: 1000 },
    status: { type: String, enum: ISSUE_STATUSES, default: 'Open', required: true, index: true },
    coordinatorNote: { type: String, default: '', trim: true, maxlength: 1000 },
    handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    handledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

examIssueReportSchema.index({ demoKey: 1 }, { unique: true, sparse: true });
examIssueReportSchema.index({ periodId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('ExamIssueReport', examIssueReportSchema);
module.exports.ISSUE_TYPES = ISSUE_TYPES;
module.exports.ISSUE_STATUSES = ISSUE_STATUSES;
