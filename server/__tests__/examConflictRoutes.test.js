process.env.JWT_SECRET = 'test_secret';

jest.mock('../services/examConflictService', () => ({
  runConflictScan: jest.fn(),
  groupConflictsForCoordinator: jest.fn(),
  evaluatePeriodConflicts: jest.fn(),
  getStudentsForExam: jest.fn(),
}));

jest.mock('../services/examResolutionService', () => ({
  generateResolutionOptions: jest.fn(),
  revalidateProposedSlot: jest.fn(),
}));

jest.mock('../services/examAuditService', () => ({
  recordExamAudit: jest.fn().mockResolvedValue(null),
}));

jest.mock('../services/notificationService', () => ({
  notify: jest.fn().mockResolvedValue([]),
  notifyMany: jest.fn().mockResolvedValue([]),
  notifyRole: jest.fn().mockResolvedValue([]),
}));

const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const ExamConflict = require('../models/ExamConflict');
const ExamEvent = require('../models/ExamEvent');
const ExamPeriod = require('../models/ExamPeriod');
const Student = require('../models/Student');
const User = require('../models/User');
const { runConflictScan } = require('../services/examConflictService');
const examPeriodRoutes = require('../routes/examPeriodRoutes');
const examConflictRoutes = require('../routes/examConflictRoutes');
const examAuditAndAdvisorRoutes = require('../routes/examAuditAndAdvisorRoutes');

const app = express();
app.use(express.json());
app.use('/api/exam-periods', examPeriodRoutes);
app.use('/api/exam-conflicts', examConflictRoutes);
app.use('/api', examAuditAndAdvisorRoutes);

const oid = () => new mongoose.Types.ObjectId();
const tokenFor = (role, userId = oid()) =>
  `Bearer ${jwt.sign({ userId: String(userId), role }, process.env.JWT_SECRET)}`;

const fluentQuery = (result) => {
  const query = {
    select: jest.fn(() => query),
    populate: jest.fn(() => query),
    sort: jest.fn(() => query),
    lean: jest.fn(() => Promise.resolve(result)),
  };
  return query;
};

const conflictQuery = (rows) => fluentQuery(rows);
const eventQuery = (rows) => fluentQuery(rows);

afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('exam feature role scoping (FR-09, FR-11)', () => {
  it('keeps scan and publish Coordinator-only', async () => {
    const periodId = oid();

    await request(app).post(`/api/exam-periods/${periodId}/publish`).send({ changeSummary: 'Test' }).expect(401);
    await request(app)
      .post(`/api/exam-periods/${periodId}/publish`)
      .set('Authorization', tokenFor('Advisor'))
      .send({ changeSummary: 'Test' })
      .expect(403);
    await request(app)
      .post(`/api/exam-periods/${periodId}/publish`)
      .set('Authorization', tokenFor('Administrator'))
      .send({ changeSummary: 'Test' })
      .expect(403);
    await request(app)
      .post(`/api/exam-periods/${periodId}/conflict-scan`)
      .set('Authorization', tokenFor('Student'))
      .send({})
      .expect(403);
  });

  it('lets Administrators read conflicts but not override them', async () => {
    await request(app)
      .get('/api/exam-conflicts?periodId=not-an-id')
      .set('Authorization', tokenFor('Administrator'))
      .expect(400);

    await request(app)
      .post(`/api/exam-conflicts/${oid()}/override`)
      .set('Authorization', tokenFor('Administrator'))
      .send({ reason: 'Administrator cannot record this override.' })
      .expect(403);
  });

  it('lets a Coordinator reach validation, and keeps the override reason mandatory', async () => {
    const response = await request(app)
      .post(`/api/exam-conflicts/${oid()}/override`)
      .set('Authorization', tokenFor('Coordinator'))
      .send({ reason: 'x' })
      .expect(400);

    expect(response.body.message).toMatch(/at least 5 characters/i);
  });
});

