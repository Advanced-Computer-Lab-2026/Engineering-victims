const mongoose = require('mongoose');

const REQUEST_STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled'];

const slotSnapshotSchema = new mongoose.Schema(
  {
    examDate: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamRoom', default: null },
    roomCode: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const examChangeRequestSchema = new mongoose.Schema(
  {
    demoKey: { type: String, trim: true },
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamPeriod', required: true, index: true },
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamEvent', required: true, index: true },
    conflictId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamConflict', default: null },
    oldValues: { type: slotSnapshotSchema, required: true },
    proposedValues: { type: slotSnapshotSchema, required: true },
    reason: { type: String, required: 'Reason is required.', trim: true, minlength: 3, maxlength: 1000 },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: REQUEST_STATUSES, default: 'Pending', required: true, index: true },
    revalidationResult: {
      valid: { type: Boolean, default: false },
      blockers: { type: [String], default: [] },
      warnings: { type: [String], default: [] },
      affectedStudentsCount: { type: Number, default: 0 },
      checkedAt: { type: Date, default: null },
    },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: '', trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);

examChangeRequestSchema.index({ demoKey: 1 }, { unique: true, sparse: true });
examChangeRequestSchema.index({ periodId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('ExamChangeRequest', examChangeRequestSchema);
module.exports.REQUEST_STATUSES = REQUEST_STATUSES;
