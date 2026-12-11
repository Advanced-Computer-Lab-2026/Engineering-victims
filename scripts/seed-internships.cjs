const path = require('path');
const SERVER = path.join(__dirname, '..', 'server');
const require_ = (name) => require(path.join(SERVER, 'node_modules', name));

require_('dotenv').config({ path: path.join(SERVER, '.env') });
const mongoose = require_('mongoose');
const { isSeeded } = require(path.join(SERVER, 'config', 'seedData'));
const { seedInternshipDemo } = require(path.join(SERVER, 'config', 'internshipDemoSeed'));

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI not found in server/.env');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const status = await isSeeded();
    if (!status.seeded) {
      throw new Error('The database is not initialized. Run the normal seed before adding demo internships.');
    }

    const result = await seedInternshipDemo();
    console.log(`Seeded ${result.internships} demo internships with ${result.hourLogs} hour entries.`);
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((error) => {
  console.error('Error seeding demo internships:', error.message);
  process.exitCode = 1;
});
