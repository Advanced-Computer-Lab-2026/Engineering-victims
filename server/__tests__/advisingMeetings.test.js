// Advisor and advising-student online meetings: a Google Meet link created
// through the organizer's Google account, or a pasted meeting link.
jest.setTimeout(180000);
process.env.JWT_SECRET = 'advising-meetings-test';
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const express = require('express');
const http = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Student = require('../models/Student');
const Notification = require('../models/Notification');
const AdvisingMeeting = require('../models/AdvisingMeeting');
const CalendarConnection = require('../models/CalendarConnection');
const google = require('../services/googleCalendarClient');

const app = express();
app.use(express.json());
app.use('/api/meetings', require('../routes/meetingRoutes'));

const bearer = (user) => `Bearer ${jwt.sign({ userId: String(user._id), role: user.role }, process.env.JWT_SECRET)}`;
const inHours = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
const MEET = 'https://meet.google.com/abc-defg-hij';

let mongo;
let advisor;
let otherAdvisor;
let coordinator;
let admin;
let studentUser;
let normalUser;
let mine;
let notMine;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri(), { dbName: 'advising_meetings_test' });
  await Promise.all([User.init(), Student.init(), AdvisingMeeting.init(), CalendarConnection.init()]);
});
afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

beforeEach(async () => {
  jest.restoreAllMocks();
  ['GOOGLE_CALENDAR_CLIENT_ID', 'GOOGLE_CALENDAR_CLIENT_SECRET', 'GOOGLE_CALENDAR_REDIRECT_URI', 'CALENDAR_TOKEN_KEY']
    .forEach((key) => delete process.env[key]);
  await Promise.all([User, Student, Notification, AdvisingMeeting, CalendarConnection].map((model) => model.deleteMany({})));
  const user = (fullName, email, role) => ({ fullName, email, role, password: 'password123' });
  [advisor, otherAdvisor, coordinator, admin, studentUser, normalUser] = await User.create([
    user('Dr. Karim Adel', 'karim.adel@guc.edu.eg', 'Advisor'),
    user('Dr. Mona Fathy', 'mona.fathy@guc.edu.eg', 'Advisor'),
    user('Hana Coordinator', 'hana.c@guc.edu.eg', 'Coordinator'),
    user('Omar Admin', 'omar.a@guc.edu.eg', 'Administrator'),
    user('Ahmed Sherif', 'ahmed.sherif@student.guc.edu.eg', 'Student'),
    user('Laila Normal', 'laila.normal@student.guc.edu.eg', 'Student'),
  ]);
  [mine, notMine] = await Student.create([
    { fullName: 'Ahmed Sherif', email: 'ahmed.sherif@student.guc.edu.eg', studentId: '61-12345', studentType: 'Advising Student', assignedAdvisor: advisor._id },
    { fullName: 'Youssef Nabil', email: 'youssef.nabil@student.guc.edu.eg', studentId: '61-54321', studentType: 'Advising Student', assignedAdvisor: otherAdvisor._id },
    { fullName: 'Laila Normal', email: 'laila.normal@student.guc.edu.eg', studentId: '61-11111', studentType: 'Normal Student', workflowStatus: 'Schedule Assigned' },
  ]);
});

const schedule = (as, overrides = {}) => http(app).post('/api/meetings').set('Authorization', bearer(as)).send({
  studentId: String(mine._id), topic: 'Draft schedule review', startsAt: inHours(24),
  durationMinutes: 30, linkSource: 'pasted', joinUrl: MEET, ...overrides,
});
const list = (as) => http(app).get('/api/meetings').set('Authorization', bearer(as));

test('only signed-in Advisors, Coordinators and advising students reach meetings', async () => {
  expect((await http(app).get('/api/meetings')).status).toBe(401);
  expect((await list(admin)).status).toBe(403);
  expect((await list(normalUser)).status).toBe(403);
  expect((await schedule(studentUser)).status).toBe(403);
  await User.updateOne({ _id: advisor._id }, { isActive: false });
  expect((await schedule(advisor)).status).toBe(403);
});

