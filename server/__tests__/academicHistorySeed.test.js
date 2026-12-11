jest.mock('../models/CourseRecord', () => ({
  deleteMany: jest.fn(),
  distinct: jest.fn(),
  insertMany: jest.fn(),
}));

const CourseRecord = require('../models/CourseRecord');
const {
  buildHistoryRows,
  seedMissingNormalStudentHistory,
} = require('../config/academicHistorySeed');

const samy = {
  _id: 'samy-id',
  studentId: '64-12345',
  studentType: 'Normal Student',
  major: 'Computer Science',
  currentSemester: 5,
  academicStanding: 'Good Standing',
};

const courses = [
  { _id: 'cs-101', code: 'CSEN 101', courseType: 'Core', majors: ['Computer Science'], recommendedSemester: 1 },
  { _id: 'cs-202', code: 'CSEN 202', courseType: 'Core', majors: ['Computer Science'], recommendedSemester: 2 },
  { _id: 'cs-501', code: 'CSEN 501', courseType: 'Core', majors: ['Computer Science'], recommendedSemester: 5 },
  { _id: 'cs-601', code: 'CSEN 601', courseType: 'Core', majors: ['Computer Science'], recommendedSemester: 6 },
  { _id: 'el-101', code: 'CSEN 199', courseType: 'Elective', majors: ['Computer Science'], recommendedSemester: 1 },
];

describe('academic history seed', () => {
  beforeEach(() => jest.clearAllMocks());

  it('gives a Normal Student completed earlier semesters and in-progress current courses', () => {
    const rows = buildHistoryRows({
      students: [samy],
      courses,
      offerings: [{ courseId: 'cs-501', publicationStatus: 'Published' }],
    });

    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ student: samy._id, course: 'cs-101', status: 'Completed', semester: 1 }),
        expect.objectContaining({ student: samy._id, course: 'cs-202', status: 'Completed', semester: 2 }),
        expect.objectContaining({ student: samy._id, course: 'cs-501', status: 'In Progress', semester: 5 }),
      ])
    );
    expect(rows.map((row) => row.course)).not.toContain('cs-601');
    expect(rows.map((row) => row.course)).not.toContain('el-101');
  });

  it('backfills only Normal Students with no existing course records', async () => {
    const otherNormal = { ...samy, _id: 'existing-id', studentId: '64-12346' };
    const advising = { ...samy, _id: 'advising-id', studentType: 'Advising Student' };
    CourseRecord.distinct.mockResolvedValue(['existing-id']);
    CourseRecord.insertMany.mockResolvedValue([]);

    const result = await seedMissingNormalStudentHistory({
      students: [samy, otherNormal, advising],
      courses,
    });

    expect(result).toEqual({ students: 1, records: 3, skipped: 1 });
    expect(CourseRecord.insertMany).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ student: samy._id, course: 'cs-101', status: 'Completed' }),
        expect.objectContaining({ student: samy._id, course: 'cs-501', status: 'In Progress' }),
      ])
    );
    expect(CourseRecord.insertMany.mock.calls[0][0].every((row) => row.student === samy._id)).toBe(true);
    expect(CourseRecord.deleteMany).not.toHaveBeenCalled();
  });
});
