const mongoose = require('mongoose');
const Course = require('../models/Course');
const ExamPeriod = require('../models/ExamPeriod');
const ExamEvent = require('../models/ExamEvent');
const ExamRoom = require('../models/ExamRoom');
const ExamInvigilatorAssignment = require('../models/ExamInvigilatorAssignment');
const ExamConflict = require('../models/ExamConflict');
const Student = require('../models/Student');
const User = require('../models/User');
const { EXAM_TYPES } = ExamPeriod;
const { importExamEvents, ExamImportError } = require('../services/examImportService');
const { recordExamAudit } = require('../services/examAuditService');
const {
  loadTermEnrollments,
  getStudentsForExam,
  loadPeriodInvigilators,
  resolveStudentForUser,
  idOf,
} = require('../services/examEnrollmentService');
const { buildStudentExamTimetable } = require('../services/examTimetableService');
const { isValidIsoDate, isValidTime, toMinutes, examIntervalsOverlap } = require('../services/examTimeUtils');

const actorFromReq = async (req) => {
  const user = await User.findById(req.user.userId).select('fullName email role').lean();
  return user || { _id: req.user.userId, fullName: 'Staff User', email: '', role: req.user.role };
};

const formatExamEvent = (ev, enrolledCount = 0, invigilators = []) => ({
  id: idOf(ev),
  periodId: idOf(ev.periodId),
  termId: idOf(ev.termId),
  course: ev.courseId
    ? { id: idOf(ev.courseId), code: ev.courseId.code, name: ev.courseId.name, creditHours: ev.courseId.creditHours }
    : null,
  cohortFilter: ev.cohortFilter || { studyGroup: null, groupNumber: null, semester: null },
  sectionLabel: ev.sectionLabel || 'All enrolled',
  examDate: ev.examDate,
  startTime: ev.startTime,
  endTime: ev.endTime,
  durationMinutes: ev.durationMinutes,
  room: ev.roomId
    ? { id: idOf(ev.roomId), roomCode: ev.roomId.roomCode, building: ev.roomId.building, capacity: ev.roomId.capacity, status: ev.roomId.status }
    : null,
  roomCode: ev.roomId?.roomCode || ev.roomCode || '',
  examType: ev.examType,
  fixedConstraints: ev.fixedConstraints || { lockedDate: false, lockedTime: false, lockedRoom: false, notes: '' },
  status: ev.status,
  version: ev.version,
  enrolledCount,
  invigilators: invigilators.map((row) => ({
    id: idOf(row.staffId),
    fullName: row.staffId?.fullName || '',
    email: row.staffId?.email || '',
    roleLabel: row.roleLabel,
    assignmentStatus: row.assignmentStatus,
  })),
});

