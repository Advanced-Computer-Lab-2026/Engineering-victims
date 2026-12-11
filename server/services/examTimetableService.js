const ExamPeriod = require('../models/ExamPeriod');
const ExamEvent = require('../models/ExamEvent');
const ExamConflict = require('../models/ExamConflict');
const ExamScheduleVersion = require('../models/ExamScheduleVersion');
const ExamConflictShare = require('../models/ExamConflictShare');
const Student = require('../models/Student');
const { loadTermEnrollments, examMatchesStudentEnrollment, idOf } = require('./examEnrollmentService');
const { toMinutes } = require('./examTimeUtils');

/**
 * Picks the active/most relevant ExamPeriod when no periodId is supplied.
 * A published timetable is the official one, so it wins over a newer draft.
 */
async function resolveExamPeriod(periodId = null) {
  if (periodId) {
    return ExamPeriod.findById(periodId).populate('termId', 'academicYear season').lean();
  }
  const periods = await ExamPeriod.find({ status: { $ne: 'Archived' } })
    .populate('termId', 'academicYear season')
    .sort({ startDate: -1 })
    .lean();
  if (!periods.length) return null;
  return (
    periods.find((p) => p.status === 'Published') ||
    periods.find((p) => p.status === 'Draft') ||
    periods[0]
  );
}

const formatPeriod = (p) => ({
  id: idOf(p),
  name: p.name,
  examType: p.examType,
  startDate: p.startDate,
  endDate: p.endDate,
  status: p.status,
  publishedVersion: p.publishedVersion,
  allowStudentIssueReporting: p.policy?.allowStudentIssueReporting !== false,
  allowPeerConflictSharing: p.policy?.allowPeerConflictSharing !== false,
  termLabel: p.termId ? `${p.termId.academicYear} ${p.termId.season}` : '',
});

const formatStudent = (student) => ({
  id: idOf(student),
  fullName: student.fullName,
  studentId: student.studentId,
  studentType: student.studentType,
  major: student.major,
  currentSemester: student.currentSemester,
  studyGroup: student.studyGroup ?? null,
});

/**
 * Builds the read-only personal exam timetable and conflict status for a student.
 *
 * Once a period has been published, the latest published snapshot is the
 * student-facing truth: a coordinator may already be editing the next version,
 * but students keep seeing the version that was actually published until the
 * change is approved and republished.
 */
