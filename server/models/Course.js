const mongoose = require('mongoose');

const COURSE_TYPES = ['Core', 'Elective', 'Huma'];
const MAJORS = ['Computer Science', 'DMET'];
const SEASONS = ['Winter', 'Spring', 'Summer'];
const SUMMER_ROUNDS = [1, 2];

/**
 * "csen  501" and "CSEN501" are the same course as "CSEN 501". A mixed-case
 * prefix is kept as typed because the curriculum has codes such as CHEMp 102
 * and CHEMt 102, where the case carries meaning.
 */
const normalizeCode = (value) => {
  if (typeof value !== 'string') return value;
  const compact = value.trim().replace(/\s+/g, ' ');
  const match = compact.match(/^([A-Za-z]+)\s?(\d+)$/);
  if (!match) return compact;
  const prefix = match[1] === match[1].toLowerCase() ? match[1].toUpperCase() : match[1];
  return `${prefix} ${match[2]}`;
};

const hours = (label) => ({
  type: Number,
  default: 0,
  min: [0, `${label} cannot be negative.`],
  max: [12, `${label} cannot be more than 12.`],
  validate: { validator: Number.isInteger, message: `${label} must be a whole number.` },
});

const recommendedSemesterByMajorSchema = new mongoose.Schema(
  {
    major: {
      type: String,
      enum: { values: MAJORS, message: 'Major must be Computer Science or DMET.' },
      required: true,
    },
    semester: {
      type: Number,
      required: true,
      min: [1, 'Recommended semester must be between 1 and 10.'],
      max: [10, 'Recommended semester must be between 1 and 10.'],
      validate: { validator: Number.isInteger, message: 'Recommended semester must be a whole number.' },
    },
  },
  { _id: false }
);

const courseSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: 'Course code is required.',
      set: normalizeCode,
      match: [/^[A-Za-z]{2,6} \d{3,4}$/, 'Course code should look like CSEN 501.'],
    },
    name: { type: String, required: 'Course name is required.', trim: true },
    creditHours: {
      type: Number,
      required: 'Credit hours are required.',
      min: [1, 'Credit hours must be at least 1.'],
      max: [12, 'Credit hours cannot be more than 12.'],
      validate: { validator: Number.isInteger, message: 'Credit hours must be a whole number.' },
    },
    // Weekly contact hours from the curriculum sheet (2 hours = 1 session).
    lectureHours: hours('Lecture hours'),
    tutorialHours: hours('Tutorial hours'),
    labHours: hours('Lab hours'),
    courseType: {
      type: String,
      enum: { values: COURSE_TYPES, message: 'Course type must be Core, Elective or Huma.' },
      required: 'Course type is required.',
    },
    faculty: { type: String, required: 'Faculty is required.', trim: true, default: 'MET' },
    majors: {
      type: [{ type: String, enum: { values: MAJORS, message: 'Major must be Computer Science or DMET.' } }],
      validate: { validator: (value) => value.length > 0, message: 'Choose at least one major.' },
    },
    recommendedSemester: {
      type: Number,
      required: 'Recommended semester is required.',
      min: [1, 'Recommended semester must be between 1 and 10.'],
      max: [10, 'Recommended semester must be between 1 and 10.'],
      validate: { validator: Number.isInteger, message: 'Recommended semester must be a whole number.' },
    },
    // A few curriculum rows are shared by both majors but placed in different
    // semesters per the workbook. Entries here override the fallback above.
    recommendedSemesterByMajor: { type: [recommendedSemesterByMajorSchema], default: [] },
    offeringSeasons: {
      type: [{ type: String, enum: { values: SEASONS, message: 'Season must be Winter, Spring or Summer.' } }],
      validate: { validator: (value) => value.length > 0, message: 'Choose at least one offering season.' },
    },
    // GUC runs two Summer rounds. Empty means the course is not offered in
    // Summer; [1], [2] or [1, 2] say which round(s) run it. Adding a round also
    // adds Summer to offeringSeasons (see the pre-validate hook below), so the
    // graduation-plan rules and the academic path agree.
    summerRounds: {
      type: [{ type: Number, enum: { values: SUMMER_ROUNDS, message: 'Summer round must be 1 or 2.' } }],
      default: [],
    },
    prerequisites: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Req 21 soft-deletes by flipping this flag; list endpoints hide inactive rows.
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

courseSchema.pre('validate', function normalizeSummerRounds(next) {
  const rounds = [...new Set(this.summerRounds ?? [])].sort();
  if (rounds.length !== (this.summerRounds ?? []).length) this.summerRounds = rounds;
  if (rounds.length && !(this.offeringSeasons ?? []).includes('Summer')) {
    this.offeringSeasons = [...(this.offeringSeasons ?? []), 'Summer'];
  }
  next();
});

courseSchema.pre('validate', function validateMajorSemesterOverrides(next) {
  const seen = new Set();
  for (const entry of this.recommendedSemesterByMajor ?? []) {
    if (!this.majors.includes(entry.major)) {
      this.invalidate('recommendedSemesterByMajor', `${entry.major} is not selected for this course.`);
    }
    if (seen.has(entry.major)) {
      this.invalidate('recommendedSemesterByMajor', `Only one semester override is allowed for ${entry.major}.`);
    }
    seen.add(entry.major);
  }
  next();
});

// Case-insensitive, so "csen 501" cannot sit next to "CSEN 501".
courseSchema.index({ code: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

const FIELD_LABELS = {
  code: 'Course code',
  name: 'Course name',
  creditHours: 'Credit hours',
  lectureHours: 'Lecture hours',
  tutorialHours: 'Tutorial hours',
  labHours: 'Lab hours',
  courseType: 'Course type',
  faculty: 'Faculty',
  majors: 'Major',
  recommendedSemester: 'Recommended semester',
  recommendedSemesterByMajor: 'Major-specific recommended semesters',
  offeringSeasons: 'Offering season',
  summerRounds: 'Summer rounds',
  prerequisites: 'Prerequisites',
};

module.exports = mongoose.model('Course', courseSchema);
module.exports.FIELD_LABELS = FIELD_LABELS;
module.exports.COURSE_TYPES = COURSE_TYPES;
module.exports.MAJORS = MAJORS;
module.exports.SEASONS = SEASONS;
module.exports.SUMMER_ROUNDS = SUMMER_ROUNDS;
module.exports.normalizeCode = normalizeCode;
module.exports.recommendedSemesterByMajorSchema = recommendedSemesterByMajorSchema;
