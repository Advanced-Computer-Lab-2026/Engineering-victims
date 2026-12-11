// Internship Verification System demo seed: every stage present, idempotent,
// and the Final Review fixture can really be completed through the API.
jest.setTimeout(180000);
process.env.JWT_SECRET = 'internship-demo-seed-test';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.INTERNSHIP_STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'internship-seed-'));

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const express = require('express');
const http = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Student = require('../models/Student');
const Internship = require('../models/Internship');
const InternshipDocument = require('../models/InternshipDocument');
const InternshipHourLog = require('../models/InternshipHourLog');
const InternshipProgressReport = require('../models/InternshipProgressReport');
const InternshipReportShare = require('../models/InternshipReportShare');
const InternshipAuditEvent = require('../models/InternshipAuditEvent');
const { seedInternshipDemo, FIXTURES } = require('../config/internshipDemoSeed');

const app = express();
app.use(express.json());
app.use('/api/internships', require('../routes/internshipRoutes'));
app.use('/api/progress-reports', require('../routes/progressReportRoutes'));
const bearer = (user) => `Bearer ${jwt.sign({ userId: String(user._id), role: user.role }, process.env.JWT_SECRET)}`;

let mongo;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri(), { dbName: 'internship_seed_test' });
  const students = [
    ['Samy Elgedaily', 'samy.elgedaily', '64-12345', 'Normal Student'], ['Mariam Fouad', 'mariam.fouad', '64-12346', 'Normal Student'],
    ['Laila Hassan', 'laila.hassan', '64-20045', 'Advising Student'], ['Omar Nabil', 'omar.nabil', '64-20046', 'Advising Student'],
    ['Ahmed Sherif', 'ahmed.sherif', '64-30011', 'Advising Student'],
  ];
  await User.create([
    { fullName: 'Nour Coordinator', email: 'coordinator@guc.edu.eg', role: 'Coordinator', password: 'password123' },
    { fullName: 'Dr. Mona Adel', email: 'mona.adel@guc.edu.eg', role: 'Advisor', password: 'password123' },
    { fullName: 'Dr. Advisor', email: 'advisor@guc.edu.eg', role: 'Advisor', password: 'password123' },
    ...students.map(([fullName, handle]) => ({ fullName, email: `${handle}@student.guc.edu.eg`, role: 'Student', password: 'password123' })),
  ]);
  await Student.create(students.map(([fullName, handle, studentId, studentType]) => ({
    fullName, email: `${handle}@student.guc.edu.eg`, studentId, studentType, ...(studentType === 'Normal Student' ? { workflowStatus: 'Schedule Assigned' } : {}),
  })));
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
  fs.rmSync(process.env.INTERNSHIP_STORAGE_DIR, { recursive: true, force: true });
});

it('seeds one internship per lifecycle stage and replaces its own fixtures on re-run', async () => {
  const now = new Date('2026-12-11T10:00:00Z');
  await seedInternshipDemo({ now });
  const first = await InternshipDocument.countDocuments();
  const result = await seedInternshipDemo({ now });

  expect(result.internships).toBe(FIXTURES.length);
  expect(await InternshipDocument.countDocuments()).toBe(first);
  expect(fs.readdirSync(process.env.INTERNSHIP_STORAGE_DIR)).toHaveLength(first);
  const statuses = (await Internship.find().lean()).map((i) => i.status).sort();
  expect(statuses).toEqual(['Active', 'Changes Requested', 'Completed', 'Final Review', 'Submitted']);
  expect(await InternshipHourLog.countDocuments({ status: 'Submitted' })).toBeGreaterThan(0);
  expect(await InternshipReportShare.countDocuments()).toBe(1);
  expect(await InternshipAuditEvent.countDocuments()).toBeGreaterThan(20);
});

it('gives each role real work, and the Final Review fixture can be completed', async () => {
  const [coordinator, advisor, omar] = await Promise.all([
    User.findOne({ email: 'coordinator@guc.edu.eg' }), User.findOne({ email: 'advisor@guc.edu.eg' }), User.findOne({ email: 'omar.nabil@student.guc.edu.eg' }),
  ]);
  const completed = await Internship.findOne({ status: 'Completed' });
  const done = await http(app).get(`/api/internships/${completed._id}`).set('Authorization', bearer(coordinator)).expect(200);
  expect(done.body.completionChecks.every((c) => c.met)).toBe(true);

  const shared = await http(app).get('/api/progress-reports/shared-with-me').set('Authorization', bearer(omar)).expect(200);
  expect(shared.body.reports).toHaveLength(1);

  const final = await Internship.findOne({ status: 'Final Review' });
  const before = await http(app).get(`/api/internships/${final._id}`).set('Authorization', bearer(advisor)).expect(200);
  expect(before.body.completionChecks.filter((c) => !c.met).map((c) => c.key)).toEqual(['final-report', 'completion-document', 'recommendation']);

  const report = await InternshipProgressReport.findOne({ internship: final._id, kind: 'Final' });
  const letter = await InternshipDocument.findOne({ internship: final._id, documentType: 'Completion letter' });
  await http(app).post(`/api/progress-reports/${report._id}/review`).set('Authorization', bearer(advisor)).send({ decision: 'Approved' }).expect(200);
  await http(app).post(`/api/internships/${final._id}/documents/${letter._id}/review`).set('Authorization', bearer(advisor)).send({ decision: 'Accepted' }).expect(200);
  await http(app).post(`/api/internships/${final._id}/advisor-recommendation`).set('Authorization', bearer(advisor))
    .send({ recommendation: 'Recommend completion', comments: 'Hours and reports are consistent with the evidence.' }).expect(200);
  const decided = await http(app).post(`/api/internships/${final._id}/final-review`).set('Authorization', bearer(coordinator)).send({ decision: 'Completed' }).expect(200);
  expect(decided.body.internship.status).toBe('Completed');
});
