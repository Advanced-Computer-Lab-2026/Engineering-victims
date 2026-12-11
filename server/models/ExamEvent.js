const mongoose = require('mongoose');
const { isValidIsoDate, isValidTime, toMinutes } = require('../services/examTimeUtils');
const { EXAM_TYPES } = require('./ExamPeriod');

const EVENT_STATUSES = ['Draft', 'Scheduled', 'Needs Review', 'Published', 'Cancelled'];

const cohortFilterSchema = new mongoose.Schema(
  {
    studyGroup: { type: String, trim: true, default: null },
    groupNumber: { type: Number, min: 1, default: null },
    semester: { type: Number, min: 1, max: 10, default: null },
  },
  { _id: false }
);

const fixedConstraintsSchema = new mongoose.Schema(
  {
    lockedDate: { type: Boolean, default: false },
    lockedTime: { type: Boolean, default: false },
    lockedRoom: { type: Boolean, default: false },
    notes: { type: String, trim: true, default: '', maxlength: 300 },
  },
  { _id: false }
);

const examEventSchema = new mongoose.Schema(
  {
    demoKey: { type: String, trim: true },
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamPeriod', required: true, index: true },
    termId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true, index: true },
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    cohortFilter: { type: cohortFilterSchema, default: () => ({}) },
    sectionLabel: { type: String, trim: true, default: 'All enrolled' },
    examDate: {
      type: String,
      required: 'Exam date is required.',
      validate: { validator: isValidIsoDate, message: 'Exam date must be YYYY-MM-DD.' },
    },
    startTime: {
      type: String,
      required: 'Start time is required.',
      validate: { validator: isValidTime, message: 'Start time must be in HH:mm format.' },
    },
    endTime: {
      type: String,
      required: 'End time is required.',
      validate: { validator: isValidTime, message: 'End time must be in HH:mm format.' },
    },
    durationMinutes: {
      type: Number,
      min: [15, 'Exam duration must be at least 15 minutes.'],
      max: [600, 'Exam duration cannot exceed 600 minutes.'],
    },
    roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamRoom', default: null },
    roomCode: { type: String, trim: true, default: '' },
    examType: { type: String, enum: EXAM_TYPES, default: 'Final', required: true },
    fixedConstraints: { type: fixedConstraintsSchema, default: () => ({}) },
    status: { type: String, enum: EVENT_STATUSES, default: 'Scheduled', required: true },
    version: { type: Number, default: 1, min: 1 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

examEventSchema.index({ demoKey: 1 }, { unique: true, sparse: true });
examEventSchema.index({ periodId: 1, examDate: 1, startTime: 1 });

examEventSchema.pre('validate', function validateTiming(next) {
  if (this.startTime && this.endTime && isValidTime(this.startTime) && isValidTime(this.endTime)) {
    const diff = toMinutes(this.endTime) - toMinutes(this.startTime);
    if (diff <= 0) {
      const err = new Error('End time must be after start time.');
      err.name = 'ValidationError';
      err.status = 400;
      return next(err);
    }
    if (!this.durationMinutes) {
      this.durationMinutes = diff;
    }
  }
  const parts = [];
  if (this.cohortFilter?.studyGroup) parts.push(this.cohortFilter.studyGroup);
  if (this.cohortFilter?.groupNumber != null) parts.push(`Group ${this.cohortFilter.groupNumber}`);
  if (this.cohortFilter?.semester != null) parts.push(`Sem ${this.cohortFilter.semester}`);
  if (parts.length > 0) this.sectionLabel = parts.join(' · ');
  else if (!this.sectionLabel) this.sectionLabel = 'All enrolled';
  next();
});

module.exports = mongoose.model('ExamEvent', examEventSchema);
module.exports.EVENT_STATUSES = EVENT_STATUSES;
