/**
 * Adds the AI Academic Path demo student (a failed prerequisite) to the
 * database in server/.env. Safe to run again. Usage: npm run seed:academic-path
 */
const path = require('path');
const SERVER = path.join(__dirname, '..', 'server');
const require_ = (name) => require(path.join(SERVER, 'node_modules', name));

require_('dotenv').config({ path: path.join(SERVER, '.env') });
const mongoose = require_('mongoose');
const { seedAcademicPathDemo } = require(path.join(SERVER, 'config', 'academicPathDemoSeed'));
const { DEFAULT_MONGO_URI } = require(path.join(SERVER, 'config', 'ensureEnv'));

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || DEFAULT_MONGO_URI);
  try {
    const result = await seedAcademicPathDemo();
    result.students.forEach((student) => {
      console.log(`${student.created ? 'Created' : 'Refreshed'} ${student.fullName} (${student.studentId}).`);
      console.log(`  ${student.records} course records; ${student.blockedCourses} courses are held up by the failed ${student.failedCode}.`);
      console.log(`  Log in with ${student.email} / ${student.password}`);
    });
  } finally {
    await mongoose.disconnect();
  }
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