async function buildStudentExamTimetable({ student, periodId = null }) {
  const periods = await ExamPeriod.find({ status: { $ne: 'Archived' } })
    .populate('termId', 'academicYear season')
    .sort({ startDate: -1 })
    .lean();

  const requestedPeriod = periodId
    ? periods.find((p) => idOf(p) === String(periodId)) || (await resolveExamPeriod(periodId))
    : null;

  const period =
    requestedPeriod ||
    periods.find((p) => p.status === 'Published') ||
    periods.find((p) => p.status === 'Draft') ||
    periods[0] ||
    null;

  if (!period) {
    return {
      periods: [],
      period: null,
      student: formatStudent(student),
      exams: [],
      conflicts: [],
      summary: {
        totalExams: 0,
        openConflicts: 0,
        underReviewConflicts: 0,
        resolvedConflicts: 0,
        overriddenConflicts: 0,
      },
      latestPublishedVersion: null,
    };
  }

  const [liveExams, enrollmentsByStudent, conflicts, latestVersion] = await Promise.all([
    ExamEvent.find({ periodId: period._id })
      .populate('courseId', 'code name creditHours')
      .populate('roomId', 'roomCode building capacity')
      .lean(),
    loadTermEnrollments(period.termId?._id ?? period.termId),
    ExamConflict.find({ periodId: period._id, studentId: student._id })
      .populate({
        path: 'examId1',
        select: 'courseId examDate startTime endTime roomCode examType',
        populate: { path: 'courseId', select: 'code name' },
      })
      .populate({
        path: 'examId2',
        select: 'courseId examDate startTime endTime roomCode examType',
        populate: { path: 'courseId', select: 'code name' },
      })
      .sort({ detectedAt: -1 })
      .lean(),
    ExamScheduleVersion.findOne({ periodId: period._id }).sort({ versionNumber: -1 }).lean(),
  ]);

  const studentEnrollment = enrollmentsByStudent.get(idOf(student));
  const liveById = new Map(liveExams.map((exam) => [idOf(exam), exam]));
  const snapshotEvents = latestVersion?.snapshotEvents ?? [];
  const publishedById = new Map(snapshotEvents.map((event) => [idOf(event.examId), event]));
  const hasPublishedSnapshot = period.publishedVersion > 0 && snapshotEvents.length > 0;

  const studentExams = [];
  if (hasPublishedSnapshot) {
    for (const snapshot of snapshotEvents) {
      const live = liveById.get(idOf(snapshot.examId));
      // Prefer the snapshot's own cohort: a draft edit to the live exam must
      // not silently add or remove a student from the published timetable.
      const descriptor = {
        courseId: snapshot.courseId ?? live?.courseId?._id ?? live?.courseId ?? null,
        cohortFilter: snapshot.cohortFilter ?? live?.cohortFilter ?? {},
        status: 'Published',
      };
      if (!studentEnrollment || !examMatchesStudentEnrollment(descriptor, studentEnrollment)) continue;

      const startMinutes = toMinutes(snapshot.startTime);
      const endMinutes = toMinutes(snapshot.endTime);
      studentExams.push({
        id: idOf(snapshot.examId),
        courseId: idOf(snapshot.courseId ?? live?.courseId),
        courseCode: snapshot.courseCode || live?.courseId?.code || '',
        courseName: snapshot.courseName || live?.courseId?.name || '',
        examType: snapshot.examType || live?.examType || 'Final',
        sectionLabel: snapshot.sectionLabel || live?.sectionLabel || 'All enrolled',
        examDate: snapshot.examDate,
        startTime: snapshot.startTime,
        endTime: snapshot.endTime,
        durationMinutes: endMinutes - startMinutes,
        roomCode: snapshot.roomCode || live?.roomId?.roomCode || 'TBA',
        building: snapshot.roomBuilding || live?.roomId?.building || '',
        status: 'Published',
        version: live?.version ?? period.publishedVersion,
      });
    }
  } else {
    for (const exam of liveExams) {
      if (exam.status === 'Cancelled') continue;
      if (!studentEnrollment || !examMatchesStudentEnrollment(exam, studentEnrollment)) continue;
      studentExams.push({
        id: idOf(exam),
        courseId: idOf(exam.courseId),
        courseCode: exam.courseId?.code || '',
        courseName: exam.courseId?.name || '',
        examType: exam.examType,
        sectionLabel: exam.sectionLabel,
        examDate: exam.examDate,
        startTime: exam.startTime,
        endTime: exam.endTime,
        durationMinutes: exam.durationMinutes,
        roomCode: exam.roomId?.roomCode || exam.roomCode || 'TBA',
        building: exam.roomId?.building || '',
        status: exam.status,
        version: exam.version,
      });
    }
  }

  studentExams.sort(
    (a, b) => a.examDate.localeCompare(b.examDate) || toMinutes(a.startTime) - toMinutes(b.startTime)
  );

  const conflictStatusByExam = new Map();
  for (const conflict of conflicts) {
    for (const eid of conflict.examIds || [conflict.examId1, conflict.examId2].filter(Boolean)) {
      const key = idOf(eid);
      const list = conflictStatusByExam.get(key) ?? [];
      list.push(conflict.status);
      conflictStatusByExam.set(key, list);
    }
  }

  const formattedExams = studentExams.map((exam) => {
    const statuses = conflictStatusByExam.get(exam.id) ?? [];
    let conflictState = 'Clear';
    if (statuses.includes('Open')) conflictState = 'Conflict';
    else if (statuses.includes('Under Review')) conflictState = 'Under Review';
    else if (statuses.includes('Overridden')) conflictState = 'Approved Exception';

    return { ...exam, conflictState };
  });

  const publishedExamDetails = (exam) => {
    if (!exam) return null;
    const snapshot = publishedById.get(idOf(exam));
    if (snapshot) {
      return {
        id: idOf(exam),
        courseCode: snapshot.courseCode,
        courseName: snapshot.courseName,
        examDate: snapshot.examDate,
        startTime: snapshot.startTime,
        endTime: snapshot.endTime,
        roomCode: snapshot.roomCode || 'TBA',
      };
    }
    return {
      id: idOf(exam),
      courseCode: exam.courseId?.code || '',
      courseName: exam.courseId?.name || '',
      examDate: exam.examDate,
      startTime: exam.startTime,
      endTime: exam.endTime,
      roomCode: exam.roomCode || 'TBA',
    };
  };

  const formattedConflicts = conflicts.map((c) => ({
    id: idOf(c),
    conflictType: c.conflictType,
    severity: c.severity,
    isMandatory: c.isMandatory,
    status: c.status,
    description: c.description,
    overlapMinutes: c.overlapMinutes,
    gapMinutes: c.gapMinutes,
    detectedAt: c.detectedAt,
    exams: [c.examId1, c.examId2].filter(Boolean).map(publishedExamDetails).filter(Boolean),
  }));

  return {
    periods: periods.map(formatPeriod),
    period: formatPeriod(period),
    student: formatStudent(student),
    exams: formattedExams,
    conflicts: formattedConflicts,
    summary: {
      totalExams: formattedExams.length,
      openConflicts: formattedConflicts.filter((c) => c.status === 'Open').length,
      underReviewConflicts: formattedConflicts.filter((c) => c.status === 'Under Review').length,
      resolvedConflicts: formattedConflicts.filter((c) => c.status === 'Resolved').length,
      overriddenConflicts: formattedConflicts.filter((c) => c.status === 'Overridden').length,
    },
    latestPublishedVersion: latestVersion
      ? { versionNumber: latestVersion.versionNumber, publishedAt: latestVersion.publishedAt }
      : null,
  };
}

