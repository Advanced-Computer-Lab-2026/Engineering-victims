const mongoose = require('mongoose');

/**
 * The institution's internship rules (spec §8, §10 step 1). One document, keyed
 * by `key: 'default'`, edited by an Administrator. Every rule the server
 * enforces reads from here, so changing policy never needs a deploy.
 */
const DEFAULT_POLICY = {
  minimumHours: 240,
  maxHoursPerDay: 10,
  countWeekends: false,
  /** 0 = Sunday … 6 = Saturday. Friday and Saturday in Egypt. */
  weekendDays: [5, 6],
  countHolidays: false,
  holidays: [],
  countRemoteWork: true,
  requireTimesheetEvidence: true,
  reportIntervalDays: 30,
  maxFileSizeMb: 10,
};

const internshipPolicySchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true },
    minimumHours: { type: Number, min: 1, max: 2000, default: DEFAULT_POLICY.minimumHours },
    maxHoursPerDay: { type: Number, min: 1, max: 16, default: DEFAULT_POLICY.maxHoursPerDay },
    countWeekends: { type: Boolean, default: DEFAULT_POLICY.countWeekends },
    weekendDays: { type: [Number], default: DEFAULT_POLICY.weekendDays },
    countHolidays: { type: Boolean, default: DEFAULT_POLICY.countHolidays },
    /** YYYY-MM-DD strings, matched against the work date. */
    holidays: { type: [String], default: DEFAULT_POLICY.holidays },
    countRemoteWork: { type: Boolean, default: DEFAULT_POLICY.countRemoteWork },
    requireTimesheetEvidence: { type: Boolean, default: DEFAULT_POLICY.requireTimesheetEvidence },
    reportIntervalDays: { type: Number, min: 7, max: 120, default: DEFAULT_POLICY.reportIntervalDays },
    maxFileSizeMb: { type: Number, min: 1, max: 25, default: DEFAULT_POLICY.maxFileSizeMb },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

/** The live policy, created with defaults the first time anything reads it. */
internshipPolicySchema.statics.current = async function current() {
  const found = await this.findOne({ key: 'default' }).lean();
  if (found) return found;
  try {
    return (await this.create({ key: 'default' })).toObject();
  } catch (err) {
    if (err.code === 11000) return this.findOne({ key: 'default' }).lean();
    throw err;
  }
};

module.exports = mongoose.model('InternshipPolicy', internshipPolicySchema);
module.exports.DEFAULT_POLICY = DEFAULT_POLICY;
