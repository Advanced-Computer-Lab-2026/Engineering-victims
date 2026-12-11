const ExamPeriod = require('../models/ExamPeriod');
const ExamEvent = require('../models/ExamEvent');
const ExamRoom = require('../models/ExamRoom');
const ExamConflict = require('../models/ExamConflict');
const ExamResolutionOption = require('../models/ExamResolutionOption');
const { recordExamAudit } = require('./examAuditService');
const {
  idOf,
  loadTermEnrollments,
  examMatchesStudentEnrollment,
  getStudentsForExam,
  loadPeriodInvigilators,
} = require('./examEnrollmentService');
const {
  isValidIsoDate,
  isValidTime,
  toMinutes,
  fromMinutes,
  listDatesInRange,
  dayOfWeekIso,
  examIntervalsOverlap,
  gapMinutesBetween,
} = require('./examTimeUtils');

const CANDIDATE_START_MINUTES = [
  8 * 60 + 30,  // 08:30
  10 * 60 + 30, // 10:30
  12 * 60 + 30, // 12:30
  14 * 60 + 30, // 14:30
  16 * 60 + 30, // 16:30
];
const MAX_END_MINUTES = 21 * 60; // 21:00

/**
 * Validates a proposed slot/room change for `targetExam` against ALL period,
 * room, invigilator, fixed-constraint, and full-cohort student rules (Section 8).
 */
