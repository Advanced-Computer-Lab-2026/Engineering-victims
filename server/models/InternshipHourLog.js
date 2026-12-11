const mongoose = require('mongoose');

/**
 * One dated work-hour entry (FR-05). `minutes` is always calculated on the
 * server from the times and break; a client-supplied total is never stored.
 * Only `Approved` entries count toward verified hours.
 */
const LOG_STATUSES = ['Submitted', 'Approved', 'Rejected'];

const internshipHourLogSchema = new mongoose.Schema(
  {
    internship: { type: mongoose.Schema.Types.ObjectId, ref: 'Internship', required: true, index: true },
    studentUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    workDate: { type: Date, required: true },
    startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    breakMinutes: { type: Number, default: 0, min: 0 },
    workMode: { type: String, enum: ['On-site', 'Remote'], default: 'On-site' },
    activities: { type: String, required: true, trim: true, maxlength: 1000 },
    minutes: { type: Number, required: true, min: 1 },
    evidenceDocument: { type: mongoose.Schema.Types.ObjectId, ref: 'InternshipDocument', default: null },
    status: { type: String, enum: LOG_STATUSES, default: 'Submitted', index: true },
    /** HourLogReviews in the spec: every advisor decision, oldest first. */
    reviews: [
      {
        reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        decision: { type: String, enum: ['Approved', 'Rejected'], required: true },
        comment: { type: String, trim: true, default: '' },
        reviewedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

internshipHourLogSchema.index({ studentUser: 1, workDate: 1 });

module.exports = mongoose.model('InternshipHourLog', internshipHourLogSchema);
module.exports.LOG_STATUSES = LOG_STATUSES;
