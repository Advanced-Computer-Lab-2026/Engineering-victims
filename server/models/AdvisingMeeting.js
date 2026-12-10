const mongoose = require('mongoose');

/**
 * An online meeting between an Advisor or Coordinator and an Advising Student.
 *
 * The call itself runs in Google Meet, Zoom or Teams; this record holds who,
 * when and the join link. The link is created by Google Meet when the organizer
 * connected Google, or pasted by the organizer otherwise (`linkSource`).
 */
const advisingMeetingSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    organizer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    demoKey: { type: String, unique: true, sparse: true },
    topic: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    joinUrl: { type: String, required: true },
    linkSource: { type: String, enum: ['google', 'pasted'], required: true },
    /** The organizer's Google Calendar event, so cancelling can remove it too. */
    googleEventId: { type: String, default: null },
    status: { type: String, enum: ['Scheduled', 'Cancelled'], default: 'Scheduled' },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

advisingMeetingSchema.index({ status: 1, startsAt: 1 });

module.exports = mongoose.model('AdvisingMeeting', advisingMeetingSchema);