function revalidateProposedSlot({
  period,
  targetExam,
  proposedDate,
  proposedStartTime,
  proposedEndTime,
  proposedRoom = null,
  proposedRoomCode = '',
  allPeriodExams,
  enrollmentsByStudent,
  invigilatorsByExam = new Map(),
}) {
  const blockers = [];
  const warnings = [];
  const notes = [];

  const insidePeriod =
    isValidIsoDate(proposedDate) &&
    proposedDate >= period.startDate &&
    proposedDate <= period.endDate;
  if (!insidePeriod) {
    blockers.push(`Proposed date ${proposedDate} is outside the exam period (${period.startDate} to ${period.endDate}).`);
  }

  const timesValid =
    isValidTime(proposedStartTime) &&
    isValidTime(proposedEndTime) &&
    toMinutes(proposedEndTime) > toMinutes(proposedStartTime);

  const originalDuration =
    targetExam.durationMinutes ||
    (toMinutes(targetExam.endTime) - toMinutes(targetExam.startTime));
  const proposedDuration = timesValid
    ? toMinutes(proposedEndTime) - toMinutes(proposedStartTime)
    : -1;
  const durationPreserved = timesValid && proposedDuration === originalDuration;
  if (!durationPreserved) {
    blockers.push(`Exam duration must remain ${originalDuration} minutes (received ${proposedDuration > 0 ? `${proposedDuration} min` : 'invalid times'}).`);
  }

  const locks = targetExam.fixedConstraints || {};
  let fixedConstraintsRespected = true;
  if (locks.lockedDate && proposedDate !== targetExam.examDate) {
    fixedConstraintsRespected = false;
    blockers.push(`Date is locked for this course exam (${targetExam.examDate}).`);
  }
  if (locks.lockedTime && (proposedStartTime !== targetExam.startTime || proposedEndTime !== targetExam.endTime)) {
    fixedConstraintsRespected = false;
    blockers.push(`Time window is locked for this course exam (${targetExam.startTime}-${targetExam.endTime}).`);
  }
  const normalizedTargetRoom = (targetExam.roomCode || '').trim().toLowerCase();
  const normalizedProposedRoom = (proposedRoom?.roomCode || proposedRoomCode || '').trim().toLowerCase();
  if (locks.lockedRoom && normalizedProposedRoom !== normalizedTargetRoom) {
    fixedConstraintsRespected = false;
    blockers.push(`Room is locked for this course exam (${targetExam.roomCode || 'assigned room'}).`);
  }

  const targetStudents = getStudentsForExam(targetExam, enrollmentsByStudent);
  const enrolledCount = targetStudents.length;

  let roomAvailable = true;
  let roomCapacityOk = true;
  const effectiveRoomCode = (proposedRoom?.roomCode || proposedRoomCode || '').trim();
  const effectiveRoomKey = proposedRoom ? idOf(proposedRoom) : effectiveRoomCode.toLowerCase();

  if (proposedRoom) {
    if (proposedRoom.status !== 'Available') {
      roomAvailable = false;
      blockers.push(`Room ${proposedRoom.roomCode} is currently marked ${proposedRoom.status}.`);
    }
    if (enrolledCount > proposedRoom.capacity) {
      roomCapacityOk = false;
      blockers.push(`Room ${proposedRoom.roomCode} capacity (${proposedRoom.capacity}) is below enrolled count (${enrolledCount}).`);
    }
  }

  const candidateSlot = {
    examDate: proposedDate,
    startTime: proposedStartTime,
    endTime: proposedEndTime,
  };

  const otherActiveExams = allPeriodExams.filter(
    (exam) => exam.status !== 'Cancelled' && idOf(exam) !== idOf(targetExam)
  );

  if (effectiveRoomKey && timesValid && isValidIsoDate(proposedDate)) {
    const roomClash = otherActiveExams.find((other) => {
      const otherKey = other.roomId ? idOf(other.roomId) : (other.roomCode || '').trim().toLowerCase();
      return otherKey && otherKey === effectiveRoomKey && examIntervalsOverlap(candidateSlot, other);
    });
    if (roomClash) {
      roomAvailable = false;
      const otherCode = roomClash.courseId?.code || 'another exam';
      blockers.push(`Room ${effectiveRoomCode} is already occupied by ${otherCode} (${roomClash.startTime}-${roomClash.endTime}) on ${proposedDate}.`);
    }
  }

  // Invigilator availability check.
  let invigilatorsAvailable = true;
  const targetInvigRows = invigilatorsByExam.get(idOf(targetExam)) ?? [];
  if (targetInvigRows.length > 0 && timesValid && isValidIsoDate(proposedDate)) {
    const targetStaffIds = new Set(targetInvigRows.map((row) => idOf(row.staffId)));
    for (const other of otherActiveExams) {
      if (!examIntervalsOverlap(candidateSlot, other)) continue;
      const otherInvig = invigilatorsByExam.get(idOf(other)) ?? [];
      for (const row of otherInvig) {
        if (targetStaffIds.has(idOf(row.staffId))) {
          invigilatorsAvailable = false;
          const staffName = row.staffId?.fullName || 'Assigned invigilator';
          const otherCode = other.courseId?.code || 'another exam';
          blockers.push(`${staffName} is already invigilating ${otherCode} on ${proposedDate} (${other.startTime}-${other.endTime}).`);
        }
      }
    }
  }

  // Full-cohort student check (every enrolled student in targetExam).
  const policy = period?.policy || {};
  const minRestGapMinutes = Number(policy.minRestGapMinutes ?? 0);
  const maxExamsPerDay = policy.maxExamsPerDay != null ? Number(policy.maxExamsPerDay) : null;

  let newDirectOverlaps = 0;
  let restGapViolations = 0;
  let sameDayWarnings = 0;
  const clashingStudentsSample = [];

  if (timesValid && isValidIsoDate(proposedDate)) {
    for (const student of targetStudents) {
      const studentEnrollment = enrollmentsByStudent.get(idOf(student));
      const otherExams = otherActiveExams.filter((exam) =>
        examMatchesStudentEnrollment(exam, studentEnrollment)
      );

      let studentOverlapFound = false;
      let studentGapFound = false;
      let sameDayCount = 1; // including targetExam on proposedDate

      for (const other of otherExams) {
        if (other.examDate === proposedDate) {
          sameDayCount += 1;
        }
        if (examIntervalsOverlap(candidateSlot, other)) {
          newDirectOverlaps += 1;
          studentOverlapFound = true;
          if (clashingStudentsSample.length < 5) {
            clashingStudentsSample.push(`${student.fullName} (${student.studentId}) with ${other.courseId?.code || 'exam'}`);
          }
        } else if (minRestGapMinutes > 0 && other.examDate === proposedDate) {
          const gap = gapMinutesBetween(candidateSlot, other);
          if (gap !== null && gap < minRestGapMinutes) {
            restGapViolations += 1;
            studentGapFound = true;
          }
        }
      }

      if (maxExamsPerDay != null && sameDayCount > maxExamsPerDay && !studentOverlapFound && !studentGapFound) {
        sameDayWarnings += 1;
      }
    }
  }

  const zeroNewStudentConflicts = newDirectOverlaps === 0;
  const restGapOk = restGapViolations === 0;

  if (!zeroNewStudentConflicts) {
    blockers.push(
      `Proposed slot creates ${newDirectOverlaps} student exam overlap(s): ${clashingStudentsSample.join('; ')}.`
    );
  }
  if (!restGapOk) {
    blockers.push(
      `Proposed slot violates the ${minRestGapMinutes}-minute minimum rest gap for ${restGapViolations} enrolled student(s).`
    );
  }
  if (sameDayWarnings > 0) {
    warnings.push(`${sameDayWarnings} student(s) would exceed ${maxExamsPerDay} exams on ${proposedDate}.`);
  }

  if (blockers.length === 0) {
    notes.push(`Clear for all ${enrolledCount} enrolled student(s).`);
    if (effectiveRoomCode) {
      notes.push(
        proposedRoom
          ? `Room ${effectiveRoomCode} available (capacity ${proposedRoom.capacity} for ${enrolledCount}).`
          : `Room ${effectiveRoomCode} available.`
      );
    }
    if (dayOfWeekIso(proposedDate) === 'Friday') {
      notes.push('Scheduled on Friday (weekend day).');
    }
  }

  return {
    valid: blockers.length === 0,
    blockers,
    warnings,
    affectedStudentsCount: sameDayWarnings + newDirectOverlaps + restGapViolations,
    newConflictsCreated: newDirectOverlaps + restGapViolations,
    enrolledCount,
    constraintResults: {
      insidePeriod,
      durationPreserved,
      fixedConstraintsRespected,
      roomAvailable,
      roomCapacityOk,
      invigilatorsAvailable,
      restGapOk,
      zeroNewStudentConflicts,
      notes,
    },
  };
}