/**
 * Privacy-scoped conflict-only view for an opted-in peer (Advising Student viewer).
 * Never exposes grades, GPA, academic history, or non-conflicting course details.
 */
async function buildPeerSharedConflictStatus({ ownerStudentId, viewerStudent, periodId = null }) {
  const now = new Date();
  const activeShare = await ExamConflictShare.findOne({
    studentId: ownerStudentId,
    sharedWithStudentId: viewerStudent._id,
    revokedAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  }).lean();

  if (!activeShare) {
    const err = new Error('This student has not shared their exam conflict status with you.');
    err.status = 403;
    throw err;
  }

  const owner = await Student.findById(ownerStudentId).select('fullName studentId studentType').lean();
  if (!owner) {
    const err = new Error('Student record not found.');
    err.status = 404;
    throw err;
  }

  const full = await buildStudentExamTimetable({ student: owner, periodId });
  return {
    student: {
      id: idOf(owner),
      fullName: owner.fullName,
      studentId: owner.studentId,
    },
    period: full.period,
    share: {
      id: idOf(activeShare),
      note: activeShare.note || '',
      expiresAt: activeShare.expiresAt,
      createdAt: activeShare.createdAt,
    },
    summary: {
      openConflicts: full.summary.openConflicts,
      underReviewConflicts: full.summary.underReviewConflicts,
      resolvedConflicts: full.summary.resolvedConflicts,
      overriddenConflicts: full.summary.overriddenConflicts,
    },
    conflicts: full.conflicts,
  };
}

module.exports = {
  resolveExamPeriod,
  buildStudentExamTimetable,
  buildPeerSharedConflictStatus,
};
