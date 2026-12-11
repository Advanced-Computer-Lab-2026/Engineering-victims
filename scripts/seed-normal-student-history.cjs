/**
 * Adds generated academic histories to seeded Normal Students who have no
 * CourseRecord rows. Existing records are never changed. Usage:
 * npm run seed:normal-student-history
 */
const path = require('path');
const SERVER = path.join(__dirname, '..', 'server');
const require_ = (name) => require(path.join(SERVER, 'node_modules', name));

require_('dotenv').config({ path: path.join(SERVER, '.env') });
const mongoose = require_('mongoose');
const Student = require(path.join(SERVER, 'models', 'Student'));
const Course = require(path.join(SERVER, 'models', 'Course'));
const { isSeeded, STUDENTS } = require(path.join(SERVER, 'config', 'seedData'));
const { seedMissingNormalStudentHistory } = require(path.join(
  SERVER,
  'config',
  'academicHistorySeed'
));

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI not found in server/.env');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const status = await isSeeded();
    if (!status.seeded) {
      throw new Error('The database is not initialized. Run the normal seed first.');
    }

    const demoEmails = STUDENTS
      .filter((student) => student.studentType === 'Normal Student')
      .map((student) => student.email);
    const [students, courses] = await Promise.all([
      Student.find({ email: { $in: demoEmails }, studentType: 'Normal Student' }).lean(),
      Course.find({ isActive: true }).lean(),
    ]);
    if (!courses.length) throw new Error('The active course catalogue is empty.');

    const result = await seedMissingNormalStudentHistory({ students, courses });
    console.log(
      `Added ${result.records} course records for ${result.students} Normal Student demo accounts; skipped ${result.skipped} with existing history.`
    );
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((error) => {
  console.error('Error seeding Normal Student academic history:', error.message);
  process.exitCode = 1;
});
