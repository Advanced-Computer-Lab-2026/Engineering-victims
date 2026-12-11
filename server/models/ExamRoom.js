const mongoose = require('mongoose');

const ROOM_STATUSES = ['Available', 'Maintenance', 'Unavailable'];

const examRoomSchema = new mongoose.Schema(
  {
    roomCode: { type: String, required: 'Room code is required.', trim: true },
    building: { type: String, required: 'Building is required.', trim: true },
    capacity: {
      type: Number,
      required: 'Capacity is required.',
      min: [1, 'Room capacity must be at least 1.'],
      max: [2000, 'Room capacity cannot exceed 2000.'],
      validate: { validator: Number.isInteger, message: 'Room capacity must be a whole number.' },
    },
    status: { type: String, enum: ROOM_STATUSES, default: 'Available', required: true },
    notes: { type: String, default: '', trim: true, maxlength: 400 },
  },
  { timestamps: true }
);

examRoomSchema.index({ roomCode: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

module.exports = mongoose.model('ExamRoom', examRoomSchema);
module.exports.ROOM_STATUSES = ROOM_STATUSES;
