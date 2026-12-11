const mongoose = require('mongoose');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const ExamPeriod = require('../models/ExamPeriod');
const ExamEvent = require('../models/ExamEvent');
const ExamRoom = require('../models/ExamRoom');
const ExamConflict = require('../models/ExamConflict');
const ExamScheduleVersion = require('../models/ExamScheduleVersion');
const ExamAuditEvent = require('../models/ExamAuditEvent');
const Student = require('../models/Student');
const User = require('../models/User');
const { EXAM_TYPES, PERIOD_STATUSES } = ExamPeriod;
const { ROOM_STATUSES } = ExamRoom;
const { runConflictScan } = require('../services/examConflictService');
const { loadTermEnrollments, getStudentsForExam, idOf } = require('../services/examEnrollmentService');
const { recordExamAudit } = require('../services/examAuditService');
const { notifyMany, notifyRole } = require('../services/notificationService');
const { isValidIsoDate } = require('../services/examTimeUtils');

const actorFromReq = async (req) => {
  const user = await User.findById(req.user.userId).select('fullName email role').lean();
  return user || { _id: req.user.userId, fullName: 'Staff User', email: '', role: req.user.role };
};

const formatPeriod = (p) => ({
  id: idOf(p),
  name: p.name,
  termId: idOf(p.termId?._id ?? p.termId),
  termLabel: p.termId?.academicYear ? `${p.termId.academicYear} ${p.termId.season}` : '',
  examType: p.examType,
  startDate: p.startDate,
  endDate: p.endDate,
  status: p.status,
  policy: p.policy || {
    minRestGapMinutes: 0,
    maxExamsPerDay: null,
    allowStudentIssueReporting: true,
    allowPeerConflictSharing: true,
  },
  lastScanAt: p.lastScanAt,
  lastScanSummary: p.lastScanSummary || null,
  publishedVersion: p.publishedVersion ?? 0,
  publishedAt: p.publishedAt,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

exports.getMeta = async (req, res) => {
  try {
    const [terms, courses, rooms, staff] = await Promise.all([
      AcademicTerm.find({}).sort({ termStartDate: -1 }).lean(),
      Course.find({ isActive: true }).select('code name creditHours majors').sort({ code: 1 }).lean(),
      ExamRoom.find({}).sort({ roomCode: 1 }).lean(),
      User.find({ role: { $in: ['Advisor', 'Coordinator'] }, isActive: true })
        .select('fullName email role')
        .sort({ fullName: 1 })
        .lean(),
    ]);

    const studyGroups = await Student.distinct('studyGroup', { studyGroup: { $ne: null }, isActive: true });

    res.status(200).json({
      terms: terms.map((t) => ({
        id: idOf(t),
        academicYear: t.academicYear,
        season: t.season,
        label: `${t.academicYear} ${t.season}`,
      })),
      courses: courses.map((c) => ({
        id: idOf(c),
        code: c.code,
        name: c.name,
        creditHours: c.creditHours,
        majors: c.majors,
      })),
      rooms: rooms.map((r) => ({
        id: idOf(r),
        roomCode: r.roomCode,
        building: r.building,
        capacity: r.capacity,
        status: r.status,
        notes: r.notes,
      })),
      staff: staff.map((u) => ({
        id: idOf(u),
        fullName: u.fullName,
        email: u.email,
        role: u.role,
      })),
      studyGroups: studyGroups.filter(Boolean).sort(),
      examTypes: EXAM_TYPES,
      periodStatuses: PERIOD_STATUSES,
      roomStatuses: ROOM_STATUSES,
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load exam configuration metadata.', error: err.message });
  }
};

exports.listPeriods = async (req, res) => {
  try {
    const periods = await ExamPeriod.find({})
      .populate('termId', 'academicYear season')
      .sort({ startDate: -1, createdAt: -1 })
      .lean();
    res.status(200).json({ periods: periods.map(formatPeriod) });
  } catch (err) {
    res.status(500).json({ message: 'Could not load exam periods.', error: err.message });
  }
};

exports.createPeriod = async (req, res) => {
  try {
    const { name, termId, examType = 'Final', startDate, endDate, policy = {} } = req.body || {};
    if (!name || String(name).trim().length < 3) {
      return res.status(400).json({ message: 'Period name must be at least 3 characters.' });
    }
    if (!mongoose.isValidObjectId(termId)) {
      return res.status(400).json({ message: 'Select a valid academic term.' });
    }
    const term = await AcademicTerm.findById(termId).lean();
    if (!term) {
      return res.status(404).json({ message: 'Academic term not found.' });
    }
    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
      return res.status(400).json({ message: 'Start date and end date must use YYYY-MM-DD format.' });
    }
    if (startDate > endDate) {
      return res.status(400).json({ message: 'End date must be on or after start date.' });
    }
    if (!EXAM_TYPES.includes(examType)) {
      return res.status(400).json({ message: `Exam type must be one of: ${EXAM_TYPES.join(', ')}.` });
    }

    const actor = await actorFromReq(req);
    const period = await ExamPeriod.create({
      name: String(name).trim(),
      termId: term._id,
      examType,
      startDate,
      endDate,
      status: 'Draft',
      policy: {
        minRestGapMinutes: Number(policy.minRestGapMinutes ?? 0),
        maxExamsPerDay: policy.maxExamsPerDay != null && policy.maxExamsPerDay !== '' ? Number(policy.maxExamsPerDay) : null,
        allowStudentIssueReporting: policy.allowStudentIssueReporting !== false,
        allowPeerConflictSharing: policy.allowPeerConflictSharing !== false,
      },
      createdBy: actor._id,
    });

    await recordExamAudit({
      periodId: period._id,
      actor,
      action: 'PERIOD_CREATED',
      details: { name: period.name, examType: period.examType, startDate, endDate },
    });

    const populated = await ExamPeriod.findById(period._id).populate('termId', 'academicYear season').lean();
    res.status(201).json({ period: formatPeriod(populated) });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'An exam period with that name already exists in the selected term.' });
    }
    res.status(err.status || 400).json({ message: err.message || 'Could not create exam period.' });
  }
};

