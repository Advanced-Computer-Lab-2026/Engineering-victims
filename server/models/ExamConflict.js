const mongoose = require('mongoose');

const CONFLICT_TYPES = ['DIRECT_OVERLAP', 'INSUFFICIENT_GAP', 'SAME_DAY_LIMIT'];
const SEVERITIES = ['High', 'Medium', 'Low'];
const CONFLICT_STATUSES = ['Open', 'Under Review', 'Resolved', 'Overridden', 'Outdated'];

const examConflictSchema = new mongoose.Schema(
  {
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamPeriod', required: true, index: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    examId1: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamEvent', required: true },
    examId2: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamEvent', default: null },
    examIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ExamEvent' }],
    pairKey: { type: String, required: true },
    conflictType: { type: String, enum: CONFLICT_TYPES, required: true },
    severity: { type: String, enum: SEVERITIES, required: true },
    isMandatory: { type: Boolean, default: true },
    status: { type: String, enum: CONFLICT_STATUSES, default: 'Open', required: true, index: true },
    description: { type: String, default: '', trim: true },
    overlapMinutes: { type: Number, default: null },
    gapMinutes: { type: Number, default: null },
    resolutionSummary: { type: String, default: '', trim: true },
    overrideReason: { type: String, default: '', trim: true, maxlength: 1000 },
    overriddenBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    overriddenAt: { type: Date, default: null },
    scanRunId: { type: String, default: '' },
    detectedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

examConflictSchema.index({ periodId: 1, pairKey: 1 }, { unique: true });
examConflictSchema.index({ periodId: 1, status: 1, conflictType: 1 });

module.exports = mongoose.model('ExamConflict', examConflictSchema);
module.exports.CONFLICT_TYPES = CONFLICT_TYPES;
module.exports.SEVERITIES = SEVERITIES;
module.exports.CONFLICT_STATUSES = CONFLICT_STATUSES;
