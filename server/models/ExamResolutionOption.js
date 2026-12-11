const mongoose = require('mongoose');
const { isValidIsoDate, isValidTime } = require('../services/examTimeUtils');

const examResolutionOptionSchema = new mongoose.Schema(
  {
    conflictId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamConflict', required: true, index: true },
    periodId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamPeriod', required: true, index: true },
    targetExamId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamEvent', required: true },
    proposedDate: {
      type: String,
      required: true,
      validate: { validator: isValidIsoDate, message: 'Proposed date must be YYYY-MM-DD.' },
    },
    startTime: {
      type: String,
      required: true,
      validate: { validator: isValidTime, message: 'Start time must be HH:mm.' },
    },
    endTime: {
      type: String,
      required: true,
      validate: { validator: isValidTime, message: 'End time must be HH:mm.' },
    },
    roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamRoom', default: null },
    roomCode: { type: String, trim: true, default: '' },
    score: { type: Number, default: 0 },
    affectedStudentsCount: { type: Number, default: 0 },
    newConflictsCreated: { type: Number, default: 0 },
    isFeasible: { type: Boolean, default: true },
    constraintResults: {
      insidePeriod: { type: Boolean, default: true },
      durationPreserved: { type: Boolean, default: true },
      fixedConstraintsRespected: { type: Boolean, default: true },
      roomAvailable: { type: Boolean, default: true },
      roomCapacityOk: { type: Boolean, default: true },
      invigilatorsAvailable: { type: Boolean, default: true },
      restGapOk: { type: Boolean, default: true },
      zeroNewStudentConflicts: { type: Boolean, default: true },
      notes: { type: [String], default: [] },
    },
    generatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

examResolutionOptionSchema.index({ conflictId: 1, score: -1 });

module.exports = mongoose.model('ExamResolutionOption', examResolutionOptionSchema);