exports.updatePeriod = async (req, res) => {
  try {
    const period = await ExamPeriod.findById(req.params.id);
    if (!period) return res.status(404).json({ message: 'Exam period not found.' });

    const { name, examType, startDate, endDate, status } = req.body || {};
    if (name !== undefined) period.name = String(name).trim();
    if (examType !== undefined) {
      if (!EXAM_TYPES.includes(examType)) {
        return res.status(400).json({ message: `Exam type must be one of: ${EXAM_TYPES.join(', ')}.` });
      }
      period.examType = examType;
    }
    if (startDate !== undefined) period.startDate = startDate;
    if (endDate !== undefined) period.endDate = endDate;
    if (status !== undefined) {
      if (!PERIOD_STATUSES.includes(status)) {
        return res.status(400).json({ message: `Status must be one of: ${PERIOD_STATUSES.join(', ')}.` });
      }
      if (status === 'Published' && period.status !== 'Published') {
        return res.status(400).json({ message: 'Use the Publish action to validate and publish the exam period.' });
      }
      period.status = status;
    }

    await period.save();
    const actor = await actorFromReq(req);
    await recordExamAudit({
      periodId: period._id,
      actor,
      action: 'PERIOD_UPDATED',
      details: { name: period.name, startDate: period.startDate, endDate: period.endDate, status: period.status },
    });

    const populated = await ExamPeriod.findById(period._id).populate('termId', 'academicYear season').lean();
    res.status(200).json({ period: formatPeriod(populated) });
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Could not update exam period.' });
  }
};