describe('advisor exam overview (FR-09, FR-11)', () => {
  it('returns assigned students with live conflict counts instead of a 500', async () => {
    const advisorId = oid();
    const studentId = oid();
    const periodId = oid();
    const student = {
      _id: studentId,
      fullName: 'Laila Hassan',
      studentId: '64-20045',
      studentType: 'Advising Student',
      major: 'Computer Science',
      currentSemester: 6,
      studyGroup: 'A',
    };

    jest.spyOn(Student, 'find').mockReturnValue(fluentQuery([student]));
    jest.spyOn(ExamPeriod, 'findById').mockReturnValue(
      fluentQuery({
        _id: periodId,
        name: 'Winter Finals',
        status: 'Published',
        termId: { academicYear: '2026/2027', season: 'Winter' },
      })
    );
    jest.spyOn(ExamConflict, 'find').mockReturnValue(
      conflictQuery([
        { studentId, status: 'Open' },
        { studentId, status: 'Under Review' },
        { studentId, status: 'Overridden' },
        { studentId, status: 'Resolved' },
      ])
    );

    const response = await request(app)
      .get(`/api/advisor/exam-overview?periodId=${periodId}`)
      .set('Authorization', tokenFor('Advisor', advisorId))
      .expect(200);

    expect(Student.find).toHaveBeenCalledWith({ assignedAdvisor: String(advisorId), isActive: true });
    expect(response.body.period).toMatchObject({ id: String(periodId), status: 'Published' });
    expect(response.body.students).toHaveLength(1);
    expect(response.body.students[0]).toMatchObject({
      id: String(studentId),
      fullName: 'Laila Hassan',
      openConflicts: 1,
      underReviewConflicts: 1,
      resolvedConflicts: 1,
      overriddenConflicts: 1,
    });
  });
});

describe('publish blocks unresolved mandatory conflicts (FR-10)', () => {
  it('returns 409 with the unresolved count and blocking conflict sample', async () => {
    const periodId = oid();
    const coordinatorId = oid();
    const studentId = oid();
    runConflictScan.mockResolvedValue({ summary: { openConflicts: 1 } });
    jest.spyOn(User, 'findById').mockReturnValue(
      fluentQuery({ _id: coordinatorId, fullName: 'Nour Coordinator', email: 'coordinator@guc.edu.eg', role: 'Coordinator' })
    );
    jest.spyOn(ExamPeriod, 'findById').mockResolvedValue({ _id: periodId, name: 'Winter Finals' });
    jest.spyOn(ExamConflict, 'find').mockReturnValue(
      conflictQuery([
        {
          _id: oid(),
          studentId: { fullName: 'Samy Elgedaily', studentId: '64-12345' },
          examId1: { courseId: { code: 'CSEN 501' } },
          examId2: { courseId: { code: 'CSEN 503' } },
          status: 'Open',
          conflictType: 'DIRECT_OVERLAP',
        },
      ])
    );

    const response = await request(app)
      .post(`/api/exam-periods/${periodId}/publish`)
      .set('Authorization', tokenFor('Coordinator', coordinatorId))
      .send({ changeSummary: 'Publish the sitting' })
      .expect(409);

    expect(response.body.unresolvedCount).toBe(1);
    expect(response.body.message).toMatch(/unresolved mandatory conflict/i);
    expect(response.body.conflicts[0]).toMatchObject({
      student: 'Samy Elgedaily (64-12345)',
      courses: ['CSEN 501', 'CSEN 503'],
      status: 'Open',
      conflictType: 'DIRECT_OVERLAP',
    });
  });

  it('does not block when every remaining conflict is overridden', async () => {
    const periodId = oid();
    const coordinatorId = oid();
    runConflictScan.mockResolvedValue({ summary: { overriddenConflicts: 1 } });
    jest.spyOn(User, 'findById').mockReturnValue(
      fluentQuery({ _id: coordinatorId, fullName: 'Nour Coordinator', email: 'coordinator@guc.edu.eg', role: 'Coordinator' })
    );
    jest.spyOn(ExamPeriod, 'findById').mockResolvedValue({ _id: periodId, name: 'Winter Finals' });
    jest.spyOn(ExamConflict, 'find').mockReturnValue(conflictQuery([]));
    jest.spyOn(ExamEvent, 'find').mockReturnValue(eventQuery([]));

    const response = await request(app)
      .post(`/api/exam-periods/${periodId}/publish`)
      .set('Authorization', tokenFor('Coordinator', coordinatorId))
      .send({ changeSummary: 'Publish the sitting' })
      .expect(400);

    expect(response.body.message).toMatch(/at least one exam event/i);
    expect(response.body.unresolvedCount).toBeUndefined();
  });
});

