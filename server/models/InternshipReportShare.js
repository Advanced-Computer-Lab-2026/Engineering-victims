const mongoose = require('mongoose');

/**
 * Grants one Advising Student read-and-comment access to one report (FR-07).
 * Access ends at `expiresAt` or when the owner revokes it; nothing else about
 * the internship (documents, hours, decisions) is ever exposed through a share.
 */
const reportShareSchema = new mongoose.Schema(
  {
    report: { type: mongoose.Schema.Types.ObjectId, ref: 'InternshipProgressReport', required: true, index: true },
    internship: { type: mongoose.Schema.Types.ObjectId, ref: 'Internship', required: true },
    sharedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sharedWithUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sharedWithStudent: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

reportShareSchema.statics.activeFilter = (now = new Date()) => ({ revokedAt: null, expiresAt: { $gt: now } });

module.exports = mongoose.model('InternshipReportShare', reportShareSchema);
