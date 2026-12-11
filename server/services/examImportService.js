const Course = require('../models/Course');
const ExamPeriod = require('../models/ExamPeriod');
const ExamEvent = require('../models/ExamEvent');
const ExamRoom = require('../models/ExamRoom');
const ExamInvigilatorAssignment = require('../models/ExamInvigilatorAssignment');
const User = require('../models/User');
const { EXAM_TYPES } = require('../models/ExamPeriod');
const { parseCsv } = require('../utils/csv');
const { recordExamAudit } = require('./examAuditService');
const { loadTermEnrollments, getStudentsForExam, idOf } = require('./examEnrollmentService');
const { isValidIsoDate, isValidTime, toMinutes, examIntervalsOverlap } = require('./examTimeUtils');

const { normalizeCode } = Course;

class ExamImportError extends Error {
  constructor(message, errors = [], status = 422) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

const COLUMNS = [
  { field: 'courseCode', label: 'Course code', required: true, aliases: ['coursecode', 'code', 'course'] },
  { field: 'examDate', label: 'Exam date', required: true, aliases: ['examdate', 'date'] },
  { field: 'startTime', label: 'Start time', required: true, aliases: ['starttime', 'start'] },
  { field: 'endTime', label: 'End time', required: true, aliases: ['endtime', 'end'] },
  { field: 'roomCode', label: 'Room', required: false, aliases: ['roomcode', 'room', 'roomid', 'location'] },
  { field: 'examType', label: 'Exam type', required: false, aliases: ['examtype', 'type'] },
  { field: 'studyGroup', label: 'Study group', required: false, aliases: ['studygroup', 'cohort', 'section'] },
  { field: 'groupNumber', label: 'Group number', required: false, aliases: ['groupnumber', 'group'] },
  { field: 'semester', label: 'Semester', required: false, aliases: ['semester'] },
  { field: 'invigilatorEmails', label: 'Invigilators', required: false, aliases: ['invigilatoremails', 'invigilators', 'invigilator'] },
  { field: 'lockedDate', label: 'Locked date', required: false, aliases: ['lockeddate'] },
  { field: 'lockedTime', label: 'Locked time', required: false, aliases: ['lockedtime'] },
  { field: 'lockedRoom', label: 'Locked room', required: false, aliases: ['lockedroom'] },
];

const headerKey = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');

const parseBool = (value) => {
  if (!value) return false;
  const v = String(value).trim().toLowerCase();
  if (['true', 'yes', '1'].includes(v)) return true;
  if (['false', 'no', '0'].includes(v)) return false;
  return null;
};

const readHeader = (header) => {
  const columnIndex = {};
  const problems = [];

  header.fields.forEach((cell, index) => {
    const key = headerKey(cell);
    if (!key) return;
    const col = COLUMNS.find((c) => c.aliases.includes(key));
    if (!col) {
      problems.push(`"${cell.trim()}" is not a known exam import column.`);
    } else if (col.field in columnIndex) {
      problems.push(`The ${col.label} column appears more than once.`);
    } else {
      columnIndex[col.field] = index;
    }
  });

  const missing = COLUMNS.filter((col) => col.required && !(col.field in columnIndex));
  if (missing.length > 0) {
    problems.unshift(`Missing required column${missing.length > 1 ? 's' : ''}: ${missing.map((c) => c.label).join(', ')}.`);
  }
  return { columnIndex, problems };
};

const cohortSignature = ({ courseId, examType, studyGroup, groupNumber, semester }) =>
  [
    String(courseId),
    examType,
    (studyGroup || '').trim().toLowerCase(),
    groupNumber == null ? '' : String(groupNumber),
    semester == null ? '' : String(semester),
  ].join('|');

/**
 * Validates and imports exam events from CSV text into an ExamPeriod.
 * Refuses the entire batch with per-row errors if any row is invalid.
 */
async function importExamEvents({ periodId, csvText, actor }) {
  const period = await ExamPeriod.findById(periodId);
  if (!period) {
    const err = new Error('Exam period not found.');
    err.status = 404;
    throw err;
  }

  if (typeof csvText !== 'string' || !csvText.trim()) {
    throw new ExamImportError('Select a CSV file before importing.', [{ row: null, code: null, messages: ['No CSV content provided.'] }], 400);
  }

  const records = parseCsv(csvText).filter((record) => record.fields.some((cell) => cell.trim() !== ''));
  if (records.length === 0) {
    throw new ExamImportError('The CSV file is empty.', [{ row: null, code: null, messages: ['The CSV file is empty.'] }]);
  }

  const [header, ...dataRows] = records;
  const { columnIndex, problems } = readHeader(header);
  if (problems.length > 0) {
    throw new ExamImportError(problems[0], [{ row: header.line, code: null, messages: problems }]);
  }
  if (dataRows.length === 0) {
    throw new ExamImportError('Add at least one exam row below the header.', [{ row: null, code: null, messages: ['No exam rows found.'] }]);
  }

  const [courses, rooms, staffUsers, existingEvents, enrollmentsByStudent] = await Promise.all([
    Course.find({ isActive: true }).select('_id code name').lean(),
    ExamRoom.find({}).lean(),
    User.find({ role: { $in: ['Advisor', 'Coordinator'] }, isActive: true }).select('_id email fullName').lean(),
    ExamEvent.find({ periodId: period._id, status: { $ne: 'Cancelled' } }).lean(),
    loadTermEnrollments(period.termId),
  ]);

  const courseByCode = new Map(courses.map((c) => [c.code.toLowerCase(), c]));
  const roomByCode = new Map(rooms.map((r) => [r.roomCode.toLowerCase(), r]));
  const staffByEmail = new Map(staffUsers.map((u) => [u.email.toLowerCase(), u]));
  const existingCohortKeys = new Set(
    existingEvents.map((ev) =>
      cohortSignature({
        courseId: ev.courseId,
        examType: ev.examType,
        studyGroup: ev.cohortFilter?.studyGroup,
        groupNumber: ev.cohortFilter?.groupNumber,
        semester: ev.cohortFilter?.semester,
      })
    )
  );

  const rowErrors = [];
  const preparedRows = [];
  const seenCohortKeys = new Set();

  for (const record of dataRows) {
    const messages = [];
    const cell = (field) => (field in columnIndex ? (record.fields[columnIndex[field]] ?? '').trim() : '');

    const rawCode = cell('courseCode');
    const normalized = rawCode ? normalizeCode(rawCode) : '';
    const course = normalized ? courseByCode.get(normalized.toLowerCase()) : null;
    if (!rawCode) {
      messages.push('Course code is required.');
    } else if (!course) {
      messages.push(`Course "${rawCode}" was not found in the active catalogue.`);
    }

    const examDate = cell('examDate');
    if (!examDate || !isValidIsoDate(examDate)) {
      messages.push('Exam date must use YYYY-MM-DD format.');
    } else if (examDate < period.startDate || examDate > period.endDate) {
      messages.push(`Exam date ${examDate} falls outside period range (${period.startDate} to ${period.endDate}).`);
    }

    const startTime = cell('startTime');
    const endTime = cell('endTime');
    if (!isValidTime(startTime)) messages.push('Start time must use HH:mm format.');
    if (!isValidTime(endTime)) messages.push('End time must use HH:mm format.');
    if (isValidTime(startTime) && isValidTime(endTime) && toMinutes(endTime) <= toMinutes(startTime)) {
      messages.push('End time must be after start time.');
    }

    const rawExamType = cell('examType');
    const matchedExamType = rawExamType
      ? EXAM_TYPES.find((t) => t.toLowerCase() === rawExamType.toLowerCase())
      : period.examType;
    if (rawExamType && !matchedExamType) {
      messages.push(`Exam type "${rawExamType}" must be one of: ${EXAM_TYPES.join(', ')}.`);
    }

    const studyGroup = cell('studyGroup') || null;
    const rawGroupNumber = cell('groupNumber');
    let groupNumber = null;
    if (rawGroupNumber) {
      const n = Number(rawGroupNumber);
      if (!Number.isInteger(n) || n < 1) messages.push('Group number must be a positive whole number.');
      else groupNumber = n;
    }
    const rawSemester = cell('semester');
    let semester = null;
    if (rawSemester) {
      const s = Number(rawSemester);
      if (!Number.isInteger(s) || s < 1 || s > 10) messages.push('Semester must be between 1 and 10.');
      else semester = s;
    }

    const roomCodeInput = cell('roomCode');
    let roomDoc = null;
    if (roomCodeInput) {
      roomDoc = roomByCode.get(roomCodeInput.toLowerCase()) ?? null;
      if (roomDoc && roomDoc.status !== 'Available') {
        messages.push(`Room ${roomDoc.roomCode} is marked ${roomDoc.status}.`);
      }
    }

    const rawInvig = cell('invigilatorEmails');
    const invigilatorIds = [];
    if (rawInvig) {
      const emails = rawInvig.split(';').map((s) => s.trim().toLowerCase()).filter(Boolean);
      for (const email of emails) {
        const staff = staffByEmail.get(email);
        if (!staff) messages.push(`Invigilator "${email}" was not found among active Advisors/Coordinators.`);
        else invigilatorIds.push(staff._id);
      }
    }

    const lockedDate = parseBool(cell('lockedDate'));
    const lockedTime = parseBool(cell('lockedTime'));
    const lockedRoom = parseBool(cell('lockedRoom'));
    if (lockedDate === null || lockedTime === null || lockedRoom === null) {
      messages.push('Lock columns must be true/false or yes/no.');
    }

    if (course && matchedExamType) {
      const sig = cohortSignature({
        courseId: course._id,
        examType: matchedExamType,
        studyGroup,
        groupNumber,
        semester,
      });
      if (seenCohortKeys.has(sig)) {
        messages.push(`Duplicate exam event in CSV for ${course.code} (${matchedExamType}).`);
      } else if (existingCohortKeys.has(sig)) {
        messages.push(`An exam for ${course.code} (${matchedExamType}) already exists in this period.`);
      } else {
        seenCohortKeys.add(sig);
      }
    }

    if (course && roomDoc && isValidIsoDate(examDate) && isValidTime(startTime) && isValidTime(endTime) && toMinutes(endTime) > toMinutes(startTime)) {
      const candidateEvent = {
        courseId: course._id,
        cohortFilter: { studyGroup, groupNumber, semester },
        examDate,
        startTime,
        endTime,
        roomId: roomDoc._id,
        roomCode: roomDoc.roomCode,
        status: 'Scheduled',
      };
      const enrolledCount = getStudentsForExam(candidateEvent, enrollmentsByStudent).length;
      if (enrolledCount > roomDoc.capacity) {
        messages.push(`Room ${roomDoc.roomCode} capacity (${roomDoc.capacity}) is below enrolled count (${enrolledCount}).`);
      }

      const clashExisting = existingEvents.find(
        (ev) =>
          (idOf(ev.roomId) === idOf(roomDoc._id) || ev.roomCode.toLowerCase() === roomDoc.roomCode.toLowerCase()) &&
          examIntervalsOverlap(candidateEvent, ev)
      );
      if (clashExisting) {
        messages.push(`Room ${roomDoc.roomCode} is already booked on ${examDate} (${clashExisting.startTime}-${clashExisting.endTime}).`);
      }

      const clashInFile = preparedRows.find(
        (prev) =>
          prev.roomCode &&
          prev.roomCode.toLowerCase() === roomDoc.roomCode.toLowerCase() &&
          examIntervalsOverlap(candidateEvent, prev)
      );
      if (clashInFile) {
        messages.push(`Room ${roomDoc.roomCode} conflicts with row ${clashInFile._line} in the same file.`);
      }
    }

    if (messages.length > 0) {
      rowErrors.push({ row: record.line, code: rawCode || null, messages });
    } else {
      preparedRows.push({
        _line: record.line,
        _invigilatorIds: [...new Set(invigilatorIds.map(String))],
        periodId: period._id,
        termId: period.termId,
        courseId: course._id,
        cohortFilter: { studyGroup, groupNumber, semester },
        examDate,
        startTime,
        endTime,
        durationMinutes: toMinutes(endTime) - toMinutes(startTime),
        roomId: roomDoc?._id ?? null,
        roomCode: roomDoc ? roomDoc.roomCode : roomCodeInput,
        examType: matchedExamType,
        fixedConstraints: {
          lockedDate: Boolean(lockedDate),
          lockedTime: Boolean(lockedTime),
          lockedRoom: Boolean(lockedRoom),
        },
        status: 'Scheduled',
        version: 1,
        createdBy: actor?._id || actor?.userId || null,
      });
    }
  }

  if (rowErrors.length > 0) {
    throw new ExamImportError(
      `Import stopped because ${rowErrors.length} row${rowErrors.length === 1 ? '' : 's'} failed validation.`,
      rowErrors,
      422
    );
  }

  const createdEvents = await ExamEvent.insertMany(
    preparedRows.map(({ _line, _invigilatorIds, ...doc }) => doc)
  );

  const assignmentDocs = [];
  createdEvents.forEach((created, index) => {
    for (const staffId of preparedRows[index]._invigilatorIds) {
      assignmentDocs.push({
        examId: created._id,
        periodId: period._id,
        staffId,
        roleLabel: 'Invigilator',
        assignmentStatus: 'Assigned',
      });
    }
  });
  if (assignmentDocs.length > 0) {
    await ExamInvigilatorAssignment.insertMany(assignmentDocs);
  }

  if (actor) {
    await recordExamAudit({
      periodId: period._id,
      actor,
      action: 'EXAMS_IMPORTED',
      details: { importedCount: createdEvents.length },
    });
  }

  return {
    importedCount: createdEvents.length,
    events: createdEvents,
  };
}

module.exports = {
  importExamEvents,
  ExamImportError,
};
