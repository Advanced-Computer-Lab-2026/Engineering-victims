const crypto = require('crypto');
const ExamPeriod = require('../models/ExamPeriod');
const ExamEvent = require('../models/ExamEvent');
const ExamRoom = require('../models/ExamRoom');
const ExamConflict = require('../models/ExamConflict');
const ExamChangeRequest = require('../models/ExamChangeRequest');
const User = require('../models/User');
const { notify, notifyMany, notifyRole } = require('./notificationService');
const { recordExamAudit } = require('./examAuditService');
const {
  idOf,
  loadTermEnrollments,
  examMatchesStudentEnrollment,
  getStudentsForExam,
  loadPeriodInvigilators,
} = require('./examEnrollmentService');
const {
  toMinutes,
  examIntervalsOverlap,
  overlapMinutes,
  gapMinutesBetween,
} = require('./examTimeUtils');

const courseCodeOf = (exam) => exam.courseId?.code || 'COURSE';
const courseNameOf = (exam) => exam.courseId?.name || '';

const compareEvents = (a, b) =>
  a.examDate.localeCompare(b.examDate) ||
  toMinutes(a.startTime) - toMinutes(b.startTime) ||
  toMinutes(a.endTime) - toMinutes(b.endTime) ||
  idOf(a).localeCompare(idOf(b));

const canonicalPairIds = (idA, idB) => (String(idA) <= String(idB) ? [idA, idB] : [idB, idA]);

const buildPairKey = ({ studentId, conflictType, examIds }) => {
  const sorted = [...examIds].map(String).sort();
  return `${String(studentId)}|${conflictType}|${sorted.join(',')}`;
};

/**
 * Pure conflict detection algorithm (Section 7).
 *
 * Sorts each student's exams by date and start time, then sweeps overlapping
 * and near-gap intervals on the same day. Also checks daily exam count limits
 * and operational room/invigilator constraints.
 */
