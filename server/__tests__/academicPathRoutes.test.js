/** AI Academic Path routes: who may call them. Database reads are stubbed. */
process.env.JWT_SECRET = 'test_secret';
delete process.env.GEMINI_API_KEY;

jest.mock('../services/academicHistoryService', () => ({
  ...jest.requireActual('../services/academicHistoryService'),
  buildAcademicHistory: jest.fn(),
}));

const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const Student = require('../models/Student');
const GraduationPlan = require('../models/GraduationPlan');
const CourseRecord = require('../models/CourseRecord');
const User = require('../models/User');
const { buildAcademicHistory } = require('../services/academicHistoryService');
const routes = require('../routes/academicPathRoutes');

const app = express();
app.use(express.json());
app.use('/api/academic-path', routes);

const oid = () => new mongoose.Types.ObjectId();
const tokenFor = (role) => `Bearer ${jwt.sign({ userId: String(oid()), role }, process.env.JWT_SECRET)}`;
const userQuery = (result) => ({ select: () => ({ lean: () => Promise.resolve(result) }) });

afterEach(() => jest.restoreAllMocks());

describe('GET /api/academic-path/me', () => {
  it('requires a session', async () => {
    await request(app).get('/api/academic-path/me').expect(401);
  });

  it.each(['Advisor', 'Coordinator', 'Administrator'])('is closed to a %s', async (role) => {
    await request(app).get('/api/academic-path/me').set('Authorization', tokenFor(role)).expect(403);
  });

  it.each(['Normal Student', 'Advising Student'])('returns routes and advice for a %s, without their name or email', async (studentType) => {
    const student = { _id: oid(), studentType, major: 'DMET', fullName: 'Secret Name', email: 'secret@student.guc.edu.eg' };
    jest.spyOn(User, 'findById').mockReturnValue(userQuery({ email: student.email }));
    jest.spyOn(Student, 'findOne').mockResolvedValue(student);
    jest.spyOn(GraduationPlan, 'exists').mockResolvedValue(null);
    jest.spyOn(CourseRecord, 'find').mockReturnValue({ populate: () => ({ lean: () => Promise.resolve([]) }) });
    buildAcademicHistory.mockResolvedValue({
      summary: { gpa: 1.9, completedHours: 90, currentHours: 0, remainingHours: 4 },
      remaining: [
        { id: 'A', code: 'DMET 901', name: 'Topic', creditHours: 4, recommendedSemester: 7, offeringSeasons: ['Winter', 'Spring'], isRetake: false, prerequisites: [] },
      ],
    });

    const res = await request(app).get('/api/academic-path/me').set('Authorization', tokenFor('Student')).expect(200);
    expect(res.body.routes).toHaveLength(4);
    expect(res.body.ai.status).toBe('disabled');
    expect(res.body.advice.headline).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toMatch(/Secret Name|secret@/);
  });

  it('allows a Normal Student to ask about their own path', async () => {
    const student = {
      _id: oid(),
      studentType: 'Normal Student',
      major: 'Computer Science',
      currentSemester: 5,
      academicStanding: 'Good Standing',
    };
    jest.spyOn(User, 'findById').mockReturnValue(userQuery({ email: 'normal@student.guc.edu.eg' }));
    jest.spyOn(Student, 'findOne').mockResolvedValue(student);
    jest.spyOn(GraduationPlan, 'exists').mockResolvedValue(null);
    jest.spyOn(CourseRecord, 'find').mockReturnValue({ populate: () => ({ lean: () => Promise.resolve([]) }) });
    buildAcademicHistory.mockResolvedValue({
      summary: { gpa: 2.4, completedHours: 90, currentHours: 0, remainingHours: 4 },
      remaining: [
        { id: 'A', code: 'CSEN 301', name: 'Topic', creditHours: 4, recommendedSemester: 5, offeringSeasons: ['Winter', 'Spring'], isRetake: false, prerequisites: [] },
      ],
    });

    const res = await request(app)
      .post('/api/academic-path/me/ask')
      .set('Authorization', tokenFor('Student'))
      .send({ question: 'What should I take next?' })
      .expect(200);
    expect(res.body.question).toBe('What should I take next?');
    expect(res.body.status).toBe('disabled');
  });

  it('allows 12 Summer hours per round once the student has an accepted graduation plan', async () => {
    const student = { _id: oid(), studentType: 'Advising Student', major: 'DMET' };
    jest.spyOn(User, 'findById').mockReturnValue(userQuery({ email: 'p@student.guc.edu.eg' }));
    jest.spyOn(Student, 'findOne').mockResolvedValue(student);
    const exists = jest.spyOn(GraduationPlan, 'exists').mockResolvedValue({ _id: oid() });
    jest.spyOn(CourseRecord, 'find').mockReturnValue({ populate: () => ({ lean: () => Promise.resolve([]) }) });
    buildAcademicHistory.mockResolvedValue({
      summary: { gpa: 1.9, completedHours: 90, currentHours: 0, remainingHours: 4 },
      remaining: [],
    });

    const res = await request(app).get('/api/academic-path/me').set('Authorization', tokenFor('Student')).expect(200);
    expect(exists).toHaveBeenCalledWith({ student: student._id, status: 'Accepted' });
    expect(res.body.summary.summerRoundLimit).toBe(12);
  });
});
