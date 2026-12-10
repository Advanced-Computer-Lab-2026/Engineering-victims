const User = require('../models/User');
const Student = require('../models/Student');
const Course = require('../models/Course');
const CourseRecord = require('../models/CourseRecord');
const { recommendedSemesterFor } = require('../services/courseSemester');
const { termLabel, termsBackBySemester } = require('./academicHistorySeed');

/**
 * AI Academic Path demo students, both with a failed prerequisite.
 *
 * Ziad's CSEN 301 was failed twice, so he has one repeat left.
 * Omar Fathy has just finished Winter 2026/2027 and failed DMET 502 in it, so a
 * makeup exam is still ahead and the makeup route appears. Ziad Hamdy is a semester-5 Computer Science student who failed CSEN 301
 * (Data Structures and Algorithms) in semester 3. Every course that needs it,
 * directly or through another course, has therefore not been taken, so the
 * failure holds up a long chain. That is what makes the three routes differ:
 * the retake has to come first, and the Winter/Spring seasons set how fast the
 * chain can clear.
 *
 * This is deliberately not part of the main seed: it only adds one student to
 * an existing database and can be run again safely (it rebuilds the student's
 * own records and touches nothing else).
 */
const DEMOS = [
  {
    fullName: 'Ziad Hamdy',
    email: 'ziad.hamdy@student.guc.edu.eg',
    password: 'ZiadHamdy2006',
    studentId: '64-70001',
    studentType: 'Advising Student',
    major: 'Computer Science',
    currentSemester: 5,
    academicStanding: 'Good Standing',
    // CSEN 401 (semester 4) is still untaken: his failed CSEN 301 blocks it.
    advisingReason: 'Unattended courses',
    workflowStatus: 'Not Started',
    advisorEmail: 'karim.fahmy@guc.edu.eg',
    studyGroup: '5th Semester',
    // CSEN 301 was failed in semester 3, long ago: no makeup exam is left for it.
    failedCode: 'CSEN 301',
    // Failed again when repeated in semester 4: only one of the two allowed repeats is left.
    failedAgainInSemester: 4,
    currentTermGraded: false,
  },
  {
    fullName: 'Omar Fathy',
    email: 'omar.fathy@student.guc.edu.eg',
    password: 'OmarFathy2006',
    studentId: '64-70002',
    studentType: 'Advising Student',
    major: 'Computer Science',
    currentSemester: 7,
    academicStanding: 'Good Standing',
    // No earlier course is left untaken and only one is failed, so only a transfer fits his record.
    advisingReason: 'Transfer from another major or university',
    workflowStatus: 'Not Started',
    advisorEmail: 'mona.adel@guc.edu.eg',
    studyGroup: '7th Semester',
    // Winter 2026/2027 grades are out and DMET 502 was failed in it, so its
    // makeup exam (revision week of Spring 2026/2027) is still ahead. DMET 901
    // waits on it, and he is near the end, so the makeup is worth a year.
    failedCode: 'DMET 502',
    currentTermGraded: true,
  },
];
const DEMO = DEMOS[0];


/** Grades for the courses a demo student passed, cycled in order so the GPA looks real. */
const GRADES = ['B+', 'A-', 'B', 'B+', 'A', 'B', 'B+', 'B-', 'A-'];

const dependentsOf = (rootId, courses) => {
  const blocked = new Set([String(rootId)]);
  let grew = true;
  while (grew) {
    grew = false;
    courses.forEach((course) => {
      const id = String(course._id);
      if (blocked.has(id)) return;
      if ((course.prerequisites ?? []).some((prerequisite) => blocked.has(String(prerequisite)))) {
        blocked.add(id);
        grew = true;
      }
    });
  }
  blocked.delete(String(rootId));
  return blocked;
};

const seedStudent = async (demo, courses, advisorId) => {
  const { advisorEmail, password, currentTermGraded, failedCode, failedAgainInSemester, ...studentFields } = demo;
  const failed = courses.find((course) => course.code === failedCode);
  if (!failed) throw new Error(`${failedCode} is not in the course catalogue; seed the catalogue first.`);

  if (!(await User.exists({ email: demo.email }))) {
    await User.create({ fullName: demo.fullName, email: demo.email, password, role: 'Student', isActive: true });
  }

  let student = await Student.findOne({ studentId: demo.studentId });
  let created = false;
  if (!student) {
    student = await Student.create({ ...studentFields, isActive: true, assignedAdvisor: advisorId ?? null });
    created = true;
  } else {
    // Re-running refreshes the demo profile too, not only its course records.
    student.set({ ...studentFields, assignedAdvisor: advisorId ?? null });
    await student.save();
  }

  const blocked = dependentsOf(failed._id, courses);
  const own = courses.filter(
    (course) =>
      course.courseType !== 'Elective' &&
      course.majors.includes(demo.major) &&
      recommendedSemesterFor(course, demo.major) <= demo.currentSemester &&
      !blocked.has(String(course._id))
  );
  const semesterOf = (course) => recommendedSemesterFor(course, demo.major);
  const termsBack = termsBackBySemester(demo.currentSemester);
  const gradeOf = (course, index) =>
    String(course._id) === String(failed._id) ? 'F' : GRADES[index % GRADES.length];

  const rows = [];
  own
    .filter((course) => semesterOf(course) < demo.currentSemester || currentTermGraded)
    .sort((a, b) => a.code.localeCompare(b.code))
    .forEach((course, index) => {
      // The failed course is always recorded in the term that just ended, so
      // its makeup exam is the upcoming one, whatever semester the catalogue
      // lists it in.
      const justFailed = currentTermGraded && String(course._id) === String(failed._id);
      const current = semesterOf(course) === demo.currentSemester || justFailed;
      rows.push({
        student: student._id,
        course: course._id,
        status: 'Completed',
        grade: gradeOf(course, index),
        term: current ? termLabel(0) : termLabel(termsBack.get(semesterOf(course))),
        semester: justFailed ? demo.currentSemester : semesterOf(course),
      });
    });
  if (!currentTermGraded) {
    own
      .filter((course) => semesterOf(course) === demo.currentSemester)
      .forEach((course) => {
        rows.push({
          student: student._id,
          course: course._id,
          status: 'In Progress',
          grade: null,
          term: termLabel(0),
          semester: demo.currentSemester,
        });
      });
  }

  // A repeat that was failed too: the same course, failed again in a later term.
  if (failedAgainInSemester && termsBack.has(failedAgainInSemester)) {
    rows.push({
      student: student._id,
      course: failed._id,
      status: 'Completed',
      grade: 'F',
      term: termLabel(termsBack.get(failedAgainInSemester)),
      semester: failedAgainInSemester,
    });
  }

  await CourseRecord.deleteMany({ student: student._id });
  await CourseRecord.insertMany(rows);
  return { created, fullName: demo.fullName, studentId: demo.studentId, email: demo.email, password, records: rows.length, failedCode, blockedCourses: blocked.size };
};

/** Adds (or refreshes) every demo student. */
const seedAcademicPathDemo = async () => {
  const courses = await Course.find({ isActive: true }).lean();
  const students = [];
  for (const demo of DEMOS) {
    const advisor = await User.findOne({ email: demo.advisorEmail }).select('_id').lean();
    students.push(await seedStudent(demo, courses, advisor?._id));
  }
  return { students };
};

module.exports = { DEMO, DEMOS, seedAcademicPathDemo };
