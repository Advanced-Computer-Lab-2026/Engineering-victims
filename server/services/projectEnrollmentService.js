const CourseSlot = require('../models/CourseSlot');
const StudentSchedule = require('../models/StudentSchedule');
const Student = require('../models/Student');
const User = require('../models/User');

const idOf = (value) => String(value?._id ?? value ?? '');

/**
 * Resolves the active Student directory record for a signed-in Student user.
 */
async function resolveActiveStudentForUser(user) {
  if (!user || user.isActive === false) return null;
  const email = user.email ? String(user.email).toLowerCase() : null;
  const student = email
    ? await Student.findOne({ email, isActive: { $ne: false } }).lean()
    : null;
  if (student) return student;
  if (user.studentId) {
    return Student.findOne({ studentId: user.studentId, isActive: { $ne: false } }).lean();
  }
  return null;
}

/**
 * Returns every active Student enrolled in a specific CourseOffering via
 * Active or Processed StudentSchedule rows.
 */
async function getEnrolledStudentsForOffering(offeringId) {
  const slots = await CourseSlot.find({ offeringId }).select('_id').lean();
  if (!slots.length) return [];
  const slotIds = slots.map((slot) => slot._id);
  const studentIds = await StudentSchedule.distinct('studentId', {
    slotId: { $in: slotIds },
    status: { $in: ['Active', 'Processed'] },
  });
  if (!studentIds.length) return [];
  const students = await Student.find({
    _id: { $in: studentIds },
    isActive: { $ne: false },
  })
    .select('_id fullName studentId email major currentSemester studentType assignedAdvisor')
    .sort({ studentId: 1, fullName: 1 })
    .lean();
  return students;
}

/**
 * Returns the set of CourseOffering IDs in which a given Student is enrolled
 * via Active or Processed StudentSchedule rows.
 */
async function getEnrolledOfferingIdsForStudent(studentId) {
  const rows = await StudentSchedule.find({
    studentId,
    status: { $in: ['Active', 'Processed'] },
  })
    .populate({ path: 'slotId', select: 'offeringId' })
    .lean();
  const set = new Set();
  for (const row of rows) {
    const offeringId = row.slotId?.offeringId;
    if (offeringId) set.add(idOf(offeringId));
  }
  return set;
}

/**
 * Checks whether a specific student is enrolled in a specific CourseOffering.
 */
async function isStudentEnrolledInOffering(studentId, offeringId) {
  const slots = await CourseSlot.find({ offeringId }).select('_id').lean();
  if (!slots.length) return false;
  const exists = await StudentSchedule.exists({
    studentId,
    slotId: { $in: slots.map((slot) => slot._id) },
    status: { $in: ['Active', 'Processed'] },
  });
  return Boolean(exists);
}

/**
 * Maps Student emails to User IDs for targeted in-app notifications.
 */
async function resolveUserIdsForStudents(students) {
  const emails = [...new Set(students.map((s) => s.email && String(s.email).toLowerCase()).filter(Boolean))];
  if (!emails.length) return new Map();
  const users = await User.find({ email: { $in: emails }, isActive: { $ne: false } })
    .select('_id email')
    .lean();
  return new Map(users.map((u) => [String(u.email).toLowerCase(), idOf(u._id)]));
}

module.exports = {
  idOf,
  resolveActiveStudentForUser,
  getEnrolledStudentsForOffering,
  getEnrolledOfferingIdsForStudent,
  isStudentEnrolledInOffering,
  resolveUserIdsForStudents,
};
