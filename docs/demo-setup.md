# Demo setup on any laptop

One command gets a Windows or Mac laptop ready to run every feature with the demo data.
It never touches your own MongoDB: it runs its own replica set on port **27018**, with its
data in `~/GUC-Advising-Hub-demo` (outside the repo).

## 1. Install the tools (once)

| Tool | Windows | Mac |
|---|---|---|
| Node.js LTS | https://nodejs.org or `winget install --id OpenJS.NodeJS.LTS` | https://nodejs.org or `brew install node` |
| Git | https://git-scm.com or `winget install --id Git.Git` | `xcode-select --install` or `brew install git` |
| MongoDB Community Server | https://www.mongodb.com/try/download/community or `winget install --id MongoDB.Server` | `brew tap mongodb/brew && brew install mongodb-community` |

Close and reopen the terminal after installing, so the new tools are found.

## 2. Run it

Clone the repo (or `git pull` on `main`), then either:

- double-click **`Start demo (Windows).cmd`** or **`Start demo (Mac).command`** in the repo root
  (if macOS refuses: open Terminal, type `bash `, drag the file in, press Enter), or
- run `npm run demo` in the repo root.

It goes through 6 steps and explains anything missing:

1. **Tools**: checks Node.js and MongoDB, and that the app is not already running.
2. **Latest main**: pulls `main`. Unsaved changes are never touched; on another branch it asks first.
3. **Packages**: `npm install` for the client and the server (a few minutes the first time).
4. **Keys**: creates `.env` and `server/.env` if missing, fills in the generated values, and asks only
   for the optional keys that are still empty (Enter skips). Keys stay in `server/.env`, which git ignores.
5. **Database**: starts the demo MongoDB and loads the demo data the first time (`--reset` reloads it).
6. **App**: starts http://localhost:5173 and prints the demo accounts. Keep the window open; Ctrl+C stops it.

Running it again is safe: it only does what is missing and keeps the data unless you ask to reset it.

| Command | What it does |
|---|---|
| `npm run demo` | Set up and start (asks questions in a terminal) |
| `npm run demo -- --yes` | Same, with no questions (keeps keys and data as they are) |
| `npm run demo -- --reset` | Reload the demo data first (removes the Google connection; connect again after) |
| `npm run demo -- --setup-only` | Everything except starting the app |
| `npm run demo:status` | Shows whether the demo database, API and web app are running |
| `npm run demo:stop` | Stops the demo database |

## 3. Optional keys

The app runs without them; only the feature named stays off. Put them in `server/.env`, or run the
setup again and paste them when asked. Never commit or share them.

| Key in `server/.env` | Turns on | How to get it |
|---|---|---|
| `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET` | Real Google Meet links on Meetings, Google Calendar sync | console.cloud.google.com → new project → enable **Google Calendar API** → OAuth consent screen: External, add your own Gmail as a **test user** → Credentials → Create OAuth client ID → **Web application**, with two authorized redirect URIs: `http://localhost:5173/schedule` and `http://localhost:5173/meetings`. Free, no card. Details: [calendar-integrations.md](calendar-integrations.md). |
| `GEMINI_API_KEY` | AI Academic Path explanations and questions | https://aistudio.google.com → **Get API key**. The free tier is enough. |
| `STRIPE_SECRET_KEY` | Extra-hours payments | A **test** key (`sk_test_…`) from dashboard.stripe.com in test mode. Never a live key. |
| `MAIL_PASS` | Password-reset emails | The team's Gmail app password. Without it the reset code is printed in the server window. |

After adding Google keys: sign in as `advisor@guc.edu.eg` on **http://localhost:5173** (Google only
accepts `localhost`), open **Meetings**, click **Connect Google**, sign in with the test-user account
and tick the Calendar box. A data reset removes this connection.

## 4. Signing in

Passwords are in the README, "Database seeding" (staff: `password123`). One browser window keeps one
login per address, and `localhost:5173`, `127.0.0.1:5173` and `[::1]:5173` count as different
addresses, as does a private window. So up to six accounts can stay signed in at once.

## Troubleshooting

| Message | Fix |
|---|---|
| `Port 5173/5000 is already in use` | Another copy of the app is running: press Ctrl+C in its window, or close it, then run again. |
| `MongoDB Server is missing` | Install it (table above), reopen the terminal, run again. |
| `The demo database did not start` | Read `~/GUC-Advising-Hub-demo/mongod.log`. Restarting the laptop clears a stuck one. |
| `npm install failed` | Check the internet connection and run again. |
| Google says `redirect_uri_mismatch` | The OAuth client is missing one of the two redirect URIs above, or you are not on `localhost`. |
| Google says the app is not verified or access is blocked | Add your Gmail as a test user on the OAuth consent screen. |
