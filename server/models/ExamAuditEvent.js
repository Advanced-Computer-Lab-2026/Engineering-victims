const mongoose = require('mongoose');

const examAuditEventSchema = new mongoose.Schema(
  {
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamPeriod', default: null, index: true },
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamEvent', default: null, index: true },
    conflictId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamConflict', default: null },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    actorName: { type: String, required: true, trim: true },
    actorRole: { type: String, required: true, trim: true },
    action: { type: String, required: true, trim: true, index: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

examAuditEventSchema.index({ periodId: 1, timestamp: -1 });

module.exports = mongoose.model('ExamAuditEvent', examAuditEventSchema);
