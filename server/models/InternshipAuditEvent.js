const mongoose = require('mongoose');

/**
 * Append-only history of every approval, rejection, edit and status change
 * (FR-10, spec §8). Updates are refused at the model layer so no code path can
 * rewrite what happened; only whole-record cleanup (deleteMany) is allowed,
 * which the demo seed uses to rebuild its fixtures.
 */
const internshipAuditEventSchema = new mongoose.Schema(
  {
    internship: { type: mongoose.Schema.Types.ObjectId, ref: 'Internship', default: null, index: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    actorName: { type: String, required: true, trim: true },
    actorRole: { type: String, required: true, trim: true },
    action: { type: String, required: true, trim: true },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, default: null },
    summary: { type: String, trim: true, default: '' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { versionKey: false }
);

internshipAuditEventSchema.index({ internship: 1, timestamp: 1 });

const refuse = function refuse(next) {
  next(new Error('Internship audit events are append-only.'));
};
['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'findOneAndDelete', 'deleteOne'].forEach(
  (hook) => internshipAuditEventSchema.pre(hook, refuse)
);
internshipAuditEventSchema.pre('save', function onSave(next) {
  if (!this.isNew) return refuse(next);
  next();
});

module.exports = mongoose.model('InternshipAuditEvent', internshipAuditEventSchema);
