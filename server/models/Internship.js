const mongoose = require('mongoose');

/**
 * An internship a student registers for verification (Internship Verification
 * System, FR-01 – FR-09). The company never uses the portal: its contact is
 * stored for reference only, and every decision is made by university roles.
 *
 * `status` only ever changes through services/internshipWorkflow.js, which owns
 * the allowed transitions so no client can skip an approval stage.
 */
const STATUSES = [
  'Draft',
  'Submitted',
  'Coordinator Review',
  'Changes Requested',
  'Active',
  'On Hold',
  'Final Review',
  'Completed',
  'Rejected',
  'Withdrawn',
];

const WORK_MODES = ['On-site', 'Remote', 'Hybrid'];

const VERIFICATION_METHODS = [
  'Reviewed company documents',
  'Email to company contact',
  'Phone call to company contact',
  'Company registry or website check',
  'Other',
];

const RECOMMENDATIONS = ['Recommend completion', 'Do not recommend'];

const FINAL_DECISIONS = ['Completed', 'Rejected', 'Additional evidence required'];

const ObjectId = mongoose.Schema.Types.ObjectId;

/** Reference only: the contact never receives a login (spec §1). */
const companyContactSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
    phone: { type: String, trim: true, default: '', maxlength: 40 },
    jobTitle: { type: String, trim: true, default: '', maxlength: 120 },
  },
  { _id: false }
);

const internshipSchema = new mongoose.Schema(
  {
    demoKey: { type: String, trim: true },
    student: { type: ObjectId, ref: 'Student', required: true, index: true },
    studentUser: { type: ObjectId, ref: 'User', required: true, index: true },
    companyName: { type: String, required: true, trim: true, maxlength: 160 },
    role: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 4000 },
    location: { type: String, trim: true, default: '', maxlength: 160 },
    workMode: { type: String, enum: WORK_MODES, default: 'On-site' },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    expectedHours: { type: Number, required: true, min: 1, max: 2000 },
    companyContact: { type: companyContactSchema, required: true },
    status: { type: String, enum: STATUSES, default: 'Draft', index: true },
    /** The latest note a Coordinator left when sending the record back. */
    pendingRequest: {
      stage: { type: String, enum: ['eligibility', 'final', null], default: null },
      message: { type: String, trim: true, default: '' },
      requestedBy: { type: ObjectId, ref: 'User', default: null },
      requestedAt: { type: Date, default: null },
    },
    submittedAt: { type: Date, default: null },
    reviewer: { type: ObjectId, ref: 'User', default: null },
    advisor: { type: ObjectId, ref: 'User', default: null, index: true },
    advisorAssignedBy: { type: ObjectId, ref: 'User', default: null },
    advisorAssignedAt: { type: Date, default: null },
    /** FR-03: how the Coordinator confirmed the placement is real. */
    placementVerification: {
      method: { type: String, enum: [...VERIFICATION_METHODS, null], default: null },
      notes: { type: String, trim: true, default: '' },
      coordinator: { type: ObjectId, ref: 'User', default: null },
      verifiedAt: { type: Date, default: null },
    },
    finalSubmittedAt: { type: Date, default: null },
    /** FR-08: advice to the Coordinator, never the decision itself. */
    advisorRecommendation: {
      recommendation: { type: String, enum: [...RECOMMENDATIONS, null], default: null },
      comments: { type: String, trim: true, default: '' },
      advisor: { type: ObjectId, ref: 'User', default: null },
      submittedAt: { type: Date, default: null },
    },
    /** FR-03 and FR-09 decisions, oldest first. */
    reviews: [
      {
        stage: { type: String, enum: ['eligibility', 'final'], required: true },
        decision: { type: String, required: true },
        comments: { type: String, trim: true, default: '' },
        coordinator: { type: ObjectId, ref: 'User', required: true },
        reviewedAt: { type: Date, default: Date.now },
      },
    ],
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

internshipSchema.index({ demoKey: 1 }, { unique: true, sparse: true });
internshipSchema.index({ status: 1, updatedAt: -1 });

module.exports = mongoose.model('Internship', internshipSchema);
module.exports.STATUSES = STATUSES;
module.exports.WORK_MODES = WORK_MODES;
module.exports.VERIFICATION_METHODS = VERIFICATION_METHODS;
module.exports.RECOMMENDATIONS = RECOMMENDATIONS;
module.exports.FINAL_DECISIONS = FINAL_DECISIONS;
