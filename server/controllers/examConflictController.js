const mongoose = require('mongoose');
const ExamPeriod = require('../models/ExamPeriod');
const ExamEvent = require('../models/ExamEvent');
const ExamRoom = require('../models/ExamRoom');
const ExamConflict = require('../models/ExamConflict');
const ExamResolutionOption = require('../models/ExamResolutionOption');
const ExamChangeRequest = require('../models/ExamChangeRequest');
const User = require('../models/User');
const {
  groupConflictsForCoordinator,
  runConflictScan,
  evaluatePeriodConflicts,
} = require('../services/examConflictService');
const { generateResolutionOptions, revalidateProposedSlot } = require('../services/examResolutionService');
const { loadTermEnrollments, loadPeriodInvigilators, getStudentsForExam, idOf } = require('../services/examEnrollmentService');
const { recordExamAudit } = require('../services/examAuditService');
const { notifyMany } = require('../services/notificationService');

const actorFromReq = async (req) => {
  const user = await User.findById(req.user.userId).select('fullName email role').lean();
  return user || { _id: req.user.userId, fullName: 'Staff User', email: '', role: req.user.role };
};

/**
 * Keeps the period's headline counters aligned after a workflow action changes
 * conflict statuses without running a full scan (override, request, rejection).
 */
const refreshPeriodConflictCounts = async (periodId) => {
  const allForPeriod = await ExamConflict.find({ periodId }).select('status').lean();
  await ExamPeriod.updateOne(
    { _id: periodId },
    {
      $set: {
        'lastScanSummary.totalConflicts': allForPeriod.length,
        'lastScanSummary.openConflicts': allForPeriod.filter((c) => ['Open', 'Under Review'].includes(c.status)).length,
        'lastScanSummary.resolvedConflicts': allForPeriod.filter((c) => c.status === 'Resolved').length,
        'lastScanSummary.overriddenConflicts': allForPeriod.filter((c) => c.status === 'Overridden').length,
      },
    }
  );
};

const formatConflict = (c) => ({
  id: idOf(c),
  periodId: idOf(c.periodId),
  student: c.studentId
    ? {
        id: idOf(c.studentId),
        fullName: c.studentId.fullName,
        studentId: c.studentId.studentId,
        studentType: c.studentId.studentType,
        major: c.studentId.major,
        currentSemester: c.studentId.currentSemester,
      }
    : null,
  exams: [c.examId1, c.examId2].filter(Boolean).map((ev) => ({
    id: idOf(ev),
    courseCode: ev.courseId?.code || '',
    courseName: ev.courseId?.name || '',
    examDate: ev.examDate,
    startTime: ev.startTime,
    endTime: ev.endTime,
    roomCode: ev.roomCode || 'TBA',
    sectionLabel: ev.sectionLabel || 'All enrolled',
    fixedConstraints: ev.fixedConstraints || {},
  })),
  conflictType: c.conflictType,
  severity: c.severity,
  isMandatory: c.isMandatory,
  status: c.status,
  description: c.description,
  overlapMinutes: c.overlapMinutes,
  gapMinutes: c.gapMinutes,
  resolutionSummary: c.resolutionSummary,
  overrideReason: c.overrideReason,
  overriddenBy: c.overriddenBy ? { id: idOf(c.overriddenBy), fullName: c.overriddenBy.fullName } : null,
  overriddenAt: c.overriddenAt,
  detectedAt: c.detectedAt,
});

