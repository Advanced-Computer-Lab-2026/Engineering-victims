/**
 * Restores the exact teammate MongoDB Atlas baseline snapshot captured before
 * Milestone 2 data augmentation (30 accounts matching original ATLAS_TEST_ACCOUNTS.xlsx).
 *
 * Usage:
 *   node seed/seed-atlas-baseline.cjs
 *   node seed/seed-atlas-baseline.cjs --uri "mongodb://127.0.0.1:27017/university_schedule"
 */
const dns = require('dns');
const fs = require('fs');
const path = require('path');

try { dns.setServers(['8.8.8.8', '1.1.1.1']); } catch {}

const ROOT = path.join(__dirname, '..');
const SERVER = path.join(ROOT, 'server');
const BASELINE_DIR = path.join(__dirname, 'atlas-baseline');

const dotenv = require(path.join(SERVER, 'node_modules', 'dotenv'));
const mongoose = require(path.join(SERVER, 'node_modules', 'mongoose'));
const { EJSON } = mongoose.mongo.BSON;

dotenv.config({ path: path.join(SERVER, '.env') });

function resolveUri() {
  const idx = process.argv.indexOf('--uri');
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  if (process.env.SEED_MONGODB_URI) return process.env.SEED_MONGODB_URI;
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
  throw new Error('No MongoDB URI provided. Set MONGODB_URI in server/.env or pass --uri <uri>.');
}

async function restoreBaseline(db, baselineDir = BASELINE_DIR) {
  const meta = JSON.parse(fs.readFileSync(path.join(baselineDir, '_meta.json'), 'utf-8'));

  // Drop existing collections cleanly (works even on Atlas users without dropDatabase privilege)
  const existingCols = (await db.listCollections().toArray()).map((c) => c.name);
  for (const name of existingCols) {
    if (name.startsWith('system.')) continue;
    await db.collection(name).drop().catch(() => {});
  }

  let totalDocs = 0;
  for (const [colName, info] of Object.entries(meta.collections)) {
    const file = path.join(baselineDir, `${colName}.ejson`);
    if (!fs.existsSync(file)) continue;
    const docs = EJSON.parse(fs.readFileSync(file, 'utf-8'));
    if (docs.length > 0) {
      await db.collection(colName).insertMany(docs, { ordered: false });
      totalDocs += docs.length;
    } else {
      await db.createCollection(colName).catch(() => {});
    }
    for (const idx of info.indexes || []) {
      if (idx.name === '_id_') continue;
      const opts = {};
      if (idx.unique) opts.unique = true;
      if (idx.sparse) opts.sparse = true;
      if (idx.partialFilterExpression) opts.partialFilterExpression = idx.partialFilterExpression;
      if (idx.expireAfterSeconds !== undefined) opts.expireAfterSeconds = idx.expireAfterSeconds;
      if (idx.name) opts.name = idx.name;
      await db.collection(colName).createIndex(idx.key, opts).catch(() => {});
    }
  }
  return { collections: Object.keys(meta.collections).length, totalDocs };
}

if (require.main === module) {
  (async () => {
    const uri = resolveUri();
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
    console.log(`Connected to ${mongoose.connection.db.databaseName}. Restoring teammate Atlas baseline...`);
    const summary = await restoreBaseline(mongoose.connection.db);
    console.log(`Restored ${summary.collections} collections (${summary.totalDocs} documents).`);
    await mongoose.disconnect();
  })().catch((err) => {
    console.error('Baseline restore failed:', err);
    process.exit(1);
  });
}

module.exports = { restoreBaseline, BASELINE_DIR, resolveUri };