exports.updatePolicy = async (req, res) => {
  try {
    const period = await ExamPeriod.findById(req.params.id);
    if (!period) return res.status(404).json({ message: 'Exam period not found.' });

    const {
      minRestGapMinutes,
      maxExamsPerDay,
      allowStudentIssueReporting,
      allowPeerConflictSharing,
    } = req.body || {};

    if (minRestGapMinutes !== undefined) {
      const gap = Number(minRestGapMinutes);
      if (!Number.isInteger(gap) || gap < 0 || gap > 480) {
        return res.status(400).json({ message: 'Minimum rest gap must be a whole number between 0 and 480 minutes.' });
      }
      period.policy.minRestGapMinutes = gap;
    }
    if (maxExamsPerDay !== undefined) {
      if (maxExamsPerDay === null || maxExamsPerDay === '') {
        period.policy.maxExamsPerDay = null;
      } else {
        const cap = Number(maxExamsPerDay);
        if (!Number.isInteger(cap) || cap < 1 || cap > 10) {
          return res.status(400).json({ message: 'Max exams per day must be between 1 and 10.' });
        }
        period.policy.maxExamsPerDay = cap;
      }
    }
    if (typeof allowStudentIssueReporting === 'boolean') {
      period.policy.allowStudentIssueReporting = allowStudentIssueReporting;
    }
    if (typeof allowPeerConflictSharing === 'boolean') {
      period.policy.allowPeerConflictSharing = allowPeerConflictSharing;
    }

    await period.save();
    const actor = await actorFromReq(req);
    await recordExamAudit({
      periodId: period._id,
      actor,
      action: 'POLICY_UPDATED',
      details: period.policy.toObject?.() ?? period.policy,
    });

    const populated = await ExamPeriod.findById(period._id).populate('termId', 'academicYear season').lean();
    res.status(200).json({ period: formatPeriod(populated) });
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Could not update conflict policy.' });
  }
};

exports.runScan = async (req, res) => {
  try {
    const actor = await actorFromReq(req);
    const notifyAffected = req.body?.notify !== false;
    const result = await runConflictScan({
      periodId: req.params.id,
      actor,
      notifyAffected,
    });
    const populated = await ExamPeriod.findById(result.period._id).populate('termId', 'academicYear season').lean();
    res.status(200).json({
      period: formatPeriod(populated),
      scanRunId: result.scanRunId,
      summary: result.summary,
      operationalWarnings: result.operationalWarnings,
      newlyDetectedCount: result.newlyDetectedCount,
    });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Conflict scan failed.' });
  }
};

