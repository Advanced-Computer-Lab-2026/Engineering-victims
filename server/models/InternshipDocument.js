const mongoose = require('mongoose');

/**
 * Metadata for one uploaded evidence file. The bytes live in private storage
 * (services/internshipStorage.js); only the storage key is kept here, and every
 * download goes through an authorization check.
 */
const DOCUMENT_TYPES = [
  'Offer letter',
  'Internship agreement',
  'Signed timesheet',
  'Completion letter',
  'Evaluation form',
  'Report',
  'Other',
];
const REVIEW_STATUSES = ['Pending', 'Accepted', 'Rejected'];

const internshipDocumentSchema = new mongoose.Schema(
  {
    internship: { type: mongoose.Schema.Types.ObjectId, ref: 'Internship', required: true, index: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    documentType: { type: String, enum: DOCUMENT_TYPES, required: true },
    originalName: { type: String, required: true, trim: true, maxlength: 200 },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    sha256: { type: String, required: true },
    storageKey: { type: String, required: true, unique: true },
    note: { type: String, trim: true, default: '', maxlength: 500 },
    reviewStatus: { type: String, enum: REVIEW_STATUSES, default: 'Pending' },
    reviewNote: { type: String, trim: true, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: 'uploadedAt', updatedAt: true } }
);

module.exports = mongoose.model('InternshipDocument', internshipDocumentSchema);
module.exports.DOCUMENT_TYPES = DOCUMENT_TYPES;
module.exports.REVIEW_STATUSES = REVIEW_STATUSES;
