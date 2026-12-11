const mongoose = require('mongoose');

const JOIN_REQUEST_STATUSES = ['Pending', 'Approved', 'Rejected', 'Withdrawn', 'Cancelled'];

/**
 * Private team join request created when a student submits a team's join code.
 * The team's leader approves or rejects the request while formation is Open.
 */
const projectJoinRequestSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseProject', required: true, index: true },
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProjectTeam', required: true, index: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    status: { type: String, enum: JOIN_REQUEST_STATUSES, default: 'Pending', required: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    note: { type: String, default: '', trim: true, maxlength: 300 },
  },
  { timestamps: true }
);

projectJoinRequestSchema.index(
  { projectId: 1, teamId: 1, studentId: 1 },
  { unique: true, partialFilterExpression: { status: 'Pending' } }
);

module.exports = mongoose.model('ProjectJoinRequest', projectJoinRequestSchema);
module.exports.JOIN_REQUEST_STATUSES = JOIN_REQUEST_STATUSES;