function evaluatePeriodConflicts({
  period,
  exams,
  enrollmentsByStudent,
  invigilatorsByExam = new Map(),
  roomsById = new Map(),
}) {
  const activeExams = exams.filter((exam) => exam.status !== 'Cancelled');
  const policy = period?.policy || {};
  const minRestGapMinutes = Number(policy.minRestGapMinutes ?? 0);
  const maxExamsPerDay = policy.maxExamsPerDay != null ? Number(policy.maxExamsPerDay) : null;

  const detectedConflicts = [];
  const seenKeys = new Set();
  const enrolledCountByExam = new Map(activeExams.map((exam) => [idOf(exam), 0]));
  let totalEnrollmentsMatched = 0;
  let totalStudentsScanned = 0;

  for (const studentEnrollment of enrollmentsByStudent.values()) {
    const student = studentEnrollment.student;
    const studentExams = activeExams
      .filter((exam) => examMatchesStudentEnrollment(exam, studentEnrollment))
      .sort(compareEvents);

    if (studentExams.length === 0) continue;
    totalStudentsScanned += 1;
    totalEnrollmentsMatched += studentExams.length;

    for (const exam of studentExams) {
      const key = idOf(exam);
      enrolledCountByExam.set(key, (enrolledCountByExam.get(key) ?? 0) + 1);
    }

    // Interval sweep for direct overlaps and minimum rest-gap violations.
    for (let i = 0; i < studentExams.length; i += 1) {
      const a = studentExams[i];
      const aEnd = toMinutes(a.endTime);

      for (let j = i + 1; j < studentExams.length; j += 1) {
        const b = studentExams[j];
        if (b.examDate !== a.examDate) break;

        const bStart = toMinutes(b.startTime);
        if (bStart >= aEnd + minRestGapMinutes) break;

        const [firstId, secondId] = canonicalPairIds(idOf(a), idOf(b));
        const firstExam = firstId === idOf(a) ? a : b;
        const secondExam = secondId === idOf(b) ? b : a;

        if (examIntervalsOverlap(a, b)) {
          const overlap = overlapMinutes(a, b);
          const pairKey = buildPairKey({
            studentId: idOf(student),
            conflictType: 'DIRECT_OVERLAP',
            examIds: [firstId, secondId],
          });
          if (!seenKeys.has(pairKey)) {
            seenKeys.add(pairKey);
            detectedConflicts.push({
              studentId: idOf(student),
              student,
              examId1: firstId,
              examId2: secondId,
              examIds: [firstId, secondId],
              pairKey,
              conflictType: 'DIRECT_OVERLAP',
              severity: 'High',
              isMandatory: true,
              overlapMinutes: overlap,
              gapMinutes: null,
              description: `${courseCodeOf(firstExam)} (${firstExam.startTime}-${firstExam.endTime}) overlaps ${courseCodeOf(secondExam)} (${secondExam.startTime}-${secondExam.endTime}) on ${a.examDate} by ${overlap} min.`,
            });
          }
        } else if (minRestGapMinutes > 0) {
          const gap = gapMinutesBetween(a, b);
          if (gap !== null && gap < minRestGapMinutes) {
            const pairKey = buildPairKey({
              studentId: idOf(student),
              conflictType: 'INSUFFICIENT_GAP',
              examIds: [firstId, secondId],
            });
            if (!seenKeys.has(pairKey)) {
              seenKeys.add(pairKey);
              detectedConflicts.push({
                studentId: idOf(student),
                student,
                examId1: firstId,
                examId2: secondId,
                examIds: [firstId, secondId],
                pairKey,
                conflictType: 'INSUFFICIENT_GAP',
                severity: 'Medium',
                isMandatory: true,
                overlapMinutes: null,
                gapMinutes: gap,
                description: `Only ${gap} min rest gap between ${courseCodeOf(a)} (${a.endTime}) and ${courseCodeOf(b)} (${b.startTime}) on ${a.examDate}; policy requires ${minRestGapMinutes} min.`,
              });
            }
          }
        }
      }
    }

    // Max exams per day policy check.
    if (maxExamsPerDay != null && maxExamsPerDay >= 1) {
      const byDate = new Map();
      for (const exam of studentExams) {
        const list = byDate.get(exam.examDate) ?? [];
        list.push(exam);
        byDate.set(exam.examDate, list);
      }
      for (const [date, dayExams] of byDate.entries()) {
        if (dayExams.length > maxExamsPerDay) {
          const ids = dayExams.map((e) => idOf(e));
          const pairKey = buildPairKey({
            studentId: idOf(student),
            conflictType: 'SAME_DAY_LIMIT',
            examIds: ids,
          });
          if (!seenKeys.has(pairKey)) {
            seenKeys.add(pairKey);
            detectedConflicts.push({
              studentId: idOf(student),
              student,
              examId1: ids[0],
              examId2: ids[1] ?? null,
              examIds: ids,
              pairKey,
              conflictType: 'SAME_DAY_LIMIT',
              severity: 'Low',
              isMandatory: false,
              overlapMinutes: null,
              gapMinutes: null,
              description: `${dayExams.length} exams scheduled on ${date} (${dayExams.map(courseCodeOf).join(', ')}); daily limit is ${maxExamsPerDay}.`,
            });
          }
        }
      }
    }
  }

  // Operational checks: room capacity, room unavailability, room clash, invigilator clash.
  const operationalWarnings = [];
  const sortedActive = [...activeExams].sort(compareEvents);

  for (const exam of sortedActive) {
    const enrolledCount = enrolledCountByExam.get(idOf(exam)) ?? 0;
    const room = exam.roomId ? roomsById.get(idOf(exam.roomId)) : null;
    if (room) {
      if (room.status !== 'Available') {
        operationalWarnings.push({
          type: 'ROOM_UNAVAILABLE',
          severity: 'High',
          examId: idOf(exam),
          courseCode: courseCodeOf(exam),
          message: `Room ${room.roomCode} for ${courseCodeOf(exam)} on ${exam.examDate} is marked ${room.status}.`,
        });
      }
      if (enrolledCount > room.capacity) {
        operationalWarnings.push({
          type: 'ROOM_CAPACITY',
          severity: 'High',
          examId: idOf(exam),
          courseCode: courseCodeOf(exam),
          message: `${courseCodeOf(exam)} has ${enrolledCount} enrolled students, exceeding ${room.roomCode} capacity (${room.capacity}).`,
        });
      }
    }
  }

  for (let i = 0; i < sortedActive.length; i += 1) {
    const a = sortedActive[i];
    const aRoomKey = a.roomId ? idOf(a.roomId) : a.roomCode?.trim().toLowerCase() || '';
    const aInvig = new Set((invigilatorsByExam.get(idOf(a)) ?? []).map((row) => idOf(row.staffId)));

    for (let j = i + 1; j < sortedActive.length; j += 1) {
      const b = sortedActive[j];
      if (b.examDate !== a.examDate) break;
      if (!examIntervalsOverlap(a, b)) continue;

      const bRoomKey = b.roomId ? idOf(b.roomId) : b.roomCode?.trim().toLowerCase() || '';
      if (aRoomKey && bRoomKey && aRoomKey === bRoomKey) {
        operationalWarnings.push({
          type: 'ROOM_CLASH',
          severity: 'High',
          examId: idOf(a),
          otherExamId: idOf(b),
          courseCode: `${courseCodeOf(a)} & ${courseCodeOf(b)}`,
          message: `Room ${a.roomCode || b.roomCode} is double-booked on ${a.examDate} (${a.startTime}-${a.endTime} and ${b.startTime}-${b.endTime}).`,
        });
      }

      const bInvigRows = invigilatorsByExam.get(idOf(b)) ?? [];
      for (const row of bInvigRows) {
        const staffId = idOf(row.staffId);
        if (aInvig.has(staffId)) {
          const staffName = row.staffId?.fullName || 'Invigilator';
          operationalWarnings.push({
            type: 'INVIGILATOR_CLASH',
            severity: 'Medium',
            examId: idOf(a),
            otherExamId: idOf(b),
            courseCode: `${courseCodeOf(a)} & ${courseCodeOf(b)}`,
            message: `${staffName} is assigned to overlapping exams ${courseCodeOf(a)} and ${courseCodeOf(b)} on ${a.examDate}.`,
          });
        }
      }
    }
  }

  return {
    detectedConflicts,
    operationalWarnings,
    enrolledCountByExam,
    stats: {
      totalStudentsScanned,
      totalEnrollmentsMatched,
    },
  };
}

