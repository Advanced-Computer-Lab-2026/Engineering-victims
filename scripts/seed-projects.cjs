/**
 * Seeds the Group Project Matchmaking demo fixtures into an existing database
 * without touching any other collections or non-demo projects.
 *
 * Usage: npm run seed:projects
 */
const path = require('path');
const dotenv = require('../server/node_modules/dotenv');
const mongoose = require('../server/node_modules/mongoose');

dotenv.config({ path: path.join(__dirname, '..', 'server', '.env') });
const { DEFAULT_MONGO_URI } = require('../server/config/ensureEnv');
const { seedProjectMatchmakingDemo } = require('../server/config/projectMatchmakingDemoSeed');

async function main() {
  const uri = process.env.MONGODB_URI || DEFAULT_MONGO_URI;
  await mongoose.connect(uri);
  const result = await seedProjectMatchmakingDemo();
  console.log(`Seeded ${result.projects} demo project(s) and ${result.teams} team(s):`);
  for (const item of result.details || []) {
    const codes = item.privateCodes?.length ? ` | Private codes: ${item.privateCodes.join(', ')}` : '';
    const warns = item.warnings ? ` | Warnings: ${item.warnings}` : '';
    console.log(
      `  - ${item.code} [${item.status}] autofill=${item.autofill ? 'ON' : 'OFF'} (${item.enrolled} enrolled, ${item.teams} teams)${codes}${warns}`
    );
  }
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Failed to seed project matchmaking demo:', err.message);
  process.exit(1);
});
