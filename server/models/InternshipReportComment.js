const mongoose = require('mongoose');

/**
 * A comment on a progress report, labelled by the author's relationship to it
 * (spec §7). Peer feedback is non-binding and never counts as an approval.
 */
const AUTHOR_LABELS = ['Advisor', 'Peer feedback', 'Student'];

const reportCommentSchema = new mongoose.Schema(
  {
    report: { type: mongoose.Schema.Types.ObjectId, ref: 'InternshipProgressReport', required: true, index: true },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    authorLabel: { type: String, enum: AUTHOR_LABELS, required: true },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('InternshipReportComment', reportCommentSchema);
module.exports.AUTHOR_LABELS = AUTHOR_LABELS;