test('an Advisor picks from their own advising students; a Coordinator from all', async () => {
  const own = await http(app).get('/api/meetings/students').set('Authorization', bearer(advisor));
  expect(own.body.map((s) => s.studentId)).toEqual(['61-12345']);
  const all = await http(app).get('/api/meetings/students').set('Authorization', bearer(coordinator));
  expect(all.body.map((s) => s.studentId).sort()).toEqual(['61-12345', '61-54321']);
});

test('a pasted link schedules the meeting and notifies the student, who can join', async () => {
  const created = await schedule(advisor);
  expect(created.status).toBe(201);
  expect(created.body).toMatchObject({ topic: 'Draft schedule review', linkSource: 'pasted', joinUrl: MEET, status: 'Scheduled', canCancel: true });

  const note = await Notification.findOne({ user: studentUser._id });
  expect(note).toMatchObject({ title: 'Advising meeting scheduled', link: '/meetings' });

  const seen = await list(studentUser);
  expect(seen.status).toBe(200);
  expect(seen.body).toHaveLength(1);
  expect(seen.body[0]).toMatchObject({ joinUrl: MEET, canCancel: false, organizer: { fullName: 'Dr. Karim Adel', role: 'Advisor' } });
  expect((await list(otherAdvisor)).body).toHaveLength(0);
  expect((await list(coordinator)).body).toHaveLength(1);
});

test('an Advisor cannot schedule with a student assigned to someone else', async () => {
  const result = await schedule(advisor, { studentId: String(notMine._id) });
  expect(result.status).toBe(403);
  expect((await schedule(coordinator, { studentId: String(notMine._id) })).status).toBe(201);
});

test('pasted links must be https links of a known meeting service', async () => {
  for (const joinUrl of ['https://evil.example.com/meet', 'http://meet.google.com/abc', 'https://meet.google.com.evil.io/x', 'javascript:alert(1)', 'https://user:pw@zoom.us/j/1']) {
    const result = await schedule(advisor, { joinUrl });
    expect(result.status).toBe(400);
  }
  expect((await schedule(advisor, { joinUrl: 'https://us02web.zoom.us/j/123456789' })).status).toBe(201);
});

test('bad times, lengths and clashes are refused with a reason', async () => {
  expect((await schedule(advisor, { startsAt: inHours(-2) })).status).toBe(400);
  expect((await schedule(advisor, { startsAt: 'tomorrow' })).status).toBe(400);
  expect((await schedule(advisor, { startsAt: inHours(24 * 200) })).status).toBe(400);
  expect((await schedule(advisor, { durationMinutes: 600 })).status).toBe(400);
  expect((await schedule(advisor, { topic: 'x' })).status).toBe(400);
  expect((await schedule(advisor)).status).toBe(201);
  const clash = await schedule(coordinator, { startsAt: inHours(24.25) });
  expect(clash.status).toBe(409);
  expect(clash.body.message).toMatch(/already have a meeting/);
});

test('without Google set up, a Google Meet request explains the pasted-link fallback', async () => {
  const result = await schedule(advisor, { linkSource: 'google', joinUrl: undefined });
  expect(result.status).toBe(409);
  expect(result.body.message).toMatch(/Paste a meeting link/i);
  expect(await AdvisingMeeting.countDocuments()).toBe(0);
});