/**
 * Runs a full conflict detection scan for an ExamPeriod, persists/reconciles
 * ExamConflict records, updates event review flags, logs audit trail, and
 * emits notifications if enabled.
 */
async function runConflictScan({ periodId, actor, notifyAffected = true }) {
  const period = await ExamPeriod.findById(periodId);
  if (!period) {
    const err = new Error('Exam period not found.');
    err.status = 404;
    throw err;
  }

  const [exams, enrollmentsByStudent, invigilatorsByExam, rooms, pendingRequests, existingConflicts] =
    await Promise.all([
      ExamEvent.find({ periodId: period._id })
        .populate('courseId', 'code name creditHours')
        .populate('roomId', 'roomCode building capacity status')
        .lean(),
      loadTermEnrollments(period.termId),
      loadPeriodInvigilators(period._id),
      ExamRoom.find({}).lean(),
      ExamChangeRequest.find({ periodId: period._id, status: 'Pending' }).select('examId').lean(),
      ExamConflict.find({ periodId: period._id }),
    ]);

  const roomsById = new Map(rooms.map((room) => [idOf(room), room]));
  const examsWithPendingRequests = new Set(pendingRequests.map((req) => idOf(req.examId)));

  const evaluation = evaluatePeriodConflicts({
    period,
    exams,
    enrollmentsByStudent,
    invigilatorsByExam,
    roomsById,
  });

  const scanRunId = crypto.randomUUID();
  const now = new Date();
  const existingByPairKey = new Map(existingConflicts.map((c) => [c.pairKey, c]));
  const detectedPairKeys = new Set(evaluation.detectedConflicts.map((c) => c.pairKey));

  const newlyDetectedConflicts = [];
  const bulkOps = [];

  for (const item of evaluation.detectedConflicts) {
    const existing = existingByPairKey.get(item.pairKey);
    const hasPendingChange = item.examIds.some((eid) => examsWithPendingRequests.has(String(eid)));
    let nextStatus = hasPendingChange ? 'Under Review' : 'Open';
    if (existing && existing.status === 'Overridden') {
      nextStatus = 'Overridden';
    }

    if (!existing || existing.status === 'Resolved' || existing.status === 'Outdated') {
      newlyDetectedConflicts.push(item);
    }

    bulkOps.push({
      updateOne: {
        filter: { periodId: period._id, pairKey: item.pairKey },
        update: {
          $set: {
            studentId: item.studentId,
            examId1: item.examId1,
            examId2: item.examId2,
            examIds: item.examIds,
            conflictType: item.conflictType,
            severity: item.severity,
            isMandatory: item.isMandatory,
            status: nextStatus,
            description: item.description,
            overlapMinutes: item.overlapMinutes,
            gapMinutes: item.gapMinutes,
            scanRunId,
            detectedAt: now,
            ...(nextStatus !== 'Overridden' ? { resolutionSummary: '' } : {}),
          },
        },
        upsert: true,
      },
    });
  }

  for (const existing of existingConflicts) {
    if (!detectedPairKeys.has(existing.pairKey) && existing.status !== 'Resolved') {
      bulkOps.push({
        updateOne: {
          filter: { _id: existing._id },
          update: {
            $set: {
              status: 'Resolved',
              resolutionSummary: existing.resolutionSummary || 'Resolved on conflict scan.',
              scanRunId,
            },
          },
        },
      });
    }
  }

  if (bulkOps.length > 0) {
    await ExamConflict.bulkWrite(bulkOps);
  }

  const updatedConflicts = await ExamConflict.find({ periodId: period._id }).lean();
  const openConflicts = updatedConflicts.filter((c) => ['Open', 'Under Review'].includes(c.status));
  const resolvedConflicts = updatedConflicts.filter((c) => c.status === 'Resolved');
  const overriddenConflicts = updatedConflicts.filter((c) => c.status === 'Overridden');

  // Flag active non-published exams that currently participate in unresolved mandatory conflicts.
  const flaggedExamIds = new Set();
  for (const conflict of openConflicts) {
    if (!conflict.isMandatory) continue;
    for (const eid of conflict.examIds || [conflict.examId1, conflict.examId2].filter(Boolean)) {
      flaggedExamIds.add(String(eid));
    }
  }

  const examStatusOps = [];
  for (const exam of exams) {
    if (exam.status === 'Cancelled' || exam.status === 'Published') continue;
    const nextExamStatus = flaggedExamIds.has(idOf(exam)) ? 'Needs Review' : 'Scheduled';
    if (exam.status !== nextExamStatus) {
      examStatusOps.push({
        updateOne: {
          filter: { _id: exam._id },
          update: { $set: { status: nextExamStatus } },
        },
      });
    }
  }
  if (examStatusOps.length > 0) {
    await ExamEvent.bulkWrite(examStatusOps);
  }

  period.lastScanAt = now;
  period.lastScanBy = actor?._id || actor?.userId || null;
  period.lastScanSummary = {
    totalStudentsScanned: evaluation.stats.totalStudentsScanned,
    totalEnrollmentsMatched: evaluation.stats.totalEnrollmentsMatched,
    totalConflicts: updatedConflicts.length,
    openConflicts: openConflicts.length,
    resolvedConflicts: resolvedConflicts.length,
    overriddenConflicts: overriddenConflicts.length,
    operationalWarnings: evaluation.operationalWarnings.length,
  };
  await period.save();

  if (actor) {
    await recordExamAudit({
      periodId: period._id,
      actor,
      action: 'CONFLICT_SCAN_RUN',
      details: {
        scanRunId,
        ...period.lastScanSummary.toObject?.() ?? period.lastScanSummary,
      },
    });
  }

  if (notifyAffected && newlyDetectedConflicts.length > 0) {
    await notifyNewlyDetectedConflicts(period, newlyDetectedConflicts);
  }

  return {
    period,
    scanRunId,
    summary: period.lastScanSummary,
    operationalWarnings: evaluation.operationalWarnings,
    enrolledCountByExam: Object.fromEntries(evaluation.enrolledCountByExam),
    newlyDetectedCount: newlyDetectedConflicts.length,
  };
}

