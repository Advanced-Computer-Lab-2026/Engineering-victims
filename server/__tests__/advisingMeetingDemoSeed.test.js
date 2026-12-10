const AdvisingMeeting = require('../models/AdvisingMeeting');
const Student = require('../models/Student');
const User = require('../models/User');
const { DEMO_MEETINGS, seedAdvisingMeetingDemo } = require('../config/advisingMeetingDemoSeed');
const { isMeetingUrl } = require('../services/advisingMeetingService');

const query = (rows) => {
  const result = {
    select: jest.fn(() => result),
    lean: jest.fn().mockResolvedValue(rows),
  };
  return result;
};

const studentRows = DEMO_MEETINGS.map((fixture, index) => ({
  _id: `student-${index}`,
  email: fixture.studentEmail,
  studentType: 'Advising Student',
  isActive: true,
}));
const userRows = [...new Set(DEMO_MEETINGS.map(({ organizerEmail }) => organizerEmail))].map((email, index) => ({
  _id: `organizer-${index}`,
  email,
  role: 'Advisor',
  isActive: true,
}));

describe('advising meeting demo seeder', () => {
  let bulkWrite;
  let studentFind;
  let userFind;

  beforeEach(() => {
    bulkWrite = jest.spyOn(AdvisingMeeting, 'bulkWrite').mockResolvedValue({});
    studentFind = jest.spyOn(Student, 'find').mockReturnValue(query(studentRows));
    userFind = jest.spyOn(User, 'find').mockReturnValue(query(userRows));
  });

  afterEach(() => jest.restoreAllMocks());

  test('upserts six future Scheduled pasted-link fixtures including Laila', async () => {
    const now = new Date('2026-12-11T00:00:00.000Z');

    await expect(seedAdvisingMeetingDemo({ now })).resolves.toEqual({ meetings: 6 });

    expect(studentFind).toHaveBeenCalledWith({
      email: { $in: DEMO_MEETINGS.map(({ studentEmail }) => studentEmail) },
      studentType: 'Advising Student',
      isActive: true,
    });
    expect(userFind).toHaveBeenCalledWith({
      email: { $in: [...new Set(DEMO_MEETINGS.map(({ organizerEmail }) => organizerEmail))] },
      role: { $in: ['Advisor', 'Coordinator'] },
      isActive: true,
    });

    const [operations] = bulkWrite.mock.calls[0];
    expect(operations).toHaveLength(6);
    expect(operations.every(({ updateOne }) => updateOne.upsert)).toBe(true);

    const rows = operations.map(({ updateOne }) => updateOne.update.$set);
    expect(rows.some(({ student }) => student === 'student-0')).toBe(true);
    expect(rows.find(({ demoKey }) => demoKey === 'advising-demo:laila-hassan:v1')).toBeDefined();
    for (const row of rows) {
      expect(row.startsAt.getTime()).toBeGreaterThan(now.getTime());
      expect(row.endsAt.getTime()).toBeGreaterThan(row.startsAt.getTime());
      expect(row.status).toBe('Scheduled');
      expect(row.linkSource).toBe('pasted');
      expect(isMeetingUrl(row.joinUrl)).toBe(true);
    }
  });

  test('updates only rows with the dedicated demoKey and is stable across reruns', async () => {
    const now = new Date('2026-12-11T00:00:00.000Z');
    await seedAdvisingMeetingDemo({ now });
    const firstRun = bulkWrite.mock.calls[0][0];
    await seedAdvisingMeetingDemo({ now });
    const secondRun = bulkWrite.mock.calls[1][0];

    expect(firstRun.map(({ updateOne }) => updateOne.filter)).toEqual(
      DEMO_MEETINGS.map(({ demoKey }) => ({ demoKey }))
    );
    expect(secondRun).toEqual(firstRun);
    expect(AdvisingMeeting.schema.path('demoKey').options).toMatchObject({ unique: true, sparse: true });
  });

  test('refuses to write when a required fixture account is missing', async () => {
    studentFind.mockReturnValueOnce(query(studentRows.slice(1)));

    await expect(seedAdvisingMeetingDemo()).rejects.toThrow('Missing active Advising Student demo account: laila.hassan@student.guc.edu.eg');
    expect(bulkWrite).not.toHaveBeenCalled();
  });
});