describe('authorized override records an audit-ready conflict (FR-10)', () => {
  it('stores the justification, actor and timestamp', async () => {
    const conflictId = oid();
    const periodId = oid();
    const coordinatorId = oid();
    const conflict = {
      _id: conflictId,
      periodId,
      studentId: oid(),
      examIds: [oid(), oid()],
      conflictType: 'DIRECT_OVERLAP',
      status: 'Open',
      overrideReason: '',
      resolutionSummary: '',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const populated = {
      _id: conflictId,
      periodId,
      studentId: { _id: oid(), fullName: 'Samy Elgedaily', studentId: '64-12345', studentType: 'Normal Student' },
      examId1: {
        _id: conflict.examIds[0],
        courseId: { code: 'CSEN 501', name: 'Software Engineering' },
        examDate: '2026-12-21',
        startTime: '09:00',
        endTime: '11:00',
        roomCode: 'EXAM-H1',
        sectionLabel: 'All enrolled',
        fixedConstraints: {},
      },
      examId2: {
        _id: conflict.examIds[1],
        courseId: { code: 'CSEN 503', name: 'Distributed Systems' },
        examDate: '2026-12-21',
        startTime: '09:00',
        endTime: '11:00',
        roomCode: 'EXAM-H2',
        sectionLabel: 'All enrolled',
        fixedConstraints: {},
      },
      conflictType: 'DIRECT_OVERLAP',
      severity: 'High',
      isMandatory: true,
      status: 'Approved',
      description: 'Overlap.',
      overlapMinutes: 120,
      gapMinutes: null,
      overrideReason: 'Registrar approved a shared hall.',
      overriddenBy: { _id: coordinatorId, fullName: 'Nour Coordinator' },
      overriddenAt: new Date('2026-12-11T09:00:00.000Z'),
      detectedAt: new Date('2026-12-10T09:00:00.000Z'),
      resolutionSummary: 'Overridden by Nour Coordinator.',
    };

    jest.spyOn(User, 'findById').mockReturnValue(
      fluentQuery({ _id: coordinatorId, fullName: 'Nour Coordinator', email: 'coordinator@guc.edu.eg', role: 'Coordinator' })
    );
    jest
      .spyOn(ExamConflict, 'findById')
      .mockImplementationOnce(() => Promise.resolve(conflict))
      .mockImplementationOnce(() => fluentQuery({ ...populated, status: 'Overridden' }));
    jest.spyOn(ExamConflict, 'find').mockReturnValue(conflictQuery([{ ...conflict, status: 'Overridden' }]));
    jest.spyOn(ExamPeriod, 'updateOne').mockResolvedValue({ acknowledged: true });

    const response = await request(app)
      .post(`/api/exam-conflicts/${conflictId}/override`)
      .set('Authorization', tokenFor('Coordinator', coordinatorId))
      .send({ reason: '  Registrar approved a shared hall.  ' })
      .expect(200);

    expect(conflict.status).toBe('Overridden');
    expect(conflict.overrideReason).toBe('Registrar approved a shared hall.');
    expect(conflict.overriddenBy).toBe(coordinatorId);
    expect(conflict.overriddenAt).toBeInstanceOf(Date);
    expect(conflict.save).toHaveBeenCalled();
    expect(response.body.conflict.status).toBe('Overridden');
    expect(response.body.conflict.overrideReason).toBe('Registrar approved a shared hall.');
  });
});