exports.listExams = async (req, res) => {
  try {
    const { periodId } = req.query;
    if (!mongoose.isValidObjectId(periodId)) {
      return res.status(400).json({ message: 'Provide a valid periodId query parameter.' });
    }
    const period = await ExamPeriod.findById(periodId).lean();
    if (!period) return res.status(404).json({ message: 'Exam period not found.' });

    const [events, enrollmentsByStudent, invigilatorsByExam] = await Promise.all([
      ExamEvent.find({ periodId: period._id })
        .populate('courseId', 'code name creditHours')
        .populate('roomId', 'roomCode building capacity status')
        .sort({ examDate: 1, startTime: 1 })
        .lean(),
      loadTermEnrollments(period.termId),
      loadPeriodInvigilators(period._id),
    ]);

    res.status(200).json({
      events: events.map((ev) =>
        formatExamEvent(
          ev,
          ev.status === 'Cancelled' ? 0 : getStudentsForExam(ev, enrollmentsByStudent).length,
          invigilatorsByExam.get(idOf(ev)) ?? []
        )
      ),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load exam events.', error: err.message });
  }
};

exports.createExam = async (req, res) => {
  try {
    const {
      periodId,
      courseId,
      examDate,
      startTime,
      endTime,
      roomId = null,
      roomCode = '',
      examType,
      cohortFilter = {},
      fixedConstraints = {},
      invigilatorIds = [],
    } = req.body || {};

    if (!mongoose.isValidObjectId(periodId) || !mongoose.isValidObjectId(courseId)) {
      return res.status(400).json({ message: 'Valid period and course are required.' });
    }
    const [period, course] = await Promise.all([
      ExamPeriod.findById(periodId),
      Course.findOne({ _id: courseId, isActive: true }).lean(),
    ]);
    if (!period) return res.status(404).json({ message: 'Exam period not found.' });
    if (!course) return res.status(404).json({ message: 'Course not found in active catalogue.' });

    if (!isValidIsoDate(examDate) || examDate < period.startDate || examDate > period.endDate) {
      return res.status(400).json({ message: `Exam date must be between ${period.startDate} and ${period.endDate}.` });
    }
    if (!isValidTime(startTime) || !isValidTime(endTime) || toMinutes(endTime) <= toMinutes(startTime)) {
      return res.status(400).json({ message: 'Provide valid start and end times (end time after start time).' });
    }

    const effectiveType = examType || period.examType;
    if (!EXAM_TYPES.includes(effectiveType)) {
      return res.status(400).json({ message: `Exam type must be one of: ${EXAM_TYPES.join(', ')}.` });
    }

    const normalizedCohort = {
      studyGroup: cohortFilter?.studyGroup ? String(cohortFilter.studyGroup).trim() : null,
      groupNumber: cohortFilter?.groupNumber != null && cohortFilter.groupNumber !== '' ? Number(cohortFilter.groupNumber) : null,
      semester: cohortFilter?.semester != null && cohortFilter.semester !== '' ? Number(cohortFilter.semester) : null,
    };

    const existingEvents = await ExamEvent.find({
      periodId: period._id,
      status: { $ne: 'Cancelled' },
    }).populate('courseId', 'code').lean();

    const duplicate = existingEvents.find(
      (ev) =>
        idOf(ev.courseId) === String(course._id) &&
        ev.examType === effectiveType &&
        (ev.cohortFilter?.studyGroup || null) === normalizedCohort.studyGroup &&
        (ev.cohortFilter?.groupNumber ?? null) === normalizedCohort.groupNumber &&
        (ev.cohortFilter?.semester ?? null) === normalizedCohort.semester
    );
    if (duplicate) {
      return res.status(409).json({
        message: `An active ${effectiveType} exam for ${course.code} (${duplicate.sectionLabel}) already exists in this period.`,
      });
    }

    let roomDoc = null;
    let effectiveRoomCode = String(roomCode || '').trim();
    if (roomId) {
      if (!mongoose.isValidObjectId(roomId)) return res.status(400).json({ message: 'Invalid room ID.' });
      roomDoc = await ExamRoom.findById(roomId).lean();
      if (!roomDoc) return res.status(404).json({ message: 'Exam room not found.' });
      effectiveRoomCode = roomDoc.roomCode;
    } else if (effectiveRoomCode) {
      roomDoc = await ExamRoom.findOne({ roomCode: effectiveRoomCode })
        .collation({ locale: 'en', strength: 2 })
        .lean();
      if (roomDoc) effectiveRoomCode = roomDoc.roomCode;
    }

    const enrollmentsByStudent = await loadTermEnrollments(period.termId);
    const candidate = {
      courseId: course._id,
      cohortFilter: normalizedCohort,
      examDate,
      startTime,
      endTime,
      roomId: roomDoc?._id ?? null,
      roomCode: effectiveRoomCode,
      status: 'Scheduled',
    };
    const enrolledStudents = getStudentsForExam(candidate, enrollmentsByStudent);

    if (roomDoc) {
      if (roomDoc.status !== 'Available') {
        return res.status(409).json({ message: `Room ${roomDoc.roomCode} is currently ${roomDoc.status}.` });
      }
      if (enrolledStudents.length > roomDoc.capacity) {
        return res.status(409).json({
          message: `Room ${roomDoc.roomCode} capacity (${roomDoc.capacity}) is smaller than enrolled students (${enrolledStudents.length}).`,
        });
      }
    }

    if (effectiveRoomCode) {
      const roomClash = existingEvents.find(
        (ev) =>
          ((roomDoc && idOf(ev.roomId) === idOf(roomDoc._id)) ||
            (ev.roomCode && ev.roomCode.toLowerCase() === effectiveRoomCode.toLowerCase())) &&
          examIntervalsOverlap(candidate, ev)
      );
      if (roomClash) {
        return res.status(409).json({
          message: `Room ${effectiveRoomCode} is already occupied by ${roomClash.courseId?.code || 'another exam'} on ${examDate} (${roomClash.startTime}-${roomClash.endTime}).`,
        });
      }
    }

    const actor = await actorFromReq(req);
    const created = await ExamEvent.create({
      periodId: period._id,
      termId: period.termId,
      courseId: course._id,
      cohortFilter: normalizedCohort,
      examDate,
      startTime,
      endTime,
      durationMinutes: toMinutes(endTime) - toMinutes(startTime),
      roomId: roomDoc?._id ?? null,
      roomCode: effectiveRoomCode,
      examType: effectiveType,
      fixedConstraints: {
        lockedDate: Boolean(fixedConstraints?.lockedDate),
        lockedTime: Boolean(fixedConstraints?.lockedTime),
        lockedRoom: Boolean(fixedConstraints?.lockedRoom),
        notes: String(fixedConstraints?.notes || '').trim(),
      },
      status: 'Scheduled',
      version: 1,
      createdBy: actor._id,
    });

    const uniqueStaff = [...new Set((Array.isArray(invigilatorIds) ? invigilatorIds : []).filter((id) => mongoose.isValidObjectId(id)).map(String))];
    if (uniqueStaff.length > 0) {
      await ExamInvigilatorAssignment.insertMany(
        uniqueStaff.map((staffId) => ({
          examId: created._id,
          periodId: period._id,
          staffId,
          roleLabel: 'Invigilator',
          assignmentStatus: 'Assigned',
        }))
      );
    }

    await recordExamAudit({
      periodId: period._id,
      examId: created._id,
      actor,
      action: 'EXAM_CREATED',
      details: { courseCode: course.code, examDate, startTime, endTime, roomCode: effectiveRoomCode },
    });

    const populated = await ExamEvent.findById(created._id)
      .populate('courseId', 'code name creditHours')
      .populate('roomId', 'roomCode building capacity status')
      .lean();
    const invigMap = await loadPeriodInvigilators(period._id);

    res.status(201).json({
      event: formatExamEvent(populated, enrolledStudents.length, invigMap.get(idOf(populated)) ?? []),
    });
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Could not create exam event.' });
  }
};

exports.updateExam = async (req, res) => {
  try {
    const exam = await ExamEvent.findById(req.params.id).populate('courseId', 'code name creditHours');
    if (!exam) return res.status(404).json({ message: 'Exam event not found.' });
    const period = await ExamPeriod.findById(exam.periodId).lean();
    if (!period) return res.status(404).json({ message: 'Exam period not found.' });

    const { examDate, startTime, endTime, roomId, roomCode, fixedConstraints, invigilatorIds, status } = req.body || {};

    if (examDate !== undefined) {
      if (!isValidIsoDate(examDate) || examDate < period.startDate || examDate > period.endDate) {
        return res.status(400).json({ message: `Exam date must be between ${period.startDate} and ${period.endDate}.` });
      }
      exam.examDate = examDate;
    }
    if (startTime !== undefined) exam.startTime = startTime;
    if (endTime !== undefined) exam.endTime = endTime;
    if (!isValidTime(exam.startTime) || !isValidTime(exam.endTime) || toMinutes(exam.endTime) <= toMinutes(exam.startTime)) {
      return res.status(400).json({ message: 'End time must be after start time.' });
    }
    exam.durationMinutes = toMinutes(exam.endTime) - toMinutes(exam.startTime);

    let resolvedRoom = null;
    if (roomId !== undefined) {
      if (roomId === null || roomId === '') {
        exam.roomId = null;
        if (roomCode !== undefined) exam.roomCode = String(roomCode).trim();
      } else {
        resolvedRoom = await ExamRoom.findById(roomId).lean();
        if (!resolvedRoom) return res.status(404).json({ message: 'Exam room not found.' });
        exam.roomId = resolvedRoom._id;
        exam.roomCode = resolvedRoom.roomCode;
      }
    } else if (roomCode !== undefined) {
      const code = String(roomCode).trim();
      resolvedRoom = code
        ? await ExamRoom.findOne({ roomCode: code }).collation({ locale: 'en', strength: 2 }).lean()
        : null;
      exam.roomId = resolvedRoom?._id ?? null;
      exam.roomCode = resolvedRoom ? resolvedRoom.roomCode : code;
    }

    if (fixedConstraints !== undefined) {
      exam.fixedConstraints = {
        lockedDate: Boolean(fixedConstraints.lockedDate),
        lockedTime: Boolean(fixedConstraints.lockedTime),
        lockedRoom: Boolean(fixedConstraints.lockedRoom),
        notes: String(fixedConstraints.notes || '').trim(),
      };
    }

    if (status !== undefined) {
      exam.status = status;
    }

    // Check room capacity & room clash if room set and not cancelled.
    const enrollmentsByStudent = await loadTermEnrollments(period.termId);
    const enrolledCount = exam.status === 'Cancelled' ? 0 : getStudentsForExam(exam, enrollmentsByStudent).length;

    if (exam.status !== 'Cancelled' && exam.roomId) {
      const roomDoc = resolvedRoom || (await ExamRoom.findById(exam.roomId).lean());
      if (roomDoc) {
        if (roomDoc.status !== 'Available') {
          return res.status(409).json({ message: `Room ${roomDoc.roomCode} is marked ${roomDoc.status}.` });
        }
        if (enrolledCount > roomDoc.capacity) {
          return res.status(409).json({
            message: `Room ${roomDoc.roomCode} capacity (${roomDoc.capacity}) is below enrolled count (${enrolledCount}).`,
          });
        }
      }
    }

    if (exam.status !== 'Cancelled' && exam.roomCode) {
      const otherEvents = await ExamEvent.find({
        _id: { $ne: exam._id },
        periodId: period._id,
        status: { $ne: 'Cancelled' },
      }).populate('courseId', 'code').lean();

      const clash = otherEvents.find(
        (ev) =>
          ((exam.roomId && idOf(ev.roomId) === idOf(exam.roomId)) ||
            (ev.roomCode && ev.roomCode.toLowerCase() === exam.roomCode.toLowerCase())) &&
          examIntervalsOverlap(exam, ev)
      );
      if (clash) {
        return res.status(409).json({
          message: `Room ${exam.roomCode} is already occupied by ${clash.courseId?.code || 'another exam'} (${clash.startTime}-${clash.endTime}) on ${exam.examDate}.`,
        });
      }
    }

    exam.version = (exam.version || 1) + 1;
    await exam.save();

    if (Array.isArray(invigilatorIds)) {
      await ExamInvigilatorAssignment.deleteMany({ examId: exam._id });
      const uniqueStaff = [...new Set(invigilatorIds.filter((id) => mongoose.isValidObjectId(id)).map(String))];
      if (uniqueStaff.length > 0) {
        await ExamInvigilatorAssignment.insertMany(
          uniqueStaff.map((staffId) => ({
            examId: exam._id,
            periodId: period._id,
            staffId,
            roleLabel: 'Invigilator',
            assignmentStatus: 'Assigned',
          }))
        );
      }
    }

    const actor = await actorFromReq(req);
    await recordExamAudit({
      periodId: period._id,
      examId: exam._id,
      actor,
      action: 'EXAM_UPDATED',
      details: {
        courseCode: exam.courseId?.code,
        examDate: exam.examDate,
        startTime: exam.startTime,
        endTime: exam.endTime,
        roomCode: exam.roomCode,
        version: exam.version,
      },
    });

    const populated = await ExamEvent.findById(exam._id)
      .populate('courseId', 'code name creditHours')
      .populate('roomId', 'roomCode building capacity status')
      .lean();
    const invigMap = await loadPeriodInvigilators(period._id);

    res.status(200).json({
      event: formatExamEvent(populated, enrolledCount, invigMap.get(idOf(populated)) ?? []),
    });
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Could not update exam event.' });
  }
};

exports.deleteExam = async (req, res) => {
  try {
    const exam = await ExamEvent.findById(req.params.id).populate('courseId', 'code');
    if (!exam) return res.status(404).json({ message: 'Exam event not found.' });

    exam.status = 'Cancelled';
    exam.version = (exam.version || 1) + 1;
    await exam.save();

    const actor = await actorFromReq(req);
    await recordExamAudit({
      periodId: exam.periodId,
      examId: exam._id,
      actor,
      action: 'EXAM_CANCELLED',
      details: { courseCode: exam.courseId?.code, examDate: exam.examDate },
    });

    res.status(200).json({ message: 'Exam event cancelled.', id: idOf(exam) });
  } catch (err) {
    res.status(500).json({ message: 'Could not cancel exam event.', error: err.message });
  }
};

exports.importExams = async (req, res) => {
  try {
    const { periodId, csvText } = req.body || {};
    if (!mongoose.isValidObjectId(periodId)) {
      return res.status(400).json({ message: 'Select a valid exam period before importing.' });
    }
    const actor = await actorFromReq(req);
    const result = await importExamEvents({ periodId, csvText, actor });
    res.status(201).json({
      message: `Imported ${result.importedCount} exam event(s). Run a conflict scan to check student timetables.`,
      importedCount: result.importedCount,
    });
  } catch (err) {
    if (err instanceof ExamImportError) {
      return res.status(err.status).json({ message: err.message, errors: err.errors });
    }
    res.status(err.status || 400).json({ message: err.message || 'Could not import exam events.' });
  }
};

exports.getMyTimetable = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('email studentId').lean();
    const student = await resolveStudentForUser(user);
    if (!student) {
      return res.status(404).json({ message: 'No student directory record matches your account.' });
    }
    const result = await buildStudentExamTimetable({
      student,
      periodId: req.query.periodId || null,
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Could not load your exam timetable.' });
  }
};

exports.getAdvisorStudentExamStatus = async (req, res) => {
  try {
    const studentIdParam = req.params.id;
    const student = mongoose.isValidObjectId(studentIdParam)
      ? await Student.findById(studentIdParam).lean()
      : await Student.findOne({ studentId: studentIdParam }).lean();

    if (!student) {
      return res.status(404).json({ message: 'Student record not found.' });
    }

    if (req.user.role === 'Advisor' && String(student.assignedAdvisor) !== String(req.user.userId)) {
      return res.status(403).json({
        message: 'You may only view exam timetables and conflict status for students assigned to you.',
      });
    }

    const result = await buildStudentExamTimetable({
      student,
      periodId: req.query.periodId || null,
    });
    res.status(200).json({ ...result, readOnly: true });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Could not load student exam status.' });
  }
};

exports.getAdvisorOverview = async (req, res) => {
  try {
    const filter = req.user.role === 'Advisor' ? { assignedAdvisor: req.user.userId, isActive: true } : { isActive: true };
    const students = await Student.find(filter)
      .select('fullName studentId studentType major currentSemester studyGroup')
      .sort({ fullName: 1 })
      .lean();

    const period = req.query.periodId && mongoose.isValidObjectId(req.query.periodId)
      ? await ExamPeriod.findById(req.query.periodId).populate('termId', 'academicYear season').lean()
      : await ExamPeriod.findOne({ status: { $ne: 'Archived' } })
          .populate('termId', 'academicYear season')
          .sort({ startDate: -1 })
          .lean();

    if (!period || students.length === 0) {
      return res.status(200).json({
        period: period ? { id: idOf(period), name: period.name, status: period.status } : null,
        students: students.map((s) => ({
          id: idOf(s),
          fullName: s.fullName,
          studentId: s.studentId,
          major: s.major,
          currentSemester: s.currentSemester,
          openConflicts: 0,
          underReviewConflicts: 0,
          resolvedConflicts: 0,
          overriddenConflicts: 0,
        })),
      });
    }

    const conflicts = await ExamConflict.find({
      periodId: period._id,
      studentId: { $in: students.map((s) => s._id) },
    }).lean();

    const counts = new Map();
    for (const c of conflicts) {
      const key = idOf(c.studentId);
      const curr = counts.get(key) || { open: 0, review: 0, resolved: 0, overridden: 0 };
      if (c.status === 'Open') curr.open += 1;
      else if (c.status === 'Under Review') curr.review += 1;
      else if (c.status === 'Resolved') curr.resolved += 1;
      else if (c.status === 'Overridden') curr.overridden += 1;
      counts.set(key, curr);
    }

    res.status(200).json({
      period: {
        id: idOf(period),
        name: period.name,
        status: period.status,
        termLabel: period.termId ? `${period.termId.academicYear} ${period.termId.season}` : '',
      },
      students: students.map((s) => {
        const c = counts.get(idOf(s)) || { open: 0, review: 0, resolved: 0, overridden: 0 };
        return {
          id: idOf(s),
          fullName: s.fullName,
          studentId: s.studentId,
          studentType: s.studentType,
          major: s.major,
          currentSemester: s.currentSemester,
          openConflicts: c.open,
          underReviewConflicts: c.review,
          resolvedConflicts: c.resolved,
          overriddenConflicts: c.overridden,
        };
      }),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load assigned students exam status.', error: err.message });
  }
};