async function notifyNewlyDetectedConflicts(period, conflicts) {
  const uniqueStudents = new Map();
  for (const conflict of conflicts) {
    if (conflict.student) uniqueStudents.set(idOf(conflict.student), conflict.student);
  }
  const emails = [...uniqueStudents.values()].map((s) => s.email.toLowerCase());
  const studentUsers = await User.find({ email: { $in: emails }, isActive: true }).select('_id email').lean();
  const userIdByEmail = new Map(studentUsers.map((u) => [u.email.toLowerCase(), idOf(u)]));

  const studentUserIds = [];
  const advisorUserIds = [];
  for (const student of uniqueStudents.values()) {
    const uid = userIdByEmail.get(student.email.toLowerCase());
    if (uid) studentUserIds.push(uid);
    if (student.assignedAdvisor) advisorUserIds.push(idOf(student.assignedAdvisor));
  }

  if (studentUserIds.length > 0) {
    await notifyMany(studentUserIds, {
      type: 'warning',
      title: 'Exam timetable conflict detected',
      message: `A conflict affecting your exams in ${period.name} is under coordinator review.`,
      link: '/exam-timetable',
    });
  }
  if (advisorUserIds.length > 0) {
    await notifyMany(advisorUserIds, {
      type: 'warning',
      title: 'Assigned student has an exam conflict',
      message: `One or more of your assigned students have an exam conflict in ${period.name}.`,
      link: '/students',
    });
  }
  await notifyRole('Coordinator', {
    type: 'warning',
    title: `Exam conflict scan found ${conflicts.length} new issue(s)`,
    message: `${period.name} now requires review for detected student exam conflicts.`,
    link: '/exam-conflicts',
  });
}

