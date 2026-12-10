const AdvisingMeeting = require('../models/AdvisingMeeting');
const Student = require('../models/Student');
const User = require('../models/User');
const { isMeetingUrl } = require('../services/advisingMeetingService');

const DAY_MS = 24 * 60 * 60 * 1000;

const DEMO_MEETINGS = [
  {
    demoKey: 'advising-demo:laila-hassan:v1',
    studentEmail: 'laila.hassan@student.guc.edu.eg',
    organizerEmail: 'mona.adel@guc.edu.eg',
    topic: 'Academic progress check-in',
    daysAhead: 7,
    hourUtc: 14,
    joinUrl: 'https://demo.meet.google.com/advising/laila-hassan',
  },
  {
    demoKey: 'advising-demo:omar-nabil:v1',
    studentEmail: 'omar.nabil@student.guc.edu.eg',
    organizerEmail: 'mona.adel@guc.edu.eg',
    topic: 'Draft schedule review',
    daysAhead: 9,
    hourUtc: 15,
    joinUrl: 'https://demo.zoom.us/j/advising-omar-nabil',
  },
  {
    demoKey: 'advising-demo:salma-ibrahim:v1',
    studentEmail: 'salma.ibrahim@student.guc.edu.eg',
    organizerEmail: 'karim.fahmy@guc.edu.eg',
    topic: 'Course planning session',
    daysAhead: 11,
    hourUtc: 13,
    joinUrl: 'https://demo.teams.microsoft.com/l/meetup-join/advising-salma-ibrahim',
  },
  {
    demoKey: 'advising-demo:rana-adel:v1',
    studentEmail: 'rana.adel@student.guc.edu.eg',
    organizerEmail: 'mona.adel@guc.edu.eg',
    topic: 'Advising follow-up',
    daysAhead: 14,
    hourUtc: 16,
    joinUrl: 'https://demo.meet.google.com/advising/rana-adel',
  },
  {
    demoKey: 'advising-demo:ahmed-sherif:v1',
    studentEmail: 'ahmed.sherif@student.guc.edu.eg',
    organizerEmail: 'advisor@guc.edu.eg',
    topic: 'Semester plan check-in',
    daysAhead: 16,
    hourUtc: 12,
    joinUrl: 'https://demo.zoom.us/j/advising-ahmed-sherif',
  },
  {
    demoKey: 'advising-demo:hana-mahmoud:v1',
    studentEmail: 'hana.mahmoud@student.guc.edu.eg',
    organizerEmail: 'karim.fahmy@guc.edu.eg',
    topic: 'Academic support meeting',
    daysAhead: 18,
    hourUtc: 14,
    joinUrl: 'https://demo.teams.microsoft.com/l/meetup-join/advising-hana-mahmoud',
  },
];
const ORGANIZER_EMAILS = [...new Set(DEMO_MEETINGS.map(({ organizerEmail }) => organizerEmail))];

const idOf = (record) => record?._id;

async function loadFixtureAccounts() {
  const [students, users] = await Promise.all([
    Student.find({
      email: { $in: DEMO_MEETINGS.map(({ studentEmail }) => studentEmail) },
      studentType: 'Advising Student',
      isActive: true,
    }).select('_id email studentType isActive').lean(),
    User.find({
      email: { $in: ORGANIZER_EMAILS },
      role: { $in: ['Advisor', 'Coordinator'] },
      isActive: true,
    }).select('_id email role isActive').lean(),
  ]);
  return { students, users };
}

async function seedAdvisingMeetingDemo({ students: suppliedStudents, users: suppliedUsers, now = new Date() } = {}) {
  const accounts = Array.isArray(suppliedStudents) && Array.isArray(suppliedUsers)
    ? { students: suppliedStudents, users: suppliedUsers }
    : await loadFixtureAccounts();
  const students = new Map(accounts.students.map((student) => [student.email, student]));
  const users = new Map(accounts.users.map((user) => [user.email, user]));

  const operations = DEMO_MEETINGS.map((fixture) => {
    const student = students.get(fixture.studentEmail);
    if (!student || student.studentType !== 'Advising Student' || student.isActive !== true || !idOf(student)) {
      throw new Error(`Missing active Advising Student demo account: ${fixture.studentEmail}`);
    }

    const organizer = users.get(fixture.organizerEmail);
    if (!organizer || !['Advisor', 'Coordinator'].includes(organizer.role) || organizer.isActive !== true || !idOf(organizer)) {
      throw new Error(`Missing active Advisor or Coordinator demo account: ${fixture.organizerEmail}`);
    }

    if (!isMeetingUrl(fixture.joinUrl)) {
      throw new Error(`Invalid demo meeting URL for ${fixture.demoKey}`);
    }

    const startsAt = new Date(now.getTime() + fixture.daysAhead * DAY_MS);
    startsAt.setUTCHours(fixture.hourUtc, 0, 0, 0);

    return {
      updateOne: {
        filter: { demoKey: fixture.demoKey },
        update: {
          $set: {
            demoKey: fixture.demoKey,
            student: idOf(student),
            organizer: idOf(organizer),
            topic: fixture.topic,
            startsAt,
            endsAt: new Date(startsAt.getTime() + 30 * 60 * 1000),
            joinUrl: fixture.joinUrl,
            linkSource: 'pasted',
            googleEventId: null,
            status: 'Scheduled',
            cancelledAt: null,
            cancelledBy: null,
          },
        },
        upsert: true,
      },
    };
  });

  await AdvisingMeeting.bulkWrite(operations);
  return { meetings: operations.length };
}

module.exports = { DEMO_MEETINGS, seedAdvisingMeetingDemo };