const formatSuggestion = (opt) => ({
  id: idOf(opt),
  conflictId: idOf(opt.conflictId),
  targetExam: opt.targetExamId
    ? {
        id: idOf(opt.targetExamId),
        courseCode: opt.targetExamId.courseId?.code || '',
        courseName: opt.targetExamId.courseId?.name || '',
        currentDate: opt.targetExamId.examDate,
        currentStartTime: opt.targetExamId.startTime,
        currentEndTime: opt.targetExamId.endTime,
        currentRoomCode: opt.targetExamId.roomCode || '',
      }
    : null,
  proposedDate: opt.proposedDate,
  startTime: opt.startTime,
  endTime: opt.endTime,
  roomId: opt.roomId ? idOf(opt.roomId) : null,
  roomCode: opt.roomId?.roomCode || opt.roomCode || '',
  roomCapacity: opt.roomId?.capacity ?? null,
  score: opt.score,
  affectedStudentsCount: opt.affectedStudentsCount,
  newConflictsCreated: opt.newConflictsCreated,
  isFeasible: opt.isFeasible,
  constraintResults: opt.constraintResults,
});

exports.listConflicts = async (req, res) => {
  try {
    const { periodId, status, conflictType, search } = req.query;
    if (!mongoose.isValidObjectId(periodId)) {
      return res.status(400).json({ message: 'Provide a valid periodId.' });
    }
    const period = await ExamPeriod.findById(periodId).lean();
    if (!period) return res.status(404).json({ message: 'Exam period not found.' });

    const filter = { periodId: period._id };
    if (status) filter.status = String(status);
    if (conflictType) filter.conflictType = String(conflictType);

    const [rawConflicts, exams, enrollmentsByStudent, invigilatorsByExam, rooms] = await Promise.all([
      ExamConflict.find(filter)
        .populate('studentId', 'fullName studentId studentType major currentSemester')
        .populate({
          path: 'examId1',
          select: 'courseId examDate startTime endTime roomCode sectionLabel fixedConstraints',
          populate: { path: 'courseId', select: 'code name' },
        })
        .populate({
          path: 'examId2',
          select: 'courseId examDate startTime endTime roomCode sectionLabel fixedConstraints',
          populate: { path: 'courseId', select: 'code name' },
        })
        .populate('overriddenBy', 'fullName')
        .sort({ detectedAt: -1 })
        .lean(),
      ExamEvent.find({ periodId: period._id })
        .populate('courseId', 'code name')
        .populate('roomId', 'roomCode building capacity status')
        .lean(),
      loadTermEnrollments(period.termId),
      loadPeriodInvigilators(period._id),
      ExamRoom.find({}).lean(),
    ]);

    const term = search ? String(search).trim().toLowerCase() : '';
    const filtered = term
      ? rawConflicts.filter((c) => {
          const studentMatch =
            c.studentId?.fullName?.toLowerCase().includes(term) ||
            c.studentId?.studentId?.toLowerCase().includes(term);
          const courseMatch = [c.examId1, c.examId2].some(
            (ev) =>
              ev?.courseId?.code?.toLowerCase().includes(term) ||
              ev?.courseId?.name?.toLowerCase().includes(term)
          );
          return studentMatch || courseMatch;
        })
      : rawConflicts;

    const grouped = groupConflictsForCoordinator(filtered).map((group) => ({
      groupKey: group.groupKey,
      conflictType: group.conflictType,
      severity: group.severity,
      isMandatory: group.isMandatory,
      sampleConflictId: group.sampleConflictId,
      openCount: group.openCount,
      underReviewCount: group.underReviewCount,
      resolvedCount: group.resolvedCount,
      overriddenCount: group.overriddenCount,
      exams: group.exams.map((ev) => ({
        id: idOf(ev),
        courseCode: ev.courseId?.code || '',
        courseName: ev.courseId?.name || '',
        examDate: ev.examDate,
        startTime: ev.startTime,
        endTime: ev.endTime,
        roomCode: ev.roomCode || 'TBA',
        sectionLabel: ev.sectionLabel || 'All enrolled',
      })),
      affectedStudents: group.affectedStudents.map((item) => ({
        conflictId: item.conflictId,
        status: item.status,
        description: item.description,
        overrideReason: item.overrideReason,
        student: item.student
          ? {
              id: idOf(item.student),
              fullName: item.student.fullName,
              studentId: item.student.studentId,
              major: item.student.major,
            }
          : null,
      })),
    }));

    const roomsById = new Map(rooms.map((r) => [idOf(r), r]));
    const liveEval = evaluatePeriodConflicts({
      period,
      exams,
      enrollmentsByStudent,
      invigilatorsByExam,
      roomsById,
    });

    res.status(200).json({
      conflicts: filtered.map(formatConflict),
      grouped,
      operationalWarnings: liveEval.operationalWarnings,
      summary: period.lastScanSummary || null,
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load exam conflicts.', error: err.message });
  }
};

exports.generateSuggestions = async (req, res) => {
  try {
    const actor = await actorFromReq(req);
    const targetExamId = req.body?.targetExamId || null;
    const options = await generateResolutionOptions({
      conflictId: req.params.id,
      targetExamId,
      actor,
    });
    res.status(200).json({
      suggestions: options.map(formatSuggestion),
    });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Could not generate alternative slot suggestions.' });
  }
};

exports.listSuggestions = async (req, res) => {
  try {
    const options = await ExamResolutionOption.find({ conflictId: req.params.id })
      .populate({
        path: 'targetExamId',
        select: 'courseId examDate startTime endTime roomCode sectionLabel examType',
        populate: { path: 'courseId', select: 'code name' },
      })
      .populate('roomId', 'roomCode building capacity')
      .sort({ score: -1 })
      .lean();
    res.status(200).json({ suggestions: options.map(formatSuggestion) });
  } catch (err) {
    res.status(500).json({ message: 'Could not load suggestions.', error: err.message });
  }
};

exports.overrideConflict = async (req, res) => {
  try {
    const { reason } = req.body || {};
    if (!reason || String(reason).trim().length < 5) {
      return res.status(400).json({ message: 'Record an override justification of at least 5 characters.' });
    }
    const conflict = await ExamConflict.findById(req.params.id);
    if (!conflict) return res.status(404).json({ message: 'Conflict record not found.' });

    const actor = await actorFromReq(req);
    conflict.status = 'Overridden';
    conflict.overrideReason = String(reason).trim();
    conflict.overriddenBy = actor._id;
    conflict.overriddenAt = new Date();
    conflict.resolutionSummary = `Overridden by ${actor.fullName}: ${conflict.overrideReason}`;
    await conflict.save();
    await refreshPeriodConflictCounts(conflict.periodId);

    await recordExamAudit({
      periodId: conflict.periodId,
      conflictId: conflict._id,
      actor,
      action: 'CONFLICT_OVERRIDDEN',
      details: { reason: conflict.overrideReason, conflictType: conflict.conflictType },
    });

    const populated = await ExamConflict.findById(conflict._id)
      .populate('studentId', 'fullName studentId studentType major currentSemester')
      .populate({ path: 'examId1', select: 'courseId examDate startTime endTime roomCode sectionLabel', populate: { path: 'courseId', select: 'code name' } })
      .populate({ path: 'examId2', select: 'courseId examDate startTime endTime roomCode sectionLabel', populate: { path: 'courseId', select: 'code name' } })
      .populate('overriddenBy', 'fullName')
      .lean();

    res.status(200).json({ conflict: formatConflict(populated) });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Could not record override.' });
  }
};

exports.listChangeRequests = async (req, res) => {
  try {
    const filter = {};
    if (req.query.periodId && mongoose.isValidObjectId(req.query.periodId)) {
      filter.periodId = req.query.periodId;
    }
    if (req.query.status) filter.status = String(req.query.status);

    const requests = await ExamChangeRequest.find(filter)
      .populate({
        path: 'examId',
        select: 'courseId examType sectionLabel examDate startTime endTime roomCode',
        populate: { path: 'courseId', select: 'code name' },
      })
      .populate('requestedBy', 'fullName email role')
      .populate('decidedBy', 'fullName email role')
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      requests: requests.map((r) => ({
        id: idOf(r),
        periodId: idOf(r.periodId),
        conflictId: r.conflictId ? idOf(r.conflictId) : null,
        exam: r.examId
          ? {
              id: idOf(r.examId),
              courseCode: r.examId.courseId?.code || '',
              courseName: r.examId.courseId?.name || '',
              examType: r.examId.examType,
              sectionLabel: r.examId.sectionLabel,
            }
          : null,
        oldValues: r.oldValues,
        proposedValues: r.proposedValues,
        reason: r.reason,
        status: r.status,
        revalidationResult: r.revalidationResult,
        requestedBy: r.requestedBy ? { id: idOf(r.requestedBy), fullName: r.requestedBy.fullName } : null,
        decidedBy: r.decidedBy ? { id: idOf(r.decidedBy), fullName: r.decidedBy.fullName } : null,
        decidedAt: r.decidedAt,
        decisionNote: r.decisionNote,
        createdAt: r.createdAt,
      })),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load change requests.', error: err.message });
  }
};

exports.createChangeRequest = async (req, res) => {
  try {
    const {
      examId,
      conflictId = null,
      proposedDate,
      startTime,
      endTime,
      roomId = null,
      roomCode = '',
      reason,
    } = req.body || {};

    if (!mongoose.isValidObjectId(examId)) {
      return res.status(400).json({ message: 'Select a valid exam event.' });
    }
    if (!reason || String(reason).trim().length < 3) {
      return res.status(400).json({ message: 'Provide a reason for this proposed timetable change.' });
    }

    const targetExam = await ExamEvent.findById(examId)
      .populate('courseId', 'code name')
      .populate('roomId', 'roomCode building capacity status')
      .lean();
    if (!targetExam) return res.status(404).json({ message: 'Exam event not found.' });

    const period = await ExamPeriod.findById(targetExam.periodId).lean();
    if (!period) return res.status(404).json({ message: 'Exam period not found.' });

    let roomDoc = null;
    let effectiveRoomCode = String(roomCode || '').trim();
    if (roomId) {
      roomDoc = await ExamRoom.findById(roomId).lean();
      if (!roomDoc) return res.status(404).json({ message: 'Proposed room not found.' });
      effectiveRoomCode = roomDoc.roomCode;
    } else if (effectiveRoomCode) {
      roomDoc = await ExamRoom.findOne({ roomCode: effectiveRoomCode })
        .collation({ locale: 'en', strength: 2 })
        .lean();
      if (roomDoc) effectiveRoomCode = roomDoc.roomCode;
    } else if (targetExam.roomId) {
      roomDoc = targetExam.roomId;
      effectiveRoomCode = targetExam.roomCode || roomDoc.roomCode;
    }

    const [allPeriodExams, enrollmentsByStudent, invigilatorsByExam] = await Promise.all([
      ExamEvent.find({ periodId: period._id })
        .populate('courseId', 'code name')
        .populate('roomId', 'roomCode building capacity status')
        .lean(),
      loadTermEnrollments(period.termId),
      loadPeriodInvigilators(period._id),
    ]);

    const validation = revalidateProposedSlot({
      period,
      targetExam,
      proposedDate,
      proposedStartTime: startTime,
      proposedEndTime: endTime,
      proposedRoom: roomDoc,
      proposedRoomCode: effectiveRoomCode,
      allPeriodExams,
      enrollmentsByStudent,
      invigilatorsByExam,
    });

    const actor = await actorFromReq(req);
    const requestDoc = await ExamChangeRequest.create({
      periodId: period._id,
      examId: targetExam._id,
      conflictId: mongoose.isValidObjectId(conflictId) ? conflictId : null,
      oldValues: {
        examDate: targetExam.examDate,
        startTime: targetExam.startTime,
        endTime: targetExam.endTime,
        roomId: targetExam.roomId?._id ?? targetExam.roomId ?? null,
        roomCode: targetExam.roomCode || '',
      },
      proposedValues: {
        examDate: proposedDate,
        startTime,
        endTime,
        roomId: roomDoc?._id ?? null,
        roomCode: effectiveRoomCode,
      },
      reason: String(reason).trim(),
      requestedBy: actor._id,
      status: 'Pending',
      revalidationResult: {
        valid: validation.valid,
        blockers: validation.blockers,
        warnings: validation.warnings,
        affectedStudentsCount: validation.affectedStudentsCount,
        checkedAt: new Date(),
      },
    });

    // A pending request concerns the whole exam, not only the student who
    // triggered it, so every open conflict involving that exam moves to review.
    const reviewUpdate = await ExamConflict.updateMany(
      {
        periodId: period._id,
        examIds: targetExam._id,
        status: 'Open',
      },
      { $set: { status: 'Under Review' } }
    );
    if (reviewUpdate.modifiedCount > 0) {
      await refreshPeriodConflictCounts(period._id);
    }

    await recordExamAudit({
      periodId: period._id,
      examId: targetExam._id,
      conflictId: requestDoc.conflictId,
      actor,
      action: 'CHANGE_REQUEST_CREATED',
      details: {
        courseCode: targetExam.courseId?.code,
        oldValues: requestDoc.oldValues,
        proposedValues: requestDoc.proposedValues,
        valid: validation.valid,
      },
    });

    res.status(201).json({
      request: requestDoc,
      revalidation: validation,
    });
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Could not submit change request.' });
  }
};

exports.approveChangeRequest = async (req, res) => {
  try {
    const requestDoc = await ExamChangeRequest.findById(req.params.id);
    if (!requestDoc) return res.status(404).json({ message: 'Change request not found.' });
    if (requestDoc.status !== 'Pending') {
      return res.status(400).json({ message: `Change request is already ${requestDoc.status}.` });
    }

    const targetExam = await ExamEvent.findById(requestDoc.examId)
      .populate('courseId', 'code name')
      .lean();
    if (!targetExam) return res.status(404).json({ message: 'Target exam event no longer exists.' });

    const period = await ExamPeriod.findById(requestDoc.periodId).lean();
    if (!period) return res.status(404).json({ message: 'Exam period not found.' });

    const proposedRoom = requestDoc.proposedValues.roomId
      ? await ExamRoom.findById(requestDoc.proposedValues.roomId).lean()
      : null;

    const [allPeriodExams, enrollmentsByStudent, invigilatorsByExam] = await Promise.all([
      ExamEvent.find({ periodId: period._id })
        .populate('courseId', 'code name')
        .populate('roomId', 'roomCode building capacity status')
        .lean(),
      loadTermEnrollments(period.termId),
      loadPeriodInvigilators(period._id),
    ]);

    const validation = revalidateProposedSlot({
      period,
      targetExam,
      proposedDate: requestDoc.proposedValues.examDate,
      proposedStartTime: requestDoc.proposedValues.startTime,
      proposedEndTime: requestDoc.proposedValues.endTime,
      proposedRoom,
      proposedRoomCode: requestDoc.proposedValues.roomCode,
      allPeriodExams,
      enrollmentsByStudent,
      invigilatorsByExam,
    });

    requestDoc.revalidationResult = {
      valid: validation.valid,
      blockers: validation.blockers,
      warnings: validation.warnings,
      affectedStudentsCount: validation.affectedStudentsCount,
      checkedAt: new Date(),
    };

    if (!validation.valid) {
      await requestDoc.save();
      return res.status(409).json({
        message: validation.blockers[0] || 'Proposed slot failed full-cohort revalidation.',
        blockers: validation.blockers,
        revalidation: validation,
      });
    }

    const actor = await actorFromReq(req);

    // Apply proposed slot onto the ExamEvent.
    await ExamEvent.updateOne(
      { _id: targetExam._id },
      {
        $set: {
          examDate: requestDoc.proposedValues.examDate,
          startTime: requestDoc.proposedValues.startTime,
          endTime: requestDoc.proposedValues.endTime,
          roomId: requestDoc.proposedValues.roomId,
          roomCode: requestDoc.proposedValues.roomCode,
          status: 'Scheduled',
        },
        $inc: { version: 1 },
      }
    );

    requestDoc.status = 'Approved';
    requestDoc.decidedBy = actor._id;
    requestDoc.decidedAt = new Date();
    requestDoc.decisionNote = String(req.body?.decisionNote || '').trim();
    await requestDoc.save();

    // Re-run period conflict detection so resolved conflicts clear cleanly.
    const scanResult = await runConflictScan({
      periodId: period._id,
      actor,
      notifyAffected: false,
    });

    await recordExamAudit({
      periodId: period._id,
      examId: targetExam._id,
      conflictId: requestDoc.conflictId,
      actor,
      action: 'CHANGE_REQUEST_APPROVED',
      details: {
        courseCode: targetExam.courseId?.code,
        oldValues: requestDoc.oldValues,
        proposedValues: requestDoc.proposedValues,
        decisionNote: requestDoc.decisionNote,
      },
    });

    // FR-08: Notify students enrolled in the rescheduled exam and their advisors.
    const updatedExam = await ExamEvent.findById(targetExam._id).lean();
    const affectedStudents = getStudentsForExam(updatedExam, enrollmentsByStudent);
    const emails = affectedStudents.map((s) => s.email.toLowerCase());
    const studentUsers = await User.find({ email: { $in: emails }, isActive: true }).select('_id').lean();
    const advisorIds = affectedStudents.map((s) => s.assignedAdvisor).filter(Boolean);

    const courseCode = targetExam.courseId?.code || 'Exam';
    if (studentUsers.length > 0) {
      await notifyMany(
        studentUsers.map((u) => u._id),
        {
          type: 'approval',
          title: `${courseCode} exam rescheduled`,
          message: `Your ${courseCode} exam moved to ${updatedExam.examDate} (${updatedExam.startTime}-${updatedExam.endTime})${updatedExam.roomCode ? ` in ${updatedExam.roomCode}` : ''}.`,
          link: '/exam-timetable',
        }
      );
    }
    if (advisorIds.length > 0) {
      await notifyMany(advisorIds, {
        type: 'info',
        title: `${courseCode} exam change approved`,
        message: `${courseCode} exam moved to ${updatedExam.examDate} (${updatedExam.startTime}-${updatedExam.endTime}).`,
        link: '/students',
      });
    }

    res.status(200).json({
      message: `${courseCode} exam updated and period revalidated.`,
      request: requestDoc,
      scanSummary: scanResult.summary,
    });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Could not approve change request.' });
  }
};

exports.rejectChangeRequest = async (req, res) => {
  try {
    const requestDoc = await ExamChangeRequest.findById(req.params.id);
    if (!requestDoc) return res.status(404).json({ message: 'Change request not found.' });
    if (requestDoc.status !== 'Pending') {
      return res.status(400).json({ message: `Change request is already ${requestDoc.status}.` });
    }

    const actor = await actorFromReq(req);
    requestDoc.status = 'Rejected';
    requestDoc.decidedBy = actor._id;
    requestDoc.decidedAt = new Date();
    requestDoc.decisionNote = String(req.body?.decisionNote || req.body?.reason || '').trim();
    await requestDoc.save();

    const otherPendingRequest = await ExamChangeRequest.exists({
      periodId: requestDoc.periodId,
      examId: requestDoc.examId,
      status: 'Pending',
      _id: { $ne: requestDoc._id },
    });
    if (!otherPendingRequest) {
      const reopen = await ExamConflict.updateMany(
        {
          periodId: requestDoc.periodId,
          examIds: requestDoc.examId,
          status: 'Under Review',
        },
        { $set: { status: 'Open' } }
      );
      if (reopen.modifiedCount > 0) {
        await refreshPeriodConflictCounts(requestDoc.periodId);
      }
    }

    await recordExamAudit({
      periodId: requestDoc.periodId,
      examId: requestDoc.examId,
      conflictId: requestDoc.conflictId,
      actor,
      action: 'CHANGE_REQUEST_REJECTED',
      details: { decisionNote: requestDoc.decisionNote },
    });

    res.status(200).json({ request: requestDoc });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Could not reject change request.' });
  }
};
