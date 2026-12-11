const mongoose = require('mongoose');
const { isValidIsoDate } = require('../services/examTimeUtils');

const PERIOD_STATUSES = ['Draft', 'Published', 'Archived'];
const EXAM_TYPES = ['Midterm', 'Final', 'Makeup', 'Quiz'];

const policySchema = new mongoose.Schema(
  {
    minRestGapMinutes: {
      type: Number,
      default: 0,
      min: [0, 'Minimum rest gap cannot be negative.'],
      max: [480, 'Minimum rest gap cannot exceed 480 minutes.'],
    },
    maxExamsPerDay: {
      type: Number,
      default: null,
      min: [1, 'Maximum exams per day must be at least 1.'],
      max: [10, 'Maximum exams per day cannot exceed 10.'],
    },
    allowStudentIssueReporting: { type: Boolean, default: true },
    allowPeerConflictSharing: { type: Boolean, default: true },
  },
  { _id: false }
);

const scanSummarySchema = new mongoose.Schema(
  {
    totalStudentsScanned: { type: Number, default: 0 },
    totalEnrollmentsMatched: { type: Number, default: 0 },
    totalConflicts: { type: Number, default: 0 },
    openConflicts: { type: Number, default: 0 },
    resolvedConflicts: { type: Number, default: 0 },
    overriddenConflicts: { type: Number, default: 0 },
    operationalWarnings: { type: Number, default: 0 },
  },
  { _id: false }
);

const examPeriodSchema = new mongoose.Schema(
  {
    demoKey: { type: String, trim: true },
    name: { type: String, required: 'Period name is required.', trim: true, minlength: 3, maxlength: 120 },
    termId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: 'Academic term is required.', index: true },
    examType: { type: String, enum: EXAM_TYPES, default: 'Final', required: true },
    startDate: {
      type: String,
      required: 'Start date is required.',
      validate: { validator: isValidIsoDate, message: 'Start date must be YYYY-MM-DD.' },
    },
    endDate: {
      type: String,
      required: 'End date is required.',
      validate: { validator: isValidIsoDate, message: 'End date must be YYYY-MM-DD.' },
    },
    status: { type: String, enum: PERIOD_STATUSES, default: 'Draft', required: true },
    policy: { type: policySchema, default: () => ({}) },
    lastScanAt: { type: Date, default: null },
    lastScanBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    lastScanSummary: { type: scanSummarySchema, default: () => ({}) },
    publishedVersion: { type: Number, default: 0, min: 0 },
    publishedAt: { type: Date, default: null },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

examPeriodSchema.index({ demoKey: 1 }, { unique: true, sparse: true });
examPeriodSchema.index({ termId: 1, name: 1 }, { unique: true });

examPeriodSchema.pre('validate', function validateDates(next) {
  if (this.startDate && this.endDate && this.startDate > this.endDate) {
    const err = new Error('End date must be on or after start date.');
    err.name = 'ValidationError';
    err.status = 400;
    return next(err);
  }
  next();
});

module.exports = mongoose.model('ExamPeriod', examPeriodSchema);
module.exports.PERIOD_STATUSES = PERIOD_STATUSES;
module.exports.EXAM_TYPES = EXAM_TYPES;
