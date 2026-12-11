const mongoose = require('mongoose');

/**
 * A periodic progress report or the final report (FR-06, FR-08). A student may
 * keep a report as a Draft and share it with an Advising Student for peer
 * feedback before submitting it to the assigned Advisor.
 */
const REPORT_KINDS = ['Periodic', 'Final'];
const REPORT_STATUSES = ['Draft', 'Submitted', 'Approved', 'Changes Requested'];

const progressReportSchema = new mongoose.Schema(
  {
    internship: { type: mongoose.Schema.Types.ObjectId, ref: 'Internship', required: true, index: true },
    studentUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: REPORT_KINDS, default: 'Periodic' },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    summary: { type: String, required: true, trim: true, maxlength: 6000 },
    learningOutcomes: { type: String, required: true, trim: true, maxlength: 4000 },
    status: { type: String, enum: REPORT_STATUSES, default: 'Draft', index: true },
    submittedAt: { type: Date, default: null },
    advisorReview: {
      decision: { type: String, enum: ['Approved', 'Changes Requested', null], default: null },
      comment: { type: String, trim: true, default: '' },
      reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      reviewedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('InternshipProgressReport', progressReportSchema);
module.exports.REPORT_KINDS = REPORT_KINDS;
module.exports.REPORT_STATUSES = REPORT_STATUSES;
