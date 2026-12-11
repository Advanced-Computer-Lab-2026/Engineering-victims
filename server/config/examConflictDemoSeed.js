const ExamPeriod = require('../models/ExamPeriod');
const ExamEvent = require('../models/ExamEvent');
const ExamRoom = require('../models/ExamRoom');
const ExamConflict = require('../models/ExamConflict');
const ExamChangeRequest = require('../models/ExamChangeRequest');
const ExamScheduleVersion = require('../models/ExamScheduleVersion');
const ExamIssueReport = require('../models/ExamIssueReport');
const ExamConflictShare = require('../models/ExamConflictShare');
const ExamResolutionOption = require('../models/ExamResolutionOption');
const ExamInvigilatorAssignment = require('../models/ExamInvigilatorAssignment');
const { runConflictScan } = require('../services/examConflictService');
const { generateResolutionOptions, revalidateProposedSlot } = require('../services/examResolutionService');
const { loadTermEnrollments, getStudentsForExam, idOf } = require('../services/examEnrollmentService');
const { recordExamAudit } = require('../services/examAuditService');

const DEMO_KEY = 'exam-conflict:2026-2027-winter-final';
const PERIOD_NAME = 'Winter 2026/2027 Final Exams';
const PUBLISHED_AT = new Date('2026-12-10T10:00:00.000Z');

const ROOM_FIXTURES = [
  { roomCode: 'EXAM-H1', building: 'Main Hall', capacity: 600, notes: 'Largest exam hall; accessible ground floor entrance.' },
  { roomCode: 'EXAM-H2', building: 'Engineering Building', capacity: 360, notes: 'Projector and PA system available.' },
  { roomCode: 'EXAM-H3', building: 'Science Building', capacity: 220, notes: '' },
];

// The sitting is built from real enrollments rather than fixed course codes:
// the seed picks the course pair with the largest shared cohort, then a third
// course that shares students with the first. That guarantees the two conflict
// types the demo needs are backed by actual StudentSchedule rows.
const SEED_DATES = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-27', '2026-12-28'];
const START_TIME = '09:00';
const END_TIME = '11:00';
const GAP_START_TIME = '11:30';
const GAP_END_TIME = '13:30';

const overlapSize = (left, right) => {
  let count = 0;
  for (const value of left) if (right.has(value)) count += 1;
  return count;
};

const courseKey = (course) => String(course?._id ?? course?.id ?? course);

/**
 * Builds a realistic exam-conflict demo on top of the seeded timetable.
 *
 * The period is published once with a conflict-free sitting, then two exams are
 * moved into each other's day. The second scan is what creates the open
 * conflicts, so the Coordinator opens the workspace with real work to resolve
 * instead of hand-written rows.
 */
