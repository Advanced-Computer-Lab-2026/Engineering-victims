const StudentSchedule = require('../models/StudentSchedule');
const Student = require('../models/Student');
const Course = require('../models/Course');
const ExamInvigilatorAssignment = require('../models/ExamInvigilatorAssignment');

const idOf = (value) => String(value?._id ?? value ?? '');

/**
 * Resolves the Student directory record for a logged-in User.
 */
async function resolveStudentForUser(user) {
  if (!user) return null;
  const email = user.email ? String(user.email).toLowerCase() : null;
  if (email) {
    const byEmail = await Student.findOne({ email }).lean();
    if (byEmail) return byEmail;
  }
  if (user.studentId) {
    return Student.findOne({ studentId: user.studentId }).lean();
  }
  return null;
}

/**
 * Loads active/processed student course enrollments for an AcademicTerm.
 * Draft schedules and inactive students are excluded (FR-02 & Section 11).
 */
async function loadTermEnrollments(termId) {
  const rows = await StudentSchedule.find({
    termId,
    status: { $in: ['Active', 'Processed'] },
  })
    .populate({
      path: 'studentId',
      select: 'fullName email studentId studentType major currentSemester studyGroup assignedAdvisor isActive',
    })
    .populate({
      path: 'slotId',
      select: 'offeringId groupNumber slotType',
      populate: {
        path: 'offeringId',
        select: 'courseId termId publicationStatus',
        populate: {
          path: 'courseId',
          select: 'code name creditHours majors isActive',
        },
      },
    })
    .lean();

  const enrollmentsByStudent = new Map();

  for (const row of rows) {
    const student = row.studentId;
    if (!student || student.isActive === false) continue;
    const slot = row.slotId;
    const offering = slot?.offeringId;
    const course = offering?.courseId;
    if (!course || course.isActive === false) continue;

    const sKey = idOf(student);
    let entry = enrollmentsByStudent.get(sKey);
    if (!entry) {
      entry = {
        student,
        courses: new Map(),
      };
      enrollmentsByStudent.set(sKey, entry);
    }

    const cKey = idOf(course);
    let courseEntry = entry.courses.get(cKey);
    if (!courseEntry) {
      courseEntry = {
        course,
        groupNumbers: new Set(),
      };
      entry.courses.set(cKey, courseEntry);
    }
    if (slot.groupNumber != null) {
      courseEntry.groupNumbers.add(Number(slot.groupNumber));
    }
  }

  return enrollmentsByStudent;
}

/**
 * Checks whether a given exam event applies to a student's enrollment record.
 */
function examMatchesStudentEnrollment(exam, studentEnrollment) {
  if (!exam || !studentEnrollment) return false;
  if (exam.status === 'Cancelled') return false;

  const courseId = idOf(exam.courseId);
  const courseEntry = studentEnrollment.courses.get(courseId);
  if (!courseEntry) return false;

  const filter = exam.cohortFilter || {};
  if (filter.studyGroup && studentEnrollment.student.studyGroup !== filter.studyGroup) {
    return false;
  }
  if (filter.groupNumber != null && !courseEntry.groupNumbers.has(Number(filter.groupNumber))) {
    return false;
  }
  if (filter.semester != null && Number(studentEnrollment.student.currentSemester) !== Number(filter.semester)) {
    return false;
  }
  return true;
}

/**
 * Returns every active student enrolled in a specific exam event.
 */
function getStudentsForExam(exam, enrollmentsByStudent) {
  const matched = [];
  for (const studentEnrollment of enrollmentsByStudent.values()) {
    if (examMatchesStudentEnrollment(exam, studentEnrollment)) {
      matched.push(studentEnrollment.student);
    }
  }
  return matched;
}

/**
 * Loads active invigilator assignments for a period grouped by examId.
 */
async function loadPeriodInvigilators(periodId) {
  const assignments = await ExamInvigilatorAssignment.find({
    periodId,
    assignmentStatus: { $in: ['Assigned', 'Confirmed'] },
  })
    .populate('staffId', 'fullName email role isActive')
    .lean();

  const byExam = new Map();
  for (const row of assignments) {
    const key = idOf(row.examId);
    const list = byExam.get(key) ?? [];
    list.push(row);
    byExam.set(key, list);
  }
  return byExam;
}

module.exports = {
  idOf,
  resolveStudentForUser,
  loadTermEnrollments,
  examMatchesStudentEnrollment,
  getStudentsForExam,
  loadPeriodInvigilators,
};
