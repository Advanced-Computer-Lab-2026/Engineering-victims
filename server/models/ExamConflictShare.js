const mongoose = require('mongoose');

const examConflictShareSchema = new mongoose.Schema(
  {
    demoKey: { type: String, trim: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    sharedWithStudentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    sharedWithUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    note: { type: String, default: '', trim: true, maxlength: 240 },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

examConflictShareSchema.index({ demoKey: 1 }, { unique: true, sparse: true });
examConflictShareSchema.index({ studentId: 1, sharedWithStudentId: 1 });

module.exports = mongoose.model('ExamConflictShare', examConflictShareSchema);