/**
 * Generates and ranks feasible alternative slots for a conflict (FR-05, Section 8).
 */
async function generateResolutionOptions({ conflictId, targetExamId = null, maxOptions = 12, actor = null }) {
  const conflict = await ExamConflict.findById(conflictId);
  if (!conflict) {
    const err = new Error('Conflict record not found.');
    err.status = 404;
    throw err;
  }

  const period = await ExamPeriod.findById(conflict.periodId).lean();
  if (!period) {
    const err = new Error('Exam period not found.');
    err.status = 404;
    throw err;
  }

  const [allPeriodExams, enrollmentsByStudent, invigilatorsByExam, rooms] = await Promise.all([
    ExamEvent.find({ periodId: period._id })
      .populate('courseId', 'code name creditHours')
      .populate('roomId', 'roomCode building capacity status')
      .lean(),
    loadTermEnrollments(period.termId),
    loadPeriodInvigilators(period._id),
    ExamRoom.find({}).sort({ capacity: 1, roomCode: 1 }).lean(),
  ]);

  const examById = new Map(allPeriodExams.map((e) => [idOf(e), e]));
  const roomsById = new Map(rooms.map((r) => [idOf(r), r]));

  const candidateTargetIds = targetExamId
    ? [String(targetExamId)]
    : [conflict.examId1, conflict.examId2].filter(Boolean).map(String);

  const dates = listDatesInRange(period.startDate, period.endDate);
  const feasibleOptions = [];

  for (const examIdStr of candidateTargetIds) {
    const targetExam = examById.get(examIdStr);
    if (!targetExam || targetExam.status === 'Cancelled') continue;

    const locks = targetExam.fixedConstraints || {};
    const duration =
      targetExam.durationMinutes ||
      (toMinutes(targetExam.endTime) - toMinutes(targetExam.startTime));

    const targetDates = locks.lockedDate ? [targetExam.examDate] : dates;
    const origStartMin = toMinutes(targetExam.startTime);
    const startMinsPool = locks.lockedTime
      ? [origStartMin]
      : [...new Set([origStartMin, ...CANDIDATE_START_MINUTES])]
          .filter((start) => start + duration <= MAX_END_MINUTES)
          .sort((a, b) => a - b);

    const targetStudents = getStudentsForExam(targetExam, enrollmentsByStudent);
    const enrolledCount = targetStudents.length;

    const currentRoomObj = targetExam.roomId ? roomsById.get(idOf(targetExam.roomId)) : null;
    let roomCandidates = [];
    if (locks.lockedRoom) {
      roomCandidates = [{ room: currentRoomObj, roomCode: targetExam.roomCode || '' }];
    } else if (rooms.length > 0) {
      const fitting = rooms.filter((r) => r.status === 'Available' && r.capacity >= enrolledCount);
      if (currentRoomObj && currentRoomObj.status === 'Available' && currentRoomObj.capacity >= enrolledCount) {
        roomCandidates = [
          { room: currentRoomObj, roomCode: currentRoomObj.roomCode },
          ...fitting
            .filter((r) => idOf(r) !== idOf(currentRoomObj))
            .slice(0, 3)
            .map((r) => ({ room: r, roomCode: r.roomCode })),
        ];
      } else {
        roomCandidates = fitting.slice(0, 4).map((r) => ({ room: r, roomCode: r.roomCode }));
      }
      if (roomCandidates.length === 0 && !targetExam.roomId) {
        roomCandidates = [{ room: null, roomCode: targetExam.roomCode || '' }];
      }
    } else {
      roomCandidates = [{ room: null, roomCode: targetExam.roomCode || '' }];
    }

    for (const date of targetDates) {
      for (const startMin of startMinsPool) {
        const startTime = fromMinutes(startMin);
        const endTime = fromMinutes(startMin + duration);

        for (const { room, roomCode } of roomCandidates) {
          // Skip exact current slot unless nothing else exists.
          const sameDate = date === targetExam.examDate;
          const sameTime = startTime === targetExam.startTime && endTime === targetExam.endTime;
          const sameRoom = (roomCode || '').toLowerCase() === (targetExam.roomCode || '').toLowerCase();
          if (sameDate && sameTime && sameRoom) continue;

          const check = revalidateProposedSlot({
            period,
            targetExam,
            proposedDate: date,
            proposedStartTime: startTime,
            proposedEndTime: endTime,
            proposedRoom: room,
            proposedRoomCode: roomCode,
            allPeriodExams,
            enrollmentsByStudent,
            invigilatorsByExam,
          });

          if (!check.valid) continue;

          // Score ranking: higher is better.
          const dateIndex = dates.indexOf(date);
          let score = 1000;
          if (sameDate) score += 80; // Prefer same date if possible (minimal schedule disruption).
          if (sameRoom) score += 60; // Prefer keeping existing room.
          if (dayOfWeekIso(date) === 'Friday') score -= 120; // Avoid Friday weekend unless needed.
          score -= check.affectedStudentsCount * 50; // Fewer same-day policy warnings.
          score -= dateIndex * 4; // Earlier available date inside period.
          score -= Math.floor(startMin / 60); // Earlier time block on that day.
          if (room) {
            // Tightest adequate capacity avoids wasting big halls on small classes.
            const slack = Math.max(0, room.capacity - enrolledCount);
            score -= Math.min(40, Math.floor(slack / 5));
          }

          feasibleOptions.push({
            conflictId: conflict._id,
            periodId: period._id,
            targetExamId: targetExam._id,
            proposedDate: date,
            startTime,
            endTime,
            roomId: room?._id ?? null,
            roomCode,
            score,
            affectedStudentsCount: check.affectedStudentsCount,
            newConflictsCreated: 0,
            isFeasible: true,
            constraintResults: check.constraintResults,
            generatedAt: new Date(),
          });
        }
      }
    }
  }

  feasibleOptions.sort(
    (a, b) =>
      b.score - a.score ||
      a.proposedDate.localeCompare(b.proposedDate) ||
      toMinutes(a.startTime) - toMinutes(b.startTime)
  );

  // Deduplicate keeping best room option per (targetExamId, date, startTime).
  const picked = [];
  const seenTimeSlot = new Set();
  for (const option of feasibleOptions) {
    const slotKey = `${String(option.targetExamId)}|${option.proposedDate}|${option.startTime}`;
    if (seenTimeSlot.has(slotKey)) continue;
    seenTimeSlot.add(slotKey);
    picked.push(option);
    if (picked.length >= maxOptions) break;
  }

  await ExamResolutionOption.deleteMany({ conflictId: conflict._id });
  const saved = picked.length > 0 ? await ExamResolutionOption.insertMany(picked) : [];

  if (actor) {
    await recordExamAudit({
      periodId: period._id,
      conflictId: conflict._id,
      actor,
      action: 'SUGGESTIONS_GENERATED',
      details: {
        conflictId: String(conflict._id),
        optionsFound: saved.length,
        targetExamId: targetExamId ? String(targetExamId) : 'both',
      },
    });
  }

  return ExamResolutionOption.find({ conflictId: conflict._id })
    .populate({
      path: 'targetExamId',
      select: 'courseId examDate startTime endTime roomCode sectionLabel examType',
      populate: { path: 'courseId', select: 'code name' },
    })
    .populate('roomId', 'roomCode building capacity')
    .sort({ score: -1 })
    .lean();
}

module.exports = {
  revalidateProposedSlot,
  generateResolutionOptions,
};
