const mongoose = require('mongoose');

const PROJECT_STATUSES = ['Draft', 'Open', 'Notice', 'Finalized'];

const autofillOptInSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    optedInAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

/**
 * One group-project matchmaking campaign per published CourseOffering.
 * Lifecycle: Draft -> Open -> Notice (1-day preview & Coordinator overrides) -> Finalized.
 */
const courseProjectSchema = new mongoose.Schema(
  {
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    termId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true, index: true },
    offeringId: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true, unique: true },
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 140 },
    description: { type: String, default: '', trim: true, maxlength: 2000 },
    minTeamSize: {
      type: Number,
      required: true,
      default: 2,
      min: [1, 'Minimum team size must be at least 1.'],
      max: [20, 'Minimum team size cannot exceed 20.'],
      validate: { validator: Number.isInteger, message: 'Minimum team size must be a whole number.' },
    },
    maxTeamSize: {
      type: Number,
      required: true,
      default: 4,
      min: [1, 'Maximum team size must be at least 1.'],
      max: [20, 'Maximum team size cannot exceed 20.'],
      validate: { validator: Number.isInteger, message: 'Maximum team size must be a whole number.' },
    },
    autofillEnabled: { type: Boolean, default: true },
    formationDeadline: { type: Date, required: true },
    noticeWindowHours: {
      type: Number,
      default: 24,
      min: [1, 'Notice window must be at least 1 hour.'],
      max: [168, 'Notice window cannot exceed 168 hours (7 days).'],
      validate: { validator: Number.isInteger, message: 'Notice window must be a whole number of hours.' },
    },
    status: { type: String, enum: PROJECT_STATUSES, default: 'Draft', required: true, index: true },
    publishedAt: { type: Date, default: null },
    noticeStartedAt: { type: Date, default: null },
    noticeEndsAt: { type: Date, default: null },
    finalizedAt: { type: Date, default: null },
    /** Random hex seed persisted when entering Notice so equal-size tie-breaks stay stable during the 24h window. */
    autofillSeed: { type: String, default: '' },
    autofillOptIns: { type: [autofillOptInSchema], default: [] },
    /** Editable preview plan generated at deadline and refined by Coordinator overrides during Notice. */
    proposedPlan: { type: mongoose.Schema.Types.Mixed, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    demoKey: { type: String, trim: true, sparse: true, unique: true },
  },
  { timestamps: true }
);

courseProjectSchema.pre('validate', function checkSizes(next) {
  if (this.maxTeamSize < this.minTeamSize) {
    this.invalidate('maxTeamSize', 'Maximum team size must be at least the minimum team size.');
  }
  next();
});

courseProjectSchema.index({ status: 1, formationDeadline: 1 });
courseProjectSchema.index({ status: 1, noticeEndsAt: 1 });

module.exports = mongoose.model('CourseProject', courseProjectSchema);
module.exports.PROJECT_STATUSES = PROJECT_STATUSES;
