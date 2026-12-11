const mongoose = require('mongoose');

/**
 * Append-only audit log for every project matchmaking action (setup, publish,
 * team creation/joining, private request decisions, notice transitions,
 * Coordinator manual overrides, and finalization).
 */
const projectMatchmakingAuditEventSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseProject', required: true, index: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, required: true, trim: true },
    actorRole: { type: String, required: true, trim: true },
    action: { type: String, required: true, trim: true },
    summary: { type: String, trim: true, default: '' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { versionKey: false }
);

projectMatchmakingAuditEventSchema.index({ projectId: 1, timestamp: -1 });

const refuse = function refuse(next) {
  next(new Error('Project matchmaking audit events are append-only.'));
};

['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'findOneAndDelete', 'deleteOne'].forEach(
  (hook) => projectMatchmakingAuditEventSchema.pre(hook, refuse)
);

projectMatchmakingAuditEventSchema.pre('save', function onSave(next) {
  if (!this.isNew) return refuse(next);
  next();
});

module.exports = mongoose.model('ProjectMatchmakingAuditEvent', projectMatchmakingAuditEventSchema);