async function seedExamConflictDemo({ terms, users, students, now = new Date() }) {
  const term = terms.find((entry) => entry.academicYear === '2026/2027' && entry.season === 'Winter');
  const coordinator = users.find((user) => user.role === 'Coordinator' && user.email === 'coordinator@guc.edu.eg')
    ?? users.find((user) => user.role === 'Coordinator');
  if (!term) throw new Error('Exam demo seed requires the 2026/2027 Winter term.');
  if (!coordinator) throw new Error('Exam demo seed requires a Coordinator account.');

  // Rebuild the demo period from scratch. A reseed regenerates every term,
  // course and student id, so leaving the old period behind would orphan all of
  // its events, conflicts and versions.
  const existing = await ExamPeriod.findOne({ demoKey: DEMO_KEY }).select('_id').lean();
  if (existing) {
    await Promise.all([
      ExamConflict.deleteMany({ periodId: existing._id }),
      ExamResolutionOption.deleteMany({ periodId: existing._id }),
      ExamChangeRequest.deleteMany({ periodId: existing._id }),
      ExamScheduleVersion.deleteMany({ periodId: existing._id }),
      ExamIssueReport.deleteMany({ periodId: existing._id }),
      ExamInvigilatorAssignment.deleteMany({ periodId: existing._id }),
      ExamEvent.deleteMany({ periodId: existing._id }),
    ]);
    await ExamPeriod.deleteOne({ _id: existing._id });
  }
  await Promise.all([
    ExamConflictShare.deleteMany({ demoKey: /^exam-conflict-demo:/ }),
    ExamIssueReport.deleteMany({ demoKey: /^exam-conflict-demo:/ }),
  ]);

  const rooms = await Promise.all(
    ROOM_FIXTURES.map((fixture) =>
      ExamRoom.findOneAndUpdate(
        { roomCode: fixture.roomCode },
        { $set: { ...fixture } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      )
    )
  );

  const enrollmentsByStudent = await loadTermEnrollments(term._id);
  const courseStats = new Map();
  for (const enrollment of enrollmentsByStudent.values()) {
    for (const [courseId, entry] of enrollment.courses) {
      const record = courseStats.get(courseId) ?? { course: entry.course, students: new Set() };
      record.students.add(idOf(enrollment.student));
      courseStats.set(courseId, record);
    }
  }

  const candidates = [...courseStats.values()]
    .filter((entry) => entry.students.size > 0 && entry.course?.isActive !== false)
    .sort((a, b) => b.students.size - a.students.size || a.course.code.localeCompare(b.course.code));
  if (candidates.length < 3) {
    throw new Error('Exam demo seed needs at least three courses with active enrollments.');
  }

  let primary = null;
  let partner = null;
  let bestOverlap = -1;
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const shared = overlapSize(candidates[i].students, candidates[j].students);
      if (shared > bestOverlap) {
        bestOverlap = shared;
        primary = candidates[i];
        partner = candidates[j];
      }
    }
  }
  if (!primary || !partner || bestOverlap < 1) {
    throw new Error('Exam demo seed found no two courses sharing an active student.');
  }

  const gapCourse = candidates
    .filter((entry) => entry !== primary && entry !== partner)
    .map((entry) => ({ entry, shared: overlapSize(primary.students, entry.students) }))
    .sort((a, b) => b.shared - a.shared || a.entry.course.code.localeCompare(b.entry.course.code))[0]?.entry;
  if (!gapCourse) throw new Error('Exam demo seed needs a third course sharing students with the first course.');

  const extraCourses = candidates
    .filter((entry) => ![primary, partner, gapCourse].includes(entry))
    .slice(0, 2);
  const chosen = [primary, partner, gapCourse, ...extraCourses];
  const uniqueChosen = [...new Map(chosen.map((entry) => [courseKey(entry.course), entry])).values()].slice(0, 5);

  const period = await ExamPeriod.create({
    demoKey: DEMO_KEY,
    name: PERIOD_NAME,
    termId: term._id,
    examType: 'Final',
    startDate: '2026-12-21',
    endDate: '2027-01-08',
    status: 'Draft',
    policy: {
      minRestGapMinutes: 60,
      maxExamsPerDay: 2,
      allowStudentIssueReporting: true,
      allowPeerConflictSharing: true,
    },
    createdBy: coordinator._id,
  });

  await recordExamAudit({
    periodId: period._id,
    actor: coordinator,
    action: 'PERIOD_CREATED',
    details: { name: period.name, examType: period.examType, startDate: period.startDate, endDate: period.endDate },
  });

  const eventDocs = await ExamEvent.create(
    uniqueChosen.map((entry, index) => {
      const room = rooms[index % rooms.length];
      return {
        demoKey: `exam-conflict-demo:${period._id}:${entry.course.code}`,
        periodId: period._id,
        termId: term._id,
        courseId: entry.course._id,
        sectionLabel: 'All enrolled',
        examDate: SEED_DATES[index],
        startTime: START_TIME,
        endTime: END_TIME,
        durationMinutes: 120,
        roomId: room._id,
        roomCode: room.roomCode,
        examType: 'Final',
        status: 'Scheduled',
        createdBy: coordinator._id,
      };
    })
  );

  const [primaryEvent, partnerEvent, gapEvent] = eventDocs;

  // The first scan is clean: every sitting is on its own date. Publishing this
  // version gives students a real snapshot to read.
  await runConflictScan({ periodId: period._id, actor: coordinator, notifyAffected: false });

  const activeEvents = await ExamEvent.find({ periodId: period._id })
    .populate('courseId', 'code name')
    .populate('roomId', 'roomCode building')
    .sort({ examDate: 1, startTime: 1 })
    .lean();

  const snapshotEvents = activeEvents.map((event) => ({
    examId: event._id,
    courseId: event.courseId?._id ?? event.courseId ?? null,
    courseCode: event.courseId?.code || 'COURSE',
    courseName: event.courseId?.name || '',
    examType: event.examType,
    sectionLabel: event.sectionLabel || 'All enrolled',
    cohortFilter: {
      studyGroup: event.cohortFilter?.studyGroup ?? null,
      groupNumber: event.cohortFilter?.groupNumber ?? null,
      semester: event.cohortFilter?.semester ?? null,
    },
    examDate: event.examDate,
    startTime: event.startTime,
    endTime: event.endTime,
    roomCode: event.roomId?.roomCode || event.roomCode || 'TBA',
    roomBuilding: event.roomId?.building || '',
    enrolledCount: getStudentsForExam(event, enrollmentsByStudent).length,
  }));

  await ExamScheduleVersion.create({
    periodId: period._id,
    versionNumber: 1,
    publishedAt: PUBLISHED_AT,
    publishedBy: coordinator._id,
    changeSummary: 'Initial published sitting. All exams were checked against every active student timetable.',
    openOverridesCount: 0,
    snapshotEvents,
  });

  period.status = 'Published';
  period.publishedVersion = 1;
  period.publishedAt = PUBLISHED_AT;
  period.publishedBy = coordinator._id;
  await period.save();
  await ExamEvent.updateMany(
    { periodId: period._id, status: { $ne: 'Cancelled' } },
    { $set: { status: 'Published' } }
  );
  await recordExamAudit({
    periodId: period._id,
    actor: coordinator,
    action: 'SCHEDULE_PUBLISHED',
    details: {
      versionNumber: 1,
      eventsCount: snapshotEvents.length,
      changeSummary: 'Initial published sitting.',
    },
  });

  // The draft edits behind the demo's conflicts: the partner exam now starts
  // with the primary exam, and the gap course starts 30 minutes after it ends.
  await Promise.all([
    ExamEvent.updateOne(
      { _id: partnerEvent._id },
      { $set: { examDate: SEED_DATES[0], startTime: START_TIME, endTime: END_TIME, status: 'Scheduled' }, $inc: { version: 1 } }
    ),
    ExamEvent.updateOne(
      { _id: gapEvent._id },
      { $set: { examDate: SEED_DATES[0], startTime: GAP_START_TIME, endTime: GAP_END_TIME, status: 'Scheduled' }, $inc: { version: 1 } }
    ),
  ]);

  await runConflictScan({ periodId: period._id, actor: coordinator, notifyAffected: false });

  // One accepted exception demonstrates the override path without clearing the
  // whole board: the rest of the conflicts stay open for the Coordinator.
  const overridable = await ExamConflict.findOne({
    periodId: period._id,
    conflictType: 'DIRECT_OVERLAP',
    status: 'Open',
  }).sort({ _id: 1 });
  if (overridable) {
    overridable.status = 'Overridden';
    overridable.overrideReason = 'Both programmes agreed to share the hall with staggered invigilation.';
    overridable.overriddenBy = coordinator._id;
    overridable.overriddenAt = new Date(now.getTime() - 45 * 60 * 1000);
    overridable.resolutionSummary = `Overridden by ${coordinator.fullName}: ${overridable.overrideReason}`;
    await overridable.save();
    await recordExamAudit({
      periodId: period._id,
      conflictId: overridable._id,
      actor: coordinator,
      action: 'CONFLICT_OVERRIDDEN',
      details: { reason: overridable.overrideReason, conflictType: overridable.conflictType },
    });
  }

  const openDirect = await ExamConflict.findOne({
    periodId: period._id,
    conflictType: 'DIRECT_OVERLAP',
    status: 'Open',
  }).sort({ _id: 1 });
  let suggestions = 0;
  if (openDirect) {
    const options = await generateResolutionOptions({
      conflictId: openDirect._id,
      actor: coordinator,
      maxOptions: 6,
    });
    suggestions = options.length;
  }

  // A pending request for the rest-gap course, revalidated through the same
  // service approval uses.
  const gapExam = await ExamEvent.findById(gapEvent._id)
    .populate('courseId', 'code name')
    .populate('roomId', 'roomCode building capacity status')
    .lean();
  const gapRoom = gapExam.roomId;
  const proposedDate = SEED_DATES[2];
  const proposedStart = START_TIME;
  const proposedEnd = END_TIME;
  const allPeriodExams = await ExamEvent.find({ periodId: period._id })
    .populate('courseId', 'code name')
    .populate('roomId', 'roomCode building capacity status')
    .lean();
  const validation = revalidateProposedSlot({
    period,
    targetExam: gapExam,
    proposedDate,
    proposedStartTime: proposedStart,
    proposedEndTime: proposedEnd,
    proposedRoom: gapRoom,
    proposedRoomCode: gapRoom?.roomCode || gapExam.roomCode,
    allPeriodExams,
    enrollmentsByStudent,
  });

  const relatedConflict = await ExamConflict.findOne({
    periodId: period._id,
    examIds: gapExam._id,
    status: 'Open',
  }).sort({ _id: 1 }).lean();

  const changeRequest = await ExamChangeRequest.create({
    demoKey: `exam-conflict-demo:${period._id}:change-request`,
    periodId: period._id,
    examId: gapExam._id,
    conflictId: relatedConflict?._id ?? null,
    oldValues: {
      examDate: gapExam.examDate,
      startTime: gapExam.startTime,
      endTime: gapExam.endTime,
      roomId: gapRoom?._id ?? gapExam.roomId ?? null,
      roomCode: gapExam.roomCode || gapRoom?.roomCode || '',
    },
    proposedValues: {
      examDate: proposedDate,
      startTime: proposedStart,
      endTime: proposedEnd,
      roomId: gapRoom?._id ?? null,
      roomCode: gapRoom?.roomCode || gapExam.roomCode || '',
    },
    reason: `Move ${gapExam.courseId?.code || 'the exam'} back to ${proposedDate} so students get the required 60-minute rest gap.`,
    requestedBy: coordinator._id,
    status: 'Pending',
    revalidationResult: {
      valid: validation.valid,
      blockers: validation.blockers,
      warnings: validation.warnings,
      affectedStudentsCount: validation.affectedStudentsCount,
      checkedAt: new Date(),
    },
  });

  await ExamConflict.updateMany(
    {
      periodId: period._id,
      status: 'Open',
      examIds: gapExam._id,
    },
    { $set: { status: 'Under Review' } }
  );

  // The override and the pending request change statuses after the last scan,
  // so refresh the period summary the workspace cards read. Only the affected
  // counters are written: the scan's student and enrollment totals are kept.
  const [finalOpen, finalReview, finalResolved, finalOverridden, finalTotal] = await Promise.all([
    ExamConflict.countDocuments({ periodId: period._id, status: 'Open' }),
    ExamConflict.countDocuments({ periodId: period._id, status: 'Under Review' }),
    ExamConflict.countDocuments({ periodId: period._id, status: 'Resolved' }),
    ExamConflict.countDocuments({ periodId: period._id, status: 'Overridden' }),
    ExamConflict.countDocuments({ periodId: period._id }),
  ]);
  await ExamPeriod.updateOne(
    { _id: period._id },
    {
      $set: {
        'lastScanSummary.totalConflicts': finalTotal,
        'lastScanSummary.openConflicts': finalOpen + finalReview,
        'lastScanSummary.resolvedConflicts': finalResolved,
        'lastScanSummary.overriddenConflicts': finalOverridden,
      },
    }
  );
  await recordExamAudit({
    periodId: period._id,
    examId: gapExam._id,
    conflictId: changeRequest.conflictId,
    actor: coordinator,
    action: 'CHANGE_REQUEST_CREATED',
    details: {
      courseCode: gapExam.courseId?.code,
      valid: validation.valid,
      proposedDate,
      proposedStart,
      proposedEnd,
    },
  });

  const issueStudentEntry = [...enrollmentsByStudent.values()].find((entry) => {
    const id = idOf(entry.student);
    return (
      entry.student.isActive !== false &&
      uniqueChosen.some((chosenEntry) => entry.courses.has(courseKey(chosenEntry.course)))
    );
  });
  let issues = 0;
  if (issueStudentEntry) {
    const student = issueStudentEntry.student;
    const studentUser = users.find((user) => String(user.email).toLowerCase() === String(student.email).toLowerCase());
    if (studentUser) {
      const issueExam = eventDocs.find((event) =>
        issueStudentEntry.courses.has(courseKey(event.courseId))
      ) ?? eventDocs[0];
      await ExamIssueReport.create({
        demoKey: `exam-conflict-demo:${period._id}:issue-open`,
        periodId: period._id,
        examId: issueExam._id,
        studentId: student._id,
        reportedBy: studentUser._id,
        issueType: 'Wrong Time or Room',
        description:
          'My timetable shows this exam in a hall I cannot reach between two back-to-back sittings. Please check the room allocation.',
        status: 'Open',
      });
      await ExamIssueReport.create({
        demoKey: `exam-conflict-demo:${period._id}:issue-resolved`,
        periodId: period._id,
        examId: issueExam._id,
        studentId: student._id,
        reportedBy: studentUser._id,
        issueType: 'Unreported Conflict',
        description: 'I have two exams listed at the same time on the published timetable.',
        status: 'Resolved',
        coordinatorNote:
          'The overlap came from an unpublished draft edit. The published version is unchanged while the change request is reviewed.',
        handledBy: coordinator._id,
        handledAt: new Date(now.getTime() - 3 * 60 * 60 * 1000),
      });
      await recordExamAudit({
        periodId: period._id,
        actor: studentUser,
        action: 'ISSUE_REPORTED',
        details: { issueType: 'Wrong Time or Room', student: student.fullName },
      });
      issues = 2;
    }
  }

  const advisingStudents = (students ?? []).filter(
    (student) => student.studentType === 'Advising Student' && student.isActive !== false
  );
  const conflictStudentIds = new Set(
    (await ExamConflict.find({ periodId: period._id }).select('studentId').lean()).map((row) => idOf(row.studentId))
  );
  const owner =
    advisingStudents.find((student) => conflictStudentIds.has(idOf(student))) ??
    advisingStudents[0] ??
    null;
  const peer = advisingStudents.find((student) => owner && idOf(student) !== idOf(owner)) ?? null;
  const ownerUser = owner && users.find((user) => String(user.email).toLowerCase() === String(owner.email).toLowerCase());
  const peerUser = peer && users.find((user) => String(user.email).toLowerCase() === String(peer.email).toLowerCase());
  let shares = 0;
  if (owner && peer && ownerUser && peerUser) {
    await ExamConflictShare.create({
      demoKey: `exam-conflict-demo:${period._id}:share`,
      studentId: owner._id,
      sharedWithStudentId: peer._id,
      sharedWithUserId: peerUser._id,
      note: 'Comparing our conflict status before the advising review.',
      expiresAt: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
    });
    shares = 1;
  }

  const conflicts = await ExamConflict.countDocuments({ periodId: period._id });

  return {
    periodId: String(period._id),
    events: eventDocs.length,
    conflicts,
    suggestions,
    changeRequests: 1,
    issues,
    shares,
    openConflicts: finalOpen + finalReview,
  };
}

module.exports = { seedExamConflictDemo, DEMO_KEY };
