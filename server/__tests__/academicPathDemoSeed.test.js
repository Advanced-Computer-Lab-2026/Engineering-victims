/**
 * The AI Academic Path demo students. A seed script that throws on the
 * evaluation laptop is the worst time to find out, so this runs the real
 * seedAcademicPathDemo against stubbed models and the real curriculum.
 */
jest.mock('../models/User', () => ({ findOne: jest.fn(), exists: jest.fn(), create: jest.fn() }));
jest.mock('../models/Student', () => ({ findOne: jest.fn(), create: jest.fn() }));
jest.mock('../models/Course', () => ({ find: jest.fn() }));
jest.mock('../models/CourseRecord', () => ({ deleteMany: jest.fn(), insertMany: jest.fn() }));

const User = require('../models/User');
const Student = require('../models/Student');
const Course = require('../models/Course');
const CourseRecord = require('../models/CourseRecord');
const { COURSES } = require('../config/courseCatalogue');
const { seedAcademicPathDemo, DEMOS } = require('../config/academicPathDemoSeed');

const catalogue = COURSES.map((course) => ({
  ...course,
  _id: `id:${course.code}`,
  isActive: true,
  prerequisites: course.prerequisites.map((code) => `id:${code}`),
}));
const codeOf = (id) => String(id).replace('id:', '');

let inserted;
beforeEach(() => {
  jest.clearAllMocks();
  inserted = new Map();
  Course.find.mockReturnValue({ lean: () => Promise.resolve(catalogue) });
  User.findOne.mockReturnValue({ select: () => ({ lean: () => Promise.resolve({ _id: 'advisor' }) }) });
  User.exists.mockResolvedValue(null);
  User.create.mockResolvedValue({});
  Student.findOne.mockResolvedValue(null);
  Student.create.mockImplementation(async (fields) => ({ _id: `student:${fields.studentId}`, ...fields }));
  CourseRecord.deleteMany.mockResolvedValue({});
  CourseRecord.insertMany.mockImplementation(async (rows) => {
    inserted.set(rows[0].student, rows);
  });
});

describe('seedAcademicPathDemo', () => {
  it('creates both demo students and their course records without throwing', async () => {
    const result = await seedAcademicPathDemo();
    expect(result.students.map((s) => s.studentId)).toEqual(DEMOS.map((d) => d.studentId));
    expect(result.students.every((s) => s.created && s.records > 20)).toBe(true);
    expect(User.create).toHaveBeenCalledTimes(2);
    expect(Student.create).toHaveBeenCalledTimes(2);
  });

  it('gives Ziad a CSEN 301 that was failed twice, and nothing that depends on it', async () => {
    await seedAcademicPathDemo();
    const rows = inserted.get('student:64-70001');
    const csen301 = rows.filter((row) => codeOf(row.course) === 'CSEN 301');
    expect(csen301.map((row) => row.grade)).toEqual(['F', 'F']);
    expect(new Set(csen301.map((row) => row.term)).size).toBe(2);
    expect(rows.map((row) => codeOf(row.course))).not.toContain('CSEN 401');
    // Every other completed course has a real, passing grade from the list.
    rows
      .filter((row) => row.status === 'Completed' && codeOf(row.course) !== 'CSEN 301')
      .forEach((row) => expect(row.grade).toMatch(/^(A|B)/));
  });

  it('gives Omar a course failed in the term that just ended', async () => {
    await seedAcademicPathDemo();
    const rows = inserted.get('student:64-70002');
    const failed = rows.filter((row) => row.grade === 'F');
    expect(failed.map((row) => codeOf(row.course))).toEqual(['DMET 502']);
    expect(failed[0].term).toBe('2026/2027 Winter');
    expect(rows.filter((row) => row.status === 'In Progress')).toHaveLength(0);
  });

  it('refreshes an existing student instead of creating a duplicate', async () => {
    const existing = { _id: 'student:64-70001', set: jest.fn(), save: jest.fn().mockResolvedValue({}) };
    Student.findOne.mockImplementation(async ({ studentId }) => (studentId === '64-70001' ? existing : null));
    User.exists.mockResolvedValue({ _id: 'user' });
    const result = await seedAcademicPathDemo();
    expect(existing.set).toHaveBeenCalled();
    expect(existing.save).toHaveBeenCalled();
    expect(result.students.find((s) => s.studentId === '64-70001').created).toBe(false);
    expect(User.create).not.toHaveBeenCalled();
    expect(CourseRecord.deleteMany).toHaveBeenCalledWith({ student: 'student:64-70001' });
  });

  it('stops with a clear message if the catalogue has not been seeded', async () => {
    Course.find.mockReturnValue({ lean: () => Promise.resolve([]) });
    await expect(seedAcademicPathDemo()).rejects.toThrow(/not in the course catalogue/);
  });
});
