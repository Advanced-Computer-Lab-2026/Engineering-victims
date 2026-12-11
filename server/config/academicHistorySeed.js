const CourseRecord = require('../models/CourseRecord');
const { recommendedSemesterFor } = require('../services/courseSemester');

/**
 * Req 54 demo academic histories.
 *
 * The evaluation database list has no grades or completed courses, and the
 * database cannot be edited during evaluation, so every demo student gets
 * a history generated from their own directory record:
 *
 * - every non-elective course of their major from an earlier semester is
 *   Completed, in the term that semester fell in;
 * - every current-semester course is In Progress for Normal Students, whose
 *   processed schedule is already assigned; Advising Students only get
 *   unpublished courses as In Progress;
 * - for Advising Students, the current-semester courses some term has
 *   published are left with no record at all. Req 62's draft only offers
 *   courses the student has not attempted, so without this every student's own
 *   semester would already be In Progress and the advisor would have nothing
 *   to add.
 * - grades follow academic standing, so a Probation student's GPA is visibly
 *   weaker than a Good Standing one's, and each Probation student has one
 *   failed course that shows up again under remaining courses.
 *
 * Grades are picked by a fixed hash of student ID and course code, so the data
 * is identical on every seed run. Dina Mostafa (semester 1) has nothing graded
 * yet, and the semester-8 students (bachelor project) have no current courses,
 * so both of those empty states have real accounts.
 */
const CURRENT_TERM = { startYear: 2026, season: 'Winter' };

const GRADE_POOLS = {
  'Good Standing': ['A+', 'A', 'A-', 'B+', 'B', 'A', 'B+', 'A-', 'B-', 'B'],
  Probation: ['C', 'C-', 'D+', 'C+', 'D', 'C-', 'D+', 'C', 'B-', 'D'],
  Dismissed: ['D', 'D+', 'F', 'C-', 'D'],
};

const hash = (text) => [...text].reduce((sum, char, index) => sum + char.charCodeAt(0) * (index + 1), 0);

/** "2026/2027 Winter" is `back` = 0; each step back alternates Spring and Winter. */
const termLabel = (back) => {
  let { startYear, season } = CURRENT_TERM;
  for (let step = 0; step < back; step += 1) {
    if (season === 'Winter') {
      season = 'Spring';
      startYear -= 1;
    } else {
      season = 'Winter';
    }
  }
  return `${startYear}/${startYear + 1} ${season}`;
};

/**
 * How many terms back each finished semester was taken. The catalogue offers
 * odd semesters in Winter and even ones in Spring, so each semester is placed
 * in the nearest earlier term of its own season. A student whose current
 * semester does not match the current term's season therefore has one gap term,
 * rather than a Winter course recorded in a Spring term.
 */
const termsBackBySemester = (currentSemester) => {
  const result = new Map();
  let back = 0;
  for (let semester = currentSemester - 1; semester >= 1; semester -= 1) {
    const season = semester % 2 === 1 ? 'Winter' : 'Spring';
    back += 1;
    while (!termLabel(back).endsWith(season)) back += 1;
    result.set(semester, back);
  }
  return result;
};

const gradeFor = (student, course) => {
  // Hana is also the deferred-payment demo account. Keep her generated GPA
  // below the 3.70 threshold used by the extra-hours eligibility rule so her
  // stored Good Standing remains eligible for that live payment journey.
  const pool = student.studentId === '64-40077'
    ? ['C', 'B-', 'B', 'B', 'B+']
    : GRADE_POOLS[student.academicStanding] ?? GRADE_POOLS['Good Standing'];
  return pool[hash(`${student.studentId}|${course.code}`) % pool.length];
};

const buildHistoryRows = ({ students, courses, offerings = [] }) => {
  const rows = [];

  // The courses some term has published. These are the only current-semester
  // courses an advisor could add to a draft, so they are left without a record
  // for Advising Students. A course no term publishes cannot be added anywhere
  // and stays In Progress.
  const publishedCourseIds = new Set(
    offerings
      .filter((offering) => offering.publicationStatus === 'Published')
      .map((offering) => String(offering.courseId))
  );

  students
    .filter((student) => ['Normal Student', 'Advising Student'].includes(student.studentType))
    .forEach((student) => {
      const ownCourses = courses.filter(
        (course) =>
          course.courseType !== 'Elective' &&
          course.majors.includes(student.major) &&
          recommendedSemesterFor(course, student.major) <= student.currentSemester
      );

      const completed = ownCourses.filter((course) => recommendedSemesterFor(course, student.major) < student.currentSemester);
      const enrolled = ownCourses.filter(
        (course) =>
          recommendedSemesterFor(course, student.major) === student.currentSemester &&
          (student.studentType === 'Normal Student' || !publishedCourseIds.has(String(course._id)))
      );

      // The failed course: the first core course of the latest finished semester.
      const failed =
        student.academicStanding === 'Probation'
          ? completed
              .filter((course) => course.courseType === 'Core')
              .sort((a, b) => recommendedSemesterFor(b, student.major) - recommendedSemesterFor(a, student.major) || a.code.localeCompare(b.code))[0]
          : null;

      const termsBack = termsBackBySemester(student.currentSemester);

      completed.forEach((course) => {
        const semester = recommendedSemesterFor(course, student.major);
        rows.push({
          student: student._id,
          course: course._id,
          status: 'Completed',
          grade: failed && String(failed._id) === String(course._id) ? 'F' : gradeFor(student, course),
          term: termLabel(termsBack.get(semester)),
          semester,
        });
      });

      enrolled.forEach((course) => {
        rows.push({
          student: student._id,
          course: course._id,
          status: 'In Progress',
          grade: null,
          term: termLabel(0),
          semester: student.currentSemester,
        });
      });
    });

  return rows;
};

/** Rebuilds demo course records. Returns the number of rows. */
const seedAcademicHistory = async (input) => {
  await CourseRecord.deleteMany({});
  const rows = buildHistoryRows(input);
  await CourseRecord.insertMany(rows);
  return rows.length;
};

/**
 * Adds demo history only for seeded Normal Students with no existing records.
 * Existing records are preserved rather than guessed over or replaced.
 */
const seedMissingNormalStudentHistory = async ({ students, courses }) => {
  const normalStudents = students.filter((student) => student.studentType === 'Normal Student');
  if (!normalStudents.length) return { students: 0, records: 0, skipped: 0 };

  const existingIds = await CourseRecord.distinct('student', {
    student: { $in: normalStudents.map((student) => student._id) },
  });
  const existing = new Set(existingIds.map(String));
  const missing = normalStudents.filter((student) => !existing.has(String(student._id)));
  const rows = buildHistoryRows({ students: missing, courses });
  if (rows.length) await CourseRecord.insertMany(rows);

  return {
    students: missing.length,
    records: rows.length,
    skipped: normalStudents.length - missing.length,
  };
};

module.exports = {
  buildHistoryRows,
  seedAcademicHistory,
  seedMissingNormalStudentHistory,
  termLabel,
  termsBackBySemester,
};
