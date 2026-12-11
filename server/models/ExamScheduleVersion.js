const mongoose = require('mongoose');

const snapshotEventSchema = new mongoose.Schema(
  {
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamEvent', required: true },
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
    courseCode: { type: String, required: true },
    courseName: { type: String, required: true },
    examType: { type: String, required: true },
    sectionLabel: { type: String, default: 'All enrolled' },
    cohortFilter: {
      studyGroup: { type: String, trim: true, default: null },
      groupNumber: { type: Number, min: 1, default: null },
      semester: { type: Number, min: 1, max: 10, default: null },
    },
    examDate: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    roomCode: { type: String, default: '' },
    roomBuilding: { type: String, default: '' },
    enrolledCount: { type: Number, default: 0 },
  },
  { _id: false }
);

const examScheduleVersionSchema = new mongoose.Schema(
  {
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamPeriod', required: true, index: true },
    versionNumber: { type: Number, required: true, min: 1 },
    publishedAt: { type: Date, required: true, default: Date.now },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changeSummary: { type: String, default: '', trim: true, maxlength: 1000 },
    openOverridesCount: { type: Number, default: 0 },
    snapshotEvents: { type: [snapshotEventSchema], default: [] },
  },
  { timestamps: true }
);

examScheduleVersionSchema.index({ periodId: 1, versionNumber: 1 }, { unique: true });

module.exports = mongoose.model('ExamScheduleVersion', examScheduleVersionSchema);