exports.publishPeriod = async (req, res) => {
  try {
    const actor = await actorFromReq(req);
    const scanResult = await runConflictScan({
      periodId: req.params.id,
      actor,
      notifyAffected: false,
    });
    const period = await ExamPeriod.findById(req.params.id);
    if (!period) return res.status(404).json({ message: 'Exam period not found.' });

    const unresolvedMandatory = await ExamConflict.find({
      periodId: period._id,
      isMandatory: true,
      status: { $in: ['Open', 'Under Review'] },
    })
      .populate('studentId', 'fullName studentId')
      .populate({ path: 'examId1', select: 'courseId', populate: { path: 'courseId', select: 'code' } })
      .populate({ path: 'examId2', select: 'courseId', populate: { path: 'courseId', select: 'code' } })
      .lean();

    if (unresolvedMandatory.length > 0) {
      return res.status(409).json({
        message: `Cannot publish ${period.name}: ${unresolvedMandatory.length} unresolved mandatory conflict(s) remain. Resolve them or record an authorized override first.`,
        unresolvedCount: unresolvedMandatory.length,
        conflicts: unresolvedMandatory.slice(0, 10).map((c) => ({
          id: idOf(c),
          student: c.studentId ? `${c.studentId.fullName} (${c.studentId.studentId})` : 'Student',
          courses: [c.examId1?.courseId?.code, c.examId2?.courseId?.code].filter(Boolean),
          status: c.status,
          conflictType: c.conflictType,
        })),
      });
    }

    const activeEvents = await ExamEvent.find({ periodId: period._id, status: { $ne: 'Cancelled' } })
      .populate('courseId', 'code name')
      .populate('roomId', 'roomCode building')
      .sort({ examDate: 1, startTime: 1 })
      .lean();

    if (activeEvents.length === 0) {
      return res.status(400).json({ message: 'Add at least one exam event before publishing this exam period.' });
    }

    const enrollmentsByStudent = await loadTermEnrollments(period.termId);
    const snapshotEvents = activeEvents.map((ev) => ({
      examId: ev._id,
      courseId: ev.courseId?._id ?? ev.courseId ?? null,
      courseCode: ev.courseId?.code || 'COURSE',
      courseName: ev.courseId?.name || '',
      examType: ev.examType,
      sectionLabel: ev.sectionLabel || 'All enrolled',
      cohortFilter: {
        studyGroup: ev.cohortFilter?.studyGroup ?? null,
        groupNumber: ev.cohortFilter?.groupNumber ?? null,
        semester: ev.cohortFilter?.semester ?? null,
      },
      examDate: ev.examDate,
      startTime: ev.startTime,
      endTime: ev.endTime,
      roomCode: ev.roomId?.roomCode || ev.roomCode || 'TBA',
      roomBuilding: ev.roomId?.building || '',
      enrolledCount: getStudentsForExam(ev, enrollmentsByStudent).length,
    }));

    const overriddenCount = await ExamConflict.countDocuments({
      periodId: period._id,
      status: 'Overridden',
    });

    const nextVersion = (period.publishedVersion || 0) + 1;
    const changeSummary = String(req.body?.changeSummary || '').trim() || `Published schedule version ${nextVersion}`;

    const versionDoc = await ExamScheduleVersion.create({
      periodId: period._id,
      versionNumber: nextVersion,
      publishedAt: new Date(),
      publishedBy: actor._id,
      changeSummary,
      openOverridesCount: overriddenCount,
      snapshotEvents,
    });

    await ExamEvent.updateMany(
      { periodId: period._id, status: { $ne: 'Cancelled' } },
      { $set: { status: 'Published' } }
    );

    period.status = 'Published';
    period.publishedVersion = nextVersion;
    period.publishedAt = versionDoc.publishedAt;
    period.publishedBy = actor._id;
    await period.save();

    await recordExamAudit({
      periodId: period._id,
      actor,
      action: 'SCHEDULE_PUBLISHED',
      details: {
        versionNumber: nextVersion,
        eventsCount: snapshotEvents.length,
        openOverridesCount: overriddenCount,
        changeSummary,
      },
    });

    // FR-08: Notify all enrolled students, their advisors, and coordinators.
    const affectedStudents = new Map();
    for (const ev of activeEvents) {
      for (const student of getStudentsForExam(ev, enrollmentsByStudent)) {
        affectedStudents.set(idOf(student), student);
      }
    }
    const emails = [...affectedStudents.values()].map((s) => s.email.toLowerCase());
    const studentUsers = await User.find({ email: { $in: emails }, isActive: true }).select('_id email').lean();
    const studentUserIds = studentUsers.map((u) => u._id);
    const advisorIds = [...affectedStudents.values()].map((s) => s.assignedAdvisor).filter(Boolean);

    if (studentUserIds.length > 0) {
      await notifyMany(studentUserIds, {
        type: 'schedule',
        title: `Exam timetable published (${period.name})`,
        message: `Version ${nextVersion} of the ${period.name} timetable has been published. Open My Exam Timetable to review your dates and rooms.`,
        link: '/exam-timetable',
      });
    }
    if (advisorIds.length > 0) {
      await notifyMany(advisorIds, {
        type: 'info',
        title: `Exam timetable v${nextVersion} published`,
        message: `${period.name} has been published for your assigned students.`,
        link: '/students',
      });
    }
    await notifyRole('Coordinator', {
      type: 'success',
      title: `Published ${period.name} (v${nextVersion})`,
      message: `${snapshotEvents.length} exam event(s) published with ${overriddenCount} recorded override(s).`,
      link: '/exam-conflicts',
    });

    const populated = await ExamPeriod.findById(period._id).populate('termId', 'academicYear season').lean();
    res.status(200).json({
      period: formatPeriod(populated),
      version: {
        id: idOf(versionDoc),
        versionNumber: versionDoc.versionNumber,
        publishedAt: versionDoc.publishedAt,
        changeSummary: versionDoc.changeSummary,
        openOverridesCount: versionDoc.openOverridesCount,
        eventsCount: versionDoc.snapshotEvents.length,
      },
      scanSummary: scanResult.summary,
    });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Could not publish exam period.' });
  }
};

