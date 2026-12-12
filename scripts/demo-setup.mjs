#!/usr/bin/env node
// One-click demo setup: gets any Windows or Mac laptop ready to show every feature.
// People: double-click "Start demo (Windows).cmd" or "Start demo (Mac).command" in the repo root.
// AI assistants and terminals: see "Demo setup" in AGENTS.md, or run with --help.
// It never touches the laptop's own MongoDB: it runs its own one on port 27018,
// with its data in <home>/GUC-Advising-Hub-demo (outside the repo).

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { homedir, platform } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const REPO = resolve(fileURLToPath(import.meta.url), '..', '..');
const DB_PORT = 27018;
const DB_URI = `mongodb://127.0.0.1:${DB_PORT}/university_schedule?replicaSet=rs0`;
const WIN = platform() === 'win32';
const HOME = process.env.GUC_DEMO_HOME || join(homedir(), 'GUC-Advising-Hub-demo');
const args = new Set(process.argv.slice(2));
const HELP = `Usage: node scripts/demo-setup.mjs [option]   (or: npm run demo -- [option])
  (none)        set up what is missing and start the app; asks questions when run in a terminal
  --yes         no questions: keeps keys as they are, keeps existing demo data
  --reset       reload the demo data first (removes the Google connection; connect again after)
  --setup-only  do everything except starting the app
  --status      show whether the demo database and the app are running
  --stop        stop the demo database (Ctrl+C stops the app)
Exit code 0 = fine. It prints "DEMO READY http://localhost:5173" once the app answers,
or "DEMO SETUP FAILED: <reason>" and exits with 1.`;
// No terminal attached (an AI assistant, a script): never wait for an answer.
const AUTO = args.has('--yes') || !process.stdin.isTTY;
const COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = code => s => (COLOR ? `\x1b[${code}m${s}\x1b[0m` : s);
const c = { b: paint(1), g: paint(32), y: paint(33), r: paint(31), i: paint(36) };
const step = (n, t) => console.log(`\n${c.b(c.i(`[${n}/6]`))} ${c.b(t)}`);
const ok = t => console.log(`  ${c.g('✓')} ${t}`);
const warn = t => console.log(`  ${c.y('!')} ${t}`);
function stop(t) { console.log(`\n  ${c.r('✗')} ${t}\n\nDEMO SETUP FAILED: ${t}`); process.exit(1); }

const rl = AUTO ? null : createInterface({ input: process.stdin, output: process.stdout });
async function ask(q, def = '') {
  if (AUTO) return def;
  const a = (await rl.question(`  ${q} `)).trim();
  return a || def;
}
const yes = async (q, def = true) => /^y/i.test(await ask(`${q} ${def ? '[Y/n]' : '[y/N]'}`, def ? 'y' : 'n'));

