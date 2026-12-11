const mongoose = require('mongoose');

const TEAM_VISIBILITIES = ['Public', 'Private'];
const TEAM_STATUSES = ['Active', 'Merged', 'Dissolved'];
const TEAM_ORIGINS = ['student', 'autofill', 'coordinator'];
const MEMBER_ADDED_BY = ['creator', 'join', 'code_approval', 'autofill', 'coordinator'];

const teamMemberSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    joinedAt: { type: Date, default: Date.now },
    addedBy: { type: String, enum: MEMBER_ADDED_BY, default: 'creator' },
  },
  { _id: false }
);

const resolutionSummarySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ['kept', 'merged_into', 'received_merge', 'broken_up', 'accepted_small', 'created_by_autofill'],
      default: 'kept',
    },
    targetTeamId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProjectTeam', default: null },
    targetTeamName: { type: String, default: '' },
    note: { type: String, default: '' },
  },
  { _id: false }
);

const projectTeamSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseProject', required: true, index: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    normalizedName: { type: String, required: true, trim: true, lowercase: true },
    visibility: { type: String, enum: TEAM_VISIBILITIES, default: 'Public', required: true },
    /**
     * Private team invite code. Excluded from default queries (`select: false`)
     * so public listings can never accidentally expose private codes.
     */
    joinCode: { type: String, default: null, trim: true, uppercase: true, select: false },
    leaderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    members: { type: [teamMemberSchema], default: [] },
    status: { type: String, enum: TEAM_STATUSES, default: 'Active', required: true },
    acceptedUnderMin: { type: Boolean, default: false },
    origin: { type: String, enum: TEAM_ORIGINS, default: 'student', required: true },
    resolutionSummary: { type: resolutionSummarySchema, default: null },
    demoKey: { type: String, trim: true, sparse: true, unique: true },
  },
  { timestamps: true }
);

projectTeamSchema.pre('validate', function syncNormalizedName(next) {
  if (typeof this.name === 'string') {
    this.normalizedName = this.name.trim().replace(/\s+/g, ' ').toLowerCase();
  }
  next();
});

projectTeamSchema.index(
  { projectId: 1, normalizedName: 1 },
  { unique: true, partialFilterExpression: { status: 'Active' } }
);
projectTeamSchema.index(
  { projectId: 1, joinCode: 1 },
  { unique: true, partialFilterExpression: { status: 'Active', joinCode: { $type: 'string' } } }
);
projectTeamSchema.index({ projectId: 1, 'members.studentId': 1 });

module.exports = mongoose.model('ProjectTeam', projectTeamSchema);
module.exports.TEAM_VISIBILITIES = TEAM_VISIBILITIES;
module.exports.TEAM_STATUSES = TEAM_STATUSES;
module.exports.TEAM_ORIGINS = TEAM_ORIGINS;
module.exports.MEMBER_ADDED_BY = MEMBER_ADDED_BY;