exports.listVersions = async (req, res) => {
  try {
    const versions = await ExamScheduleVersion.find({ periodId: req.params.id })
      .populate('publishedBy', 'fullName email role')
      .sort({ versionNumber: -1 })
      .lean();
    res.status(200).json({
      versions: versions.map((v) => ({
        id: idOf(v),
        versionNumber: v.versionNumber,
        publishedAt: v.publishedAt,
        publishedBy: v.publishedBy
          ? { id: idOf(v.publishedBy), fullName: v.publishedBy.fullName, email: v.publishedBy.email }
          : null,
        changeSummary: v.changeSummary,
        openOverridesCount: v.openOverridesCount,
        snapshotEvents: v.snapshotEvents,
      })),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load schedule versions.', error: err.message });
  }
};

exports.listRooms = async (req, res) => {
  try {
    const rooms = await ExamRoom.find({}).sort({ roomCode: 1 }).lean();
    res.status(200).json({
      rooms: rooms.map((r) => ({
        id: idOf(r),
        roomCode: r.roomCode,
        building: r.building,
        capacity: r.capacity,
        status: r.status,
        notes: r.notes,
      })),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load exam rooms.', error: err.message });
  }
};

exports.createRoom = async (req, res) => {
  try {
    const { roomCode, building, capacity, status = 'Available', notes = '' } = req.body || {};
    if (!roomCode || !building) {
      return res.status(400).json({ message: 'Room code and building are required.' });
    }
    const room = await ExamRoom.create({
      roomCode: String(roomCode).trim(),
      building: String(building).trim(),
      capacity: Number(capacity),
      status,
      notes: String(notes || '').trim(),
    });
    res.status(201).json({
      room: {
        id: idOf(room),
        roomCode: room.roomCode,
        building: room.building,
        capacity: room.capacity,
        status: room.status,
        notes: room.notes,
      },
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'A room with that code already exists.' });
    }
    res.status(err.status || 400).json({ message: err.message || 'Could not create exam room.' });
  }
};

exports.updateRoom = async (req, res) => {
  try {
    const room = await ExamRoom.findById(req.params.id);
    if (!room) return res.status(404).json({ message: 'Exam room not found.' });
    const { building, capacity, status, notes } = req.body || {};
    if (building !== undefined) room.building = String(building).trim();
    if (capacity !== undefined) room.capacity = Number(capacity);
    if (status !== undefined) room.status = status;
    if (notes !== undefined) room.notes = String(notes).trim();
    await room.save();
    res.status(200).json({
      room: {
        id: idOf(room),
        roomCode: room.roomCode,
        building: room.building,
        capacity: room.capacity,
        status: room.status,
        notes: room.notes,
      },
    });
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Could not update exam room.' });
  }
};

exports.listAuditEvents = async (req, res) => {
  try {
    const filter = {};
    if (req.query.periodId && mongoose.isValidObjectId(req.query.periodId)) {
      filter.periodId = req.query.periodId;
    }
    if (req.query.action) {
      filter.action = String(req.query.action).trim();
    }
    const events = await ExamAuditEvent.find(filter).sort({ timestamp: -1 }).limit(200).lean();
    res.status(200).json({
      events: events.map((ev) => ({
        id: idOf(ev),
        periodId: ev.periodId ? idOf(ev.periodId) : null,
        examId: ev.examId ? idOf(ev.examId) : null,
        conflictId: ev.conflictId ? idOf(ev.conflictId) : null,
        actorName: ev.actorName,
        actorRole: ev.actorRole,
        action: ev.action,
        details: ev.details,
        timestamp: ev.timestamp,
      })),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load audit history.', error: err.message });
  }
};