function run(cmd, argv, opts = {}) {
  return spawnSync(cmd, argv, { stdio: 'inherit', shell: WIN && cmd === 'npm', cwd: REPO, ...opts }).status === 0;
}
function out(cmd, argv, opts = {}) {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', shell: WIN && cmd === 'npm', cwd: REPO, ...opts });
  return r.status === 0 ? (r.stdout || '').trim() : null;
}
const portOpen = port => new Promise(res => {
  const s = connect({ port, host: '127.0.0.1' }, () => { s.end(); res(true); });
  s.on('error', () => res(false));
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitPort(port, seconds) {
  for (let i = 0; i < seconds * 2; i++) { if (await portOpen(port)) return true; await sleep(500); }
  return false;
}

function findMongod() {
  const onPath = out(WIN ? 'where' : 'which', ['mongod']);
  if (onPath) return onPath.split(/\r?\n/)[0];
  if (WIN) {
    const base = 'C:\\Program Files\\MongoDB\\Server';
    if (!existsSync(base)) return null;
    const out2 = spawnSync('cmd', ['/c', 'dir', '/b', base], { encoding: 'utf8' }).stdout || '';
    return out2.split(/\r?\n/).filter(Boolean).sort((a, b) => parseFloat(b) - parseFloat(a))
      .map(v => join(base, v, 'bin', 'mongod.exe')).find(p => existsSync(p)) || null;
  }
  return ['/opt/homebrew/bin/mongod', '/usr/local/bin/mongod'].find(p => existsSync(p)) || null;
}

// The server's own copy of the MongoDB driver (installed in step 3).
const mongoClient = () => new (createRequire(join(REPO, 'server', 'package.json'))('mongodb').MongoClient)(`mongodb://127.0.0.1:${DB_PORT}/?directConnection=true`);

async function startDb(mongod) {
  if (await portOpen(DB_PORT)) { ok(`Demo database already running on port ${DB_PORT}`); return; }
  const data = join(HOME, 'db');
  mkdirSync(data, { recursive: true });
  spawn(mongod, ['--port', String(DB_PORT), '--dbpath', data, '--replSet', 'rs0', '--bind_ip', '127.0.0.1', '--logpath', join(HOME, 'mongod.log')],
    { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  if (!(await waitPort(DB_PORT, 30))) stop(`The demo database did not start. Its log is ${join(HOME, 'mongod.log')}`);
  ok(`Demo database started on port ${DB_PORT} (data in ${data})`);
}

async function initReplicaSet() {
  const client = mongoClient();
  await client.connect();
  const admin = client.db('admin');
  try { await admin.command({ replSetGetStatus: 1 }); }
  catch { await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${DB_PORT}` }] } }); }
  for (let i = 0; i < 60; i++) {
    if ((await admin.command({ hello: 1 })).isWritablePrimary) break;
    await sleep(500);
  }
  const users = await client.db('university_schedule').collection('users').estimatedDocumentCount().catch(() => 0);
  await client.close();
  ok('Replica set ready (the app needs it for transactions)');
  return users;
}

async function stopDb() {
  if (!(await portOpen(DB_PORT))) { console.log('The demo database is not running.'); return; }
  if (!existsSync(join(REPO, 'server', 'node_modules', 'mongodb'))) stop('Packages are not installed; restarting the computer also stops the database.');
  const client = mongoClient();
  await client.connect();
  await client.db('admin').command({ shutdown: 1 }).catch(() => {});
  await client.close().catch(() => {});
  console.log('Demo database stopped.');
}

// ---- server/.env keys: only empty ones are asked; values are never printed ----
const readEnv = text => Object.fromEntries([...text.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(m => [m[1], m[2].trim()]));
function setEnv(text, key, value) {
  const re = new RegExp(`^${key}=.*$`, 'm');
  return re.test(text) ? text.replace(re, () => `${key}=${value}`) : `${text.trimEnd()}\n${key}=${value}\n`;
}
async function keys() {
  run('npm', ['run', 'setup', '--silent']); // creates .env and server/.env when missing; never overwrites
  const path = join(REPO, 'server', '.env');
  if (!existsSync(path)) stop('server/.env could not be created (see the messages above).');
  let text = readFileSync(path, 'utf8');
  let env = readEnv(text);
  const fixed = [];
  if (!env.GOOGLE_CALENDAR_REDIRECT_URI) { text = setEnv(text, 'GOOGLE_CALENDAR_REDIRECT_URI', 'http://localhost:5173/schedule'); fixed.push('Google redirect address'); }
  if (Buffer.from(env.CALENDAR_TOKEN_KEY || '', 'base64').length !== 32) { text = setEnv(text, 'CALENDAR_TOKEN_KEY', randomBytes(32).toString('base64')); fixed.push('token encryption key'); }
  if (!env.UNIVERSITY_TIMEZONE) { text = setEnv(text, 'UNIVERSITY_TIMEZONE', 'Africa/Cairo'); fixed.push('time zone'); }
  if (fixed.length) ok(`Filled in: ${fixed.join(', ')}`);

  const wanted = [
    ['GOOGLE_CALENDAR_CLIENT_ID', 'Google OAuth client ID (Live Meetings: real Google Meet links)'],
    ['GOOGLE_CALENDAR_CLIENT_SECRET', 'Google OAuth client secret'],
    ['GEMINI_API_KEY', 'Gemini API key (AI Academic Path: explanations and Ask)'],
    ['STRIPE_SECRET_KEY', 'Stripe TEST secret key, starts with sk_test_ (extra-hours payments)'],
    ['MAIL_PASS', 'Team Gmail app password (password-reset emails; without it the code prints in this window)'],
  ];
  const missing = wanted.filter(([k]) => !env[k]);
  if (!missing.length) ok('All keys are set');
  else if (!AUTO) {
    console.log('  Paste each key and press Enter, or just press Enter to skip it. How to get them: docs/demo-setup.md.');
    console.log('  Keys stay only in this laptop\'s server/.env, which git never uploads.');
    for (const [k, label] of missing) {
      const v = await ask(`${label}:`);
      if (v) text = setEnv(text, k, v.replace(/\s+/g, k === 'MAIL_PASS' ? '' : ' ').trim());
    }
  }
  writeFileSync(path, text);
  env = readEnv(text);
  const off = wanted.filter(([k]) => !env[k]).map(([k]) => k);
  if (off.length) warn(`Not set (features that need them stay off): ${off.join(', ')}. Run this again any time to add them.`);
}

function openUrl(url) {
  if (WIN) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  else spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
}

function checklist() {
  console.log(`
${c.b('Ready. Demo accounts')} (passwords: README, "Database seeding")
  Normal window   http://localhost:5173   advisor@guc.edu.eg          Meetings: click "Connect Google" once
                  http://127.0.0.1:5173   coordinator@guc.edu.eg      Group Projects, Internship Verification, Exam Conflicts
                  http://[::1]:5173       ahmed.sherif@student...     Meetings
  Private window  http://localhost:5173   omar.fathy@student...       AI Academic Path
                  http://127.0.0.1:5173   mariam.said@student...      Group Projects
                  http://[::1]:5173       samy.elgedaily@student...   My Exam Timetable
  Each address keeps its own login, so six people stay signed in at once.
  Database: the demo MongoDB on port 27018 (the [setup] line above shows server/.env's own database, which the demo does not use).
  Guide and keys: docs/demo-setup.md
  Leave this window open while presenting. Ctrl+C stops the app.
`);
}

// ------------------------------------------------------------------------------------------------
const KNOWN = ['--yes', '--reset', '--setup-only', '--status', '--stop', '--help', '-h'];

async function main() {
  const unknown = [...args].filter(a => !KNOWN.includes(a));
  if (unknown.length) stop(`Unknown option ${unknown.join(' ')}. Run with --help to see the options.`);
  console.log(c.b('\nGUC Advising Hub · one-click demo setup') + (AUTO ? ' (no questions asked)\n' : '\n'));
  if (args.has('--help') || args.has('-h')) { console.log(HELP); return; }
  if (args.has('--stop')) { await stopDb(); return; }
  if (args.has('--status')) {
    for (const [p, what] of [[DB_PORT, 'demo database'], [5000, 'API server'], [5173, 'web app']]) {
      console.log(`  ${(await portOpen(p)) ? c.g('running') : c.y('stopped')}  ${what} (port ${p})`);
    }
    return;
  }

  step(1, 'Checking the tools');
  if (+process.versions.node.split('.')[0] < 20) stop(`Node.js ${process.versions.node} is too old. Install the LTS version from https://nodejs.org, then run this again.`);
  ok(`Node.js ${process.versions.node}`);
  const mongod = findMongod();
  if (!mongod) stop(WIN
    ? 'MongoDB Server is missing. Install "MongoDB Community Server" from https://www.mongodb.com/try/download/community (or run: winget install MongoDB.Server), then run this again.'
    : 'MongoDB is missing. Run: brew tap mongodb/brew && brew install mongodb-community   (Homebrew: https://brew.sh), then run this again.');
  ok(`MongoDB (${mongod})`);
  ok(`Project: ${REPO}`);
  // A running copy of the app would write to the database while it is being reset.
  for (const p of [5173, 5000]) if (await portOpen(p)) stop(`Port ${p} is already in use: another copy of the app is running. Press Ctrl+C in its window (or close it), then run this again.`);

  step(2, 'Getting the latest main');
  const branch = out('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!branch) warn('This folder is not a git clone, so it is used as it is.');
  else if (out('git', ['status', '--porcelain', '--untracked-files=no'])) warn(`There are unsaved changes, so the project stays on "${branch}" as it is.`);
  else if (branch !== 'main' && !(await yes(`You are on "${branch}". Switch to main for the demo?`, false))) ok(`Staying on "${branch}"`);
  else if ((branch === 'main' || run('git', ['switch', 'main', '--quiet'])) && run('git', ['pull', '--ff-only', '--quiet'])) {
    ok(`On main at ${out('git', ['log', '-1', '--format=%h %s'])}`);
  } else warn('Could not update main (offline?). Using the copy on this laptop.');

  step(3, 'Installing packages (a few minutes the first time)');
  if (!run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'])) stop('npm install failed in the project folder.');
  if (!run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: join(REPO, 'server') })) stop('npm install failed in the server folder.');
  ok('Packages installed');

  step(4, 'API keys');
  await keys();

  step(5, 'Demo database');
  await startDb(mongod);
  const users = await initReplicaSet();
  const env = { ...process.env, MONGODB_URI: DB_URI };
  if (users === 0 || args.has('--reset') || (!AUTO && await yes('Reset the demo data to its starting state? (You will need to connect Google again.)', false))) {
    const scripts = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).scripts || {};
    const seeds = scripts['demo:reset'] ? [['run', 'demo:reset']]
      : [['exec', '--', 'node', 'seed/seed.cjs'], ...['seed:academic-path', 'seed:meetings', 'seed:internships', 'seed:projects'].filter(s => scripts[s]).map(s => ['run', s])];
    for (const a of seeds) if (!run('npm', a, { env })) stop('Loading the demo data failed (see the messages above).');
    ok('Demo data loaded');
  } else ok('Kept the current data');

  if (args.has('--setup-only')) { rl?.close(); console.log('\nDEMO SETUP DONE (app not started). Start it with: npm run demo -- --yes'); return; }

  step(6, 'Starting the app');
  for (const p of [5173, 5000]) if (await portOpen(p)) stop(`Port ${p} is already in use: close the other copy of the app (or its terminal) and run this again.`);
  rl?.close();
  const app = spawn('npm', ['run', 'dev'], { cwd: REPO, env, stdio: 'inherit', shell: WIN });
  app.on('exit', code => process.exit(code ?? 0));
  if (!((await waitPort(5173, 120)) && (await waitPort(5000, 120)))) { warn('The app is taking long to start; check the messages above.'); return; }
  checklist();
  openUrl('http://localhost:5173');
  console.log('DEMO READY http://localhost:5173');
}

main().catch(e => stop(e?.message || String(e)));