test('with Google connected, the organizer gets a Meet link from Google Calendar', async () => {
  jest.spyOn(google, 'isConfigured').mockReturnValue(true);
  jest.spyOn(google, 'decrypt').mockReturnValue('refresh-token');
  jest.spyOn(google, 'accessToken').mockResolvedValue('access-token');
  const eventRequest = jest.spyOn(google, 'eventRequest').mockResolvedValue({ id: 'event-1', hangoutLink: MEET });
  await CalendarConnection.create({ user: advisor._id, googleSubject: 'sub', refreshToken: 'stored' });

  const result = await schedule(advisor, { linkSource: 'google', joinUrl: undefined });
  expect(result.status).toBe(201);
  expect(result.body).toMatchObject({ linkSource: 'google', joinUrl: MEET });
  const [, method, id, body, query] = eventRequest.mock.calls[0];
  expect([method, id, query]).toEqual(['POST', '', '?conferenceDataVersion=1']);
  expect(body.conferenceData.createRequest.conferenceSolutionKey).toEqual({ type: 'hangoutsMeet' });
  expect(JSON.stringify(result.body)).not.toMatch(/event-1|access-token/);

  eventRequest.mockResolvedValue({});
  const cancelled = await http(app).post(`/api/meetings/${result.body.id}/cancel`).set('Authorization', bearer(advisor));
  expect(cancelled.status).toBe(200);
  expect(eventRequest).toHaveBeenLastCalledWith('access-token', 'DELETE', 'event-1');
});

test('a Google failure marks expired access and keeps nothing', async () => {
  jest.spyOn(google, 'isConfigured').mockReturnValue(true);
  jest.spyOn(google, 'decrypt').mockReturnValue('refresh-token');
  jest.spyOn(google, 'accessToken').mockRejectedValue(Object.assign(new Error('Google Calendar rejected the request. Try again or reconnect.'), { status: 503, needsReconnect: true }));
  await CalendarConnection.create({ user: advisor._id, googleSubject: 'sub', refreshToken: 'stored' });

  const result = await schedule(advisor, { linkSource: 'google', joinUrl: undefined });
  expect(result.status).toBe(503);
  expect(result.body.message).toMatch(/paste a meeting link instead/);
  expect((await CalendarConnection.findOne({ user: advisor._id })).needsReconnect).toBe(true);
  expect(await AdvisingMeeting.countDocuments()).toBe(0);
});

test('staff connect Google from the meetings page; students cannot', async () => {
  Object.assign(process.env, {
    GOOGLE_CALENDAR_CLIENT_ID: 'test-client', GOOGLE_CALENDAR_CLIENT_SECRET: 'test-secret',
    GOOGLE_CALENDAR_REDIRECT_URI: 'http://localhost:5173/schedule', CALENDAR_TOKEN_KEY: Buffer.alloc(32, 7).toString('base64'),
  });
  const result = await http(app).post('/api/meetings/google/connect').set('Authorization', bearer(advisor));
  expect(result.status).toBe(200);
  expect(new URL(result.body.url).searchParams.get('redirect_uri')).toBe('http://localhost:5173/meetings');
  expect((await http(app).get('/api/meetings/google').set('Authorization', bearer(advisor))).body).toMatchObject({ configured: true, connected: false });
  expect((await http(app).post('/api/meetings/google/connect').set('Authorization', bearer(studentUser))).status).toBe(403);
});

test('only the organizer or a Coordinator cancels, once, and the student sees it', async () => {
  const { body: meeting } = await schedule(advisor);
  const cancel = (as) => http(app).post(`/api/meetings/${meeting.id}/cancel`).set('Authorization', bearer(as));
  expect((await cancel(studentUser)).status).toBe(403);
  expect((await cancel(otherAdvisor)).status).toBe(403);
  expect((await cancel(advisor)).status).toBe(200);
  expect((await cancel(coordinator)).status).toBe(409);

  const [seen] = (await list(studentUser)).body;
  expect(seen).toMatchObject({ status: 'Cancelled', joinUrl: null });
  expect(await Notification.countDocuments({ user: studentUser._id, title: 'Advising meeting cancelled' })).toBe(1);
  expect((await http(app).post('/api/meetings/not-an-id/cancel').set('Authorization', bearer(advisor))).status).toBe(404);
});
