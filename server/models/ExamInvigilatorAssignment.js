const mongoose = require('mongoose');

const ASSIGNMENT_STATUSES = ['Assigned', 'Confirmed', 'Unavailable', 'Removed'];
const ROLE_LABELS = ['Lead Invigilator', 'Invigilator', 'Proctor'];

const examInvigilatorAssignmentSchema = new mongoose.Schema(
  {
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamEvent', required: true, index: true },
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamPeriod', required: true, index: true },
    staffId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    roleLabel: { type: String, enum: ROLE_LABELS, default: 'Invigilator' },
    assignmentStatus: { type: String, enum: ASSIGNMENT_STATUSES, default: 'Assigned', required: true },
  },
  { timestamps: true }
);

examInvigilatorAssignmentSchema.index({ examId: 1, staffId: 1 }, { unique: true });

module.exports = mongoose.model('ExamInvigilatorAssignment', examInvigilatorAssignmentSchema);
module.exports.ASSIGNMENT_STATUSES = ASSIGNMENT_STATUSES;
module.exports.ROLE_LABELS = ROLE_LABELS;
