/**
 * End-to-end integration tests for the Group Project Matchmaking API,
 * private team code requests, visibility isolation, 1-day notice overrides,
 * finalization, and demo seeding.
 */
process.env.JWT_SECRET = 'test_project_secret';

const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server-core');

const User = require('../models/User');
const Student = require('../models/Student');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const CourseSlot = require('../models/CourseSlot');
const StudentSchedule = require('../models/StudentSchedule');
const Notification = require('../models/Notification');
const CourseProject = require('../models/CourseProject');
const ProjectTeam = require('../models/ProjectTeam');
const ProjectJoinRequest = require('../models/ProjectJoinRequest');
const ProjectMatchmakingAuditEvent = require('../models/ProjectMatchmakingAuditEvent');
const projectRoutes = require('../routes/projectMatchmakingRoutes');
const { seedProjectMatchmakingDemo } = require('../config/projectMatchmakingDemoSeed');

jest.setTimeout(180000);

const app = express();
app.use(express.json());
app.use('/api/projects', projectRoutes);

const authFor = (user) => `Bearer ${jwt.sign({ userId: String(user._id), role: user.role }, process.env.JWT_SECRET)}`;

let mongo;
let coordinator;
let admin;
let instructor;
let students;
let outsider;
let offering;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri(), { dbName: 'project_matchmaking_test' });
  await Promise.all([
    User.init(),
    Student.init(),
    AcademicTerm.init(),
    Course.init(),
    CourseOffering.init(),
    CourseSlot.init(),
    StudentSchedule.init(),
    Notification.init(),
    CourseProject.init(),
    ProjectTeam.init(),
    ProjectJoinRequest.init(),
    ProjectMatchmakingAuditEvent.init(),
  ]);

  coordinator = await User.create({
    fullName: 'Coord One',
    email: 'coord@guc.edu.eg',
    password: 'password123',
    role: 'Coordinator',
    isActive: true,
  });
  admin = await User.create({
    fullName: 'Admin One',
    email: 'admin@guc.edu.eg',
    password: 'password123',
    role: 'Administrator',
    isActive: true,
  });
  instructor = await User.create({
    fullName: 'Dr Instructor',
    email: 'instructor@guc.edu.eg',
    password: 'password123',
    role: 'Advisor',
    isActive: true,
  });

  const term = await AcademicTerm.create({
    academicYear: '2026/2027',
    season: 'Winter',
    termStartDate: new Date('2026-09-01'),
    termEndDate: new Date('2027-01-31'),
    teachingStartDate: new Date('2026-09-15'),
    teachingEndDate: new Date('2027-01-10'),
    advisingDeadline: new Date('2026-09-20'),
    swapDeadline: new Date('2026-09-18'),
  });

  const course = await Course.create({
    code: 'CSEN 704',
    name: 'Advanced Computer Lab',
    creditHours: 4,
    labHours: 4,
    courseType: 'Core',
    majors: ['Computer Science'],
    recommendedSemester: 7,
    offeringSeasons: ['Winter'],
    isActive: true,
  });

  offering = await CourseOffering.create({
    courseId: course._id,
    termId: term._id,
    publicationStatus: 'Published',
    eligibleMajors: ['Computer Science'],
  });

  const slot = await CourseSlot.create({
    offeringId: offering._id,
    instructorId: instructor._id,
    slotType: 'Lab',
    groupNumber: 1,
    dayOfWeek: 'Monday',
    startTime: '10:00',
    endTime: '12:00',
    roomId: 'C7-201',
    maxCapacity: 30,
    assignedCount: 6,
  });

  students = [];
  for (let i = 1; i <= 6; i += 1) {
    const email = `stu${i}@student.guc.edu.eg`;
    const user = await User.create({
      fullName: `Student ${i}`,
      email,
      password: 'password123',
      role: 'Student',
      studentId: `64-2000${i}`,
      studentType: i % 2 === 0 ? 'Advising Student' : 'Normal Student',
      isActive: true,
    });
    const student = await Student.create({
      fullName: `Student ${i}`,
      email,
      studentId: `64-2000${i}`,
      studentType: i % 2 === 0 ? 'Advising Student' : 'Normal Student',
      workflowStatus: i % 2 === 0 ? 'Processed' : 'Schedule Assigned',
      major: 'Computer Science',
      currentSemester: 7,
      isActive: true,
    });
    await StudentSchedule.create({
      studentId: student._id,
      slotId: slot._id,
      termId: term._id,
      status: 'Processed',
    });
    students.push({ user, student });
  }

  // Non-enrolled outsider student
  const outsiderUser = await User.create({
    fullName: 'Outsider Student',
    email: 'outsider@student.guc.edu.eg',
    password: 'password123',
    role: 'Student',
    studentId: '64-99999',
    studentType: 'Normal Student',
    isActive: true,
  });
  await Student.create({
    fullName: 'Outsider Student',
    email: 'outsider@student.guc.edu.eg',
    studentId: '64-99999',
    studentType: 'Normal Student',
    workflowStatus: 'Schedule Assigned',
    major: 'DMET',
    currentSemester: 5,
    isActive: true,
  });
  outsider = outsiderUser;
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

