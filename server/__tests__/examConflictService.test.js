const mongoose = require('mongoose');
const { evaluatePeriodConflicts } = require('../services/examConflictService');
const { loadTermEnrollments } = require('../services/examEnrollmentService');
const { revalidateProposedSlot } = require('../services/examResolutionService');
const StudentSchedule = require('../models/StudentSchedule');

const oid = () => new mongoose.Types.ObjectId();

const makeCourse = (code, name = `${code} course`) => ({ _id: oid(), code, name, isActive: true });

const makeExam = (course, examDate, startTime, endTime, extra = {}) => ({
  _id: oid(),
  courseId: course,
  examDate,
  startTime,
  endTime,
  durationMinutes: 120,
  status: 'Scheduled',
  cohortFilter: {},
  roomCode: 'H1',
  ...extra,
});

const enrollmentFor = (student, courses) => ({
  student,
  courses: new Map(courses.map((course) => [String(course._id), { course, groupNumbers: new Set([1]) }])),
});

const studentRecord = (id, fullName, extra = {}) => ({
  _id: id,
  fullName,
  studentId: `64-${String(fullName).slice(0, 3).toUpperCase()}`,
  studentType: 'Normal Student',
  isActive: true,
  ...extra,
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('evaluatePeriodConflicts (FR-03, FR-04)', () => {
  it('detects direct overlap, insufficient rest gap and the daily limit for one student', () => {
    const student = studentRecord(oid(), 'Samy');
    const examA = makeExam(makeCourse('CSEN 501'), '2026-12-21', '09:00', '11:00');
    const examB = makeExam(makeCourse('CSEN 503'), '2026-12-21', '09:30', '11:30');
    const examC = makeExam(makeCourse('MATH 501'), '2026-12-21', '11:30', '13:30');
    const enrollments = new Map([[String(student._id), enrollmentFor(student, [examA.courseId, examB.courseId, examC.courseId])]]);

    const result = evaluatePeriodConflicts({
      period: { policy: { minRestGapMinutes: 60, maxExamsPerDay: 2 } },
      exams: [examA, examB, examC],
      enrollmentsByStudent: enrollments,
    });

    const types = result.detectedConflicts.map((conflict) => conflict.conflictType);
    expect(types).toContain('DIRECT_OVERLAP');
    expect(types).toContain('INSUFFICIENT_GAP');
    expect(types).toContain('SAME_DAY_LIMIT');

    const overlap = result.detectedConflicts.find((conflict) => conflict.conflictType === 'DIRECT_OVERLAP');
    expect(overlap).toMatchObject({
      studentId: String(student._id),
      severity: 'High',
      isMandatory: true,
      overlapMinutes: 90,
    });

    const gap = result.detectedConflicts.find((conflict) => conflict.conflictType === 'INSUFFICIENT_GAP');
    expect(gap.severity).toBe('Medium');
    expect(gap.isMandatory).toBe(true);
    expect(gap.gapMinutes).toBeLessThan(60);

    const daily = result.detectedConflicts.find((conflict) => conflict.conflictType === 'SAME_DAY_LIMIT');
    expect(daily.isMandatory).toBe(false);
    expect(daily.examIds).toHaveLength(3);
    expect(result.stats.totalStudentsScanned).toBe(1);
  });

  it('does not apply gap or daily-limit rules when the period policy disables them', () => {
    const student = studentRecord(oid(), 'Laila');
    const examA = makeExam(makeCourse('CSEN 301'), '2026-12-22', '09:00', '11:00');
    const examB = makeExam(makeCourse('ELCT 301'), '2026-12-22', '11:30', '13:30');
    const enrollments = new Map([[String(student._id), enrollmentFor(student, [examA.courseId, examB.courseId])]]);

    const result = evaluatePeriodConflicts({
      period: { policy: { minRestGapMinutes: 0, maxExamsPerDay: null } },
      exams: [examA, examB],
      enrollmentsByStudent: enrollments,
    });

    expect(result.detectedConflicts).toEqual([]);
    expect(result.stats.totalEnrollmentsMatched).toBe(2);
  });

  it('adds room-capacity and unavailable-room warnings using enrolled counts', () => {
    const first = studentRecord(oid(), 'First');
    const second = studentRecord(oid(), 'Second');
    const room = { _id: oid(), roomCode: 'H9', building: 'Annex', capacity: 1, status: 'Maintenance' };
    const exam = makeExam(makeCourse('CSEN 701'), '2026-12-23', '09:00', '11:00', {
      roomId: room._id,
      roomCode: room.roomCode,
    });
    const enrollments = new Map([
      [String(first._id), enrollmentFor(first, [exam.courseId])],
      [String(second._id), enrollmentFor(second, [exam.courseId])],
    ]);

    const result = evaluatePeriodConflicts({
      period: { policy: {} },
      exams: [exam],
      enrollmentsByStudent: enrollments,
      roomsById: new Map([[String(room._id), room]]),
    });

    const warningTypes = result.operationalWarnings.map((warning) => warning.type);
    expect(warningTypes).toContain('ROOM_UNAVAILABLE');
    expect(warningTypes).toContain('ROOM_CAPACITY');
  });
});

describe('loadTermEnrollments (FR-02, Section 11)', () => {
  it('excludes inactive students and inactive courses while keeping group numbers', async () => {
    const course = makeCourse('CSEN 501');
    const active = studentRecord(oid(), 'Active');
    const inactive = studentRecord(oid(), 'Inactive', { isActive: false });
    const termId = oid();

    const slot = (studentId, courseDoc) => ({
      studentId,
      slotId: {
        groupNumber: 1,
        offeringId: {
          courseId: courseDoc,
        },
      },
    });

    const query = {
      populate: jest.fn(() => query),
      lean: jest.fn().mockResolvedValue([
        slot(active, course),
        slot(inactive, course),
        slot(active, { ...makeCourse('CSEN 503'), isActive: false }),
      ]),
    };
    const findSpy = jest.spyOn(StudentSchedule, 'find').mockReturnValue(query);

    const result = await loadTermEnrollments(termId);

    expect(findSpy).toHaveBeenCalledWith({
      termId,
      status: { $in: ['Active', 'Processed'] },
    });
    expect(result.size).toBe(1);
    const enrollment = result.get(String(active._id));
    expect(enrollment).toBeDefined();
    expect(enrollment.courses.size).toBe(1);
    expect(enrollment.courses.get(String(course._id)).groupNumbers.has(1)).toBe(true);
  });
});

describe('revalidateProposedSlot (FR-06, Section 8)', () => {
  it('rejects a slot that clashes for another student enrolled in the moved exam', () => {
    const studentA = studentRecord(oid(), 'Aya');
    const studentB = studentRecord(oid(), 'Bassem');
    const targetCourse = makeCourse('MATH 501');
    const otherCourse = makeCourse('CSEN 703');
    const targetExam = makeExam(targetCourse, '2026-12-21', '11:30', '13:30');
    const otherExam = makeExam(otherCourse, '2026-12-21', '09:00', '11:00');

    const enrollments = new Map([
      [String(studentA._id), enrollmentFor(studentA, [targetCourse])],
      [String(studentB._id), enrollmentFor(studentB, [targetCourse, otherCourse])],
    ]);

    const result = revalidateProposedSlot({
      period: { startDate: '2026-12-21', endDate: '2026-12-31', policy: { minRestGapMinutes: 0 } },
      targetExam,
      proposedDate: '2026-12-21',
      proposedStartTime: '09:00',
      proposedEndTime: '11:00',
      allPeriodExams: [targetExam, otherExam],
      enrollmentsByStudent: enrollments,
    });

    expect(result.valid).toBe(false);
    expect(result.affectedStudentsCount).toBeGreaterThan(0);
    expect(result.blockers.join(' ')).toMatch(/creates 1 student exam overlap/i);
    expect(result.blockers.join(' ')).toMatch(/Bassem/);
    expect(result.constraintResults.zeroNewStudentConflicts).toBe(false);
  });

  it('accepts a clash-free slot and preserves the exam duration and period bounds', () => {
    const student = studentRecord(oid(), 'Clear');
    const targetCourse = makeCourse('CSEN 301');
    const targetExam = makeExam(targetCourse, '2026-12-21', '09:00', '11:00');
    const enrollments = new Map([[String(student._id), enrollmentFor(student, [targetCourse])]]);

    const result = revalidateProposedSlot({
      period: { startDate: '2026-12-21', endDate: '2026-12-31', policy: { minRestGapMinutes: 60 } },
      targetExam,
      proposedDate: '2026-12-24',
      proposedStartTime: '09:00',
      proposedEndTime: '11:00',
      allPeriodExams: [targetExam],
      enrollmentsByStudent: enrollments,
    });

    expect(result.valid).toBe(true);
    expect(result.blockers).toEqual([]);
    expect(result.affectedStudentsCount).toBe(0);
    expect(result.constraintResults.insidePeriod).toBe(true);
    expect(result.constraintResults.durationPreserved).toBe(true);
  });
});