/**
 * Groups ExamConflict documents by exam pair / course combination so Coordinators
 * can resolve a conflict impacting multiple students in one action (FR-04).
 */
function groupConflictsForCoordinator(conflicts) {
  const groups = new Map();
  for (const conflict of conflicts) {
    const ids = (conflict.examIds?.length ? conflict.examIds : [conflict.examId1, conflict.examId2].filter(Boolean))
      .map((e) => idOf(e))
      .sort();
    const key = `${conflict.conflictType}|${ids.join(',')}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        groupKey: key,
        conflictType: conflict.conflictType,
        severity: conflict.severity,
        isMandatory: conflict.isMandatory,
        exams: [conflict.examId1, conflict.examId2].filter(Boolean),
        affectedStudents: [],
        openCount: 0,
        underReviewCount: 0,
        resolvedCount: 0,
        overriddenCount: 0,
        sampleConflictId: idOf(conflict),
      };
      groups.set(key, group);
    }
    group.affectedStudents.push({
      conflictId: idOf(conflict),
      status: conflict.status,
      student: conflict.studentId,
      description: conflict.description,
      overrideReason: conflict.overrideReason || '',
    });
    if (conflict.status === 'Open') group.openCount += 1;
    else if (conflict.status === 'Under Review') group.underReviewCount += 1;
    else if (conflict.status === 'Resolved') group.resolvedCount += 1;
    else if (conflict.status === 'Overridden') group.overriddenCount += 1;
  }
  return [...groups.values()].sort(
    (a, b) => (b.openCount + b.underReviewCount) - (a.openCount + a.underReviewCount) || b.affectedStudents.length - a.affectedStudents.length
  );
}

module.exports = {
  evaluatePeriodConflicts,
  runConflictScan,
  groupConflictsForCoordinator,
  getStudentsForExam,
};