beforeEach(async () => {
  await Promise.all([
    CourseProject.deleteMany({}),
    ProjectTeam.deleteMany({}),
    ProjectJoinRequest.deleteMany({}),
    ProjectMatchmakingAuditEvent.deleteMany({}),
    Notification.deleteMany({}),
  ]);
});

describe('Group Project Matchmaking end-to-end flow', () => {
  it('enforces roles, hides private team details while counting them, handles private code requests, 1-day notice overrides, and finalization', async () => {
    const deadline = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();

    // Admin cannot create (read-only); Coordinator creates & publishes.
    await request(app)
      .post('/api/projects')
      .set('Authorization', authFor(admin))
      .send({
        offeringId: offering._id,
        title: 'Blocked Admin Attempt',
        minTeamSize: 3,
        maxTeamSize: 4,
        autofillEnabled: true,
        formationDeadline: deadline,
      })
      .expect(403);

    const createRes = await request(app)
      .post('/api/projects')
      .set('Authorization', authFor(coordinator))
      .send({
        offeringId: offering._id,
        title: 'ACL Milestone Project',
        minTeamSize: 3,
        maxTeamSize: 4,
        autofillEnabled: true,
        formationDeadline: deadline,
        publishNow: true,
      })
      .expect(201);

    const projectId = createRes.body.project.id;

    // Non-enrolled student cannot access this project.
    await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Authorization', authFor(outsider))
      .expect(403);

    // Student 1 hosts a Public team.
    const pubHost = await request(app)
      .post(`/api/projects/${projectId}/teams`)
      .set('Authorization', authFor(students[0].user))
      .send({ name: 'Public Rockets', visibility: 'Public' })
      .expect(201);
    const publicTeamId = pubHost.body.myTeam.id;

    // Student 2 joins the Public team immediately.
    await request(app)
      .post(`/api/projects/${projectId}/teams/${publicTeamId}/join`)
      .set('Authorization', authFor(students[1].user))
      .expect(200);

    // Student 3 hosts a Private team -> gets a join code visible only to Student 3.
    const privHost = await request(app)
      .post(`/api/projects/${projectId}/teams`)
      .set('Authorization', authFor(students[2].user))
      .send({ name: 'Secret Vault', visibility: 'Private' })
      .expect(201);
    const joinCode = privHost.body.myTeam.joinCode;
    expect(joinCode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Student 4 views the project: sees totalTeamsCount === 2 (includes private!) but Secret Vault is NOT in publicTeams.
    const view4 = await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Authorization', authFor(students[3].user))
      .expect(200);
    expect(view4.body.project.stats.totalTeamsCount).toBe(2);
    expect(view4.body.project.stats.publicTeamsCount).toBe(1);
    expect(view4.body.project.stats.privateTeamsCount).toBe(1);
    expect(view4.body.publicTeams).toHaveLength(1);
    expect(JSON.stringify(view4.body)).not.toContain('Secret Vault');
    expect(JSON.stringify(view4.body)).not.toContain(joinCode);

    // Student 4 enters Private team code -> creates Pending join request (NOT immediately added!).
    const reqCodeRes = await request(app)
      .post(`/api/projects/${projectId}/join-by-code`)
      .set('Authorization', authFor(students[3].user))
      .send({ joinCode })
      .expect(201);
    expect(reqCodeRes.body.myTeam).toBeNull();
    expect(reqCodeRes.body.myPendingRequests).toHaveLength(1);
    const joinRequestId = reqCodeRes.body.myPendingRequests[0].id;

    // Non-leader (Student 1) cannot approve Student 4's request.
    await request(app)
      .post(`/api/projects/${projectId}/join-requests/${joinRequestId}/decide`)
      .set('Authorization', authFor(students[0].user))
      .send({ decision: 'Approved' })
      .expect(403);

    // Team Leader (Student 3) approves Student 4 -> now Secret Vault has 2 members.
    const approveRes = await request(app)
      .post(`/api/projects/${projectId}/join-requests/${joinRequestId}/decide`)
      .set('Authorization', authFor(students[2].user))
      .send({ decision: 'Approved' })
      .expect(200);
    expect(approveRes.body.myTeam.memberCount).toBe(2);

    // Student 5 opts into Autofill; Student 6 takes no action (still enrolled).
    const optInRes = await request(app)
      .post(`/api/projects/${projectId}/autofill`)
      .set('Authorization', authFor(students[4].user))
      .send({ optIn: true })
      .expect(200);
    expect(optInRes.body.autofillOptedIn).toBe(true);

    // Coordinator closes formation early -> starts 1-day Notice period with autofill preview!
    // We have 2 incomplete teams of size 2 (Public Rockets & Secret Vault) + 2 solo students (s5, s6).
    // Stage 1 merges the two size-2 teams into one size-4 team (equal size -> random leader)!
    const noticeRes = await request(app)
      .post(`/api/projects/${projectId}/start-notice`)
      .set('Authorization', authFor(coordinator))
      .expect(200);
    expect(noticeRes.body.project.status).toBe('Notice');
    expect(noticeRes.body.proposedPlan).toBeTruthy();

    // During Notice, students cannot host or join teams anymore.
    await request(app)
      .post(`/api/projects/${projectId}/teams`)
      .set('Authorization', authFor(students[5].user))
      .send({ name: 'Too Late', visibility: 'Public' })
      .expect(409);

    // Student 5 checks their notice status and sees a clear headline.
    const stu5Notice = await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Authorization', authFor(students[4].user))
      .expect(200);
    expect(stu5Notice.body.myNoticeStatus.headline).toBeTruthy();

    // Coordinator uses 1-day notice manual override to keep Secret Vault as a small team (2 members),
    // which triggers autofill recalculation around Secret Vault!
    const overrideRes = await request(app)
      .post(`/api/projects/${projectId}/notice/override`)
      .set('Authorization', authFor(coordinator))
      .send({ action: 'accept_small', teamId: privHost.body.myTeam.id })
      .expect(200);
    const secretInPlan = overrideRes.body.proposedPlan.teams.find((t) => t.id === privHost.body.myTeam.id);
    expect(secretInPlan.acceptedUnderMin).toBe(true);
    expect(secretInPlan.members).toHaveLength(2);
    // The other 2 unassigned students (s5, s6) now fill Public Rockets to 4!
    const rocketsInPlan = overrideRes.body.proposedPlan.teams.find((t) => t.id === publicTeamId);
    expect(rocketsInPlan.members).toHaveLength(4);

    // Coordinator finalizes the project!
    const finalRes = await request(app)
      .post(`/api/projects/${projectId}/finalize`)
      .set('Authorization', authFor(coordinator))
      .expect(200);
    expect(finalRes.body.project.status).toBe('Finalized');
    expect(finalRes.body.allTeams.filter((t) => t.status === 'Active')).toHaveLength(2);

    // Finalized notifications were sent to enrolled students.
    const notifs = await Notification.find({ title: /Project teams finalized/ }).lean();
    expect(notifs.length).toBe(6);
  });

  it('disables autofill opt-in when autofillEnabled is false', async () => {
    const deadline = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    const res = await request(app)
      .post('/api/projects')
      .set('Authorization', authFor(coordinator))
      .send({
        offeringId: offering._id,
        title: 'Manual Only Project',
        minTeamSize: 2,
        maxTeamSize: 4,
        autofillEnabled: false,
        formationDeadline: deadline,
        publishNow: true,
      })
      .expect(201);

    await request(app)
      .post(`/api/projects/${res.body.project.id}/autofill`)
      .set('Authorization', authFor(students[0].user))
      .send({ optIn: true })
      .expect(409);
  });

  it('seeds demo project idempotently via seedProjectMatchmakingDemo', async () => {
    const first = await seedProjectMatchmakingDemo();
    expect(first.projects).toBe(1);
    expect(first.teams).toBe(2);

    const second = await seedProjectMatchmakingDemo();
    expect(second.projects).toBe(1);
    expect(await CourseProject.countDocuments({ demoKey: /^project-demo:/ })).toBe(1);
  });
});
