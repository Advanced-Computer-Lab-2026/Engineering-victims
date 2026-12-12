<h1 align="center">University Schedule Management System</h1>

<p align="center">
  <em>A full-stack MERN platform for managing university schedules, advising workflows, course offerings, and academic finances.</em>
</p>

<p align="center">
  <a href="https://skillicons.dev">
    <img src="https://skillicons.dev/icons?i=mongodb,express,react,nodejs,vite,ts,js,html,css,tailwind,git,github,postman,vscode,npm" />
  </a>
</p>

<p align="center">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-blue?style=for-the-badge" />
  <img alt="Version" src="https://img.shields.io/badge/version-1.0.0-blueviolet?style=for-the-badge" />
  <img alt="PRs" src="https://img.shields.io/badge/PRs-welcome-brightgreen?style=for-the-badge" />
  <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D18-339933?style=for-the-badge&logo=node.js&logoColor=white" />
</p>

---

## Table of Contents

- [Overview](#overview)
- [UI/UX Principles](#uiux-principles)
- [Motivation](#motivation)
- [Build Status](#build-status)
- [Screenshots](#screenshots)
- [Tech Stack](#tech-stack)
- [Features](#features)
- [Project Structure](#project-structure)
- [Code Style](#code-style)
- [Code Examples](#code-examples)
- [Installation](#installation)
- [Running the app](#running-the-app)
- [Environment Variables](#environment-variables)
- [API Reference](#api-reference)
- [Tests](#tests)
- [Contribute](#contribute)
- [Credits](#credits)
- [License](#license)

---

## Overview

The **University Schedule Management System** is a full-stack web application that centralizes how universities handle course registration, academic advising, schedule building, and student finances.

It replaces the fragmented mix of spreadsheets, email threads, and manual advisor effort with a single platform that enforces academic rules automatically — prerequisites, credit-hour limits, probation allowances, seat capacity, timetable clashes, and deadlines.

### Who it's for

| Role | What they get |
|---|---|
| **Student** | Weekly schedule, course swaps, slot-change requests, wallet, payments |
| **Advisor** | Assigned-student roster ("My Students"), draft schedule builder, validation engine, graduation planning |
| **Coordinator** | Review queues, approval workflows, financial oversight |
| **Administrator** | Course catalogue, offerings, terms, user management |

---

## UI/UX Principles

The UI/UX workshop brief expands on these principles, and the rationale behind
each shipped decision is recorded in [`decisions/`](./decisions):

- **Design around the user's journey.** Identify who is using a screen, their goal, what they need to know, and the next step—not just the list of requirements.
- **Make hierarchy and consistency deliberate.** Use one clear primary action per area, cards for independent items rather than decoration, and shared design tokens for color, type, spacing, and shape.
- **Reveal complexity progressively.** Prioritize frequent controls, keep less-used options easy to find, and make important actions discoverable without relying on hover.
- **Fit the layout to the task and device.** Group form fields with useful examples; give complex work room; adapt schedules and dense data for their purpose instead of simply shrinking desktop layouts.
- **Design beyond the happy path.** Provide clear loading, success, conflict, and error feedback, and tell users what happened and what they can do next.
- **Use AI as a collaborator.** Give it the user, goal, requirements, and constraints; compare alternatives and trade-offs; justify the choice; reuse the design system; and verify real scenarios. The designer owns the decision.

---

## Motivation

Universities manage thousands of students across multiple faculties, majors, and semesters. Registration, advising, and scheduling are typically spread across disconnected tools — causing mistakes, delays, and endless back-and-forth between students and advisors.

This project solves that by providing:

- **A single source of truth** for courses, offerings, and schedules
- **Automated enforcement** of academic rules and deadlines
- **Role-aware workflows** for students, advisors, coordinators, and admins
- **Full auditability** of every scheduling action
- **Integrated finance** for extra hours, payments, and refunds

The result is faster advising, fewer errors, and complete visibility for everyone involved.

---

## Build Status

**Active development — the `main` branch is the evaluable version.** Every
feature listed below is wired end to end (React screen → Express route →
MongoDB), and the seeded dataset exercises both the success and the failure path
of each workflow. It is not a finished production product, and these limitations
are known:

| Area | Current limitation |
| --- | --- |
| MongoDB transactions | Slot-change submission and decisions, schedule processing and reopening run inside a transaction, so they need a replica set. Atlas is one; a standalone local `mongod` refuses them (see [Troubleshooting](#troubleshooting)). |
| Google Calendar / Meet | Calendar sync and automatic Meet links need OAuth client credentials in `server/.env` **and** a one-off sign-in per Google account. With blank credentials the feature is listed but disabled, and a pasted Meet / Zoom / Teams link can be used instead. |
| Stripe | Only sandbox keys are configured. Live payments, Stripe-side refunds and the production webhook are not enabled. |
| Email | Password reset and notification email need a Gmail app password in `MAIL_PASS`. When it is blank the endpoints still answer, but nothing is sent. |
| Hosting | The project runs locally (Vite + Express). There is no CI pipeline and no deployment target, so `npm run build` produces a static bundle with no server configured. |
| Data | Everything is demo data. The seeded students, grades, standings, payments and requests are fictional and are rebuilt by the seed scripts. |
| API tests | No Postman collection is committed; the checked-in suite is Jest in `server/__tests__`. |
| AI Academic Path | The routes and dates come from the academic rules, but they are estimates: real offerings and seat availability can move them. The bachelor thesis is planned as one full-load Winter or Spring semester (a student already in semester 8 is taken to be writing it now), and it waits until a projected GPA of 3.70 is reached, assuming a B in every course still to come. Electives and the seminar are placeholders from the curriculum sheet (the catalogue lists none), and the compulsory internship is not planned. Summer rounds follow an assumed pattern (Round 1 usually runs the Winter courses, Round 2 the Spring ones; any other round only opens if enough students register), so Summer and makeup routes are shown as "if" routes and never recommended. The makeup fees come from the 2025/2026 price policy, which differs from the older makeup regulations (free attempts, LE 1,000 / 2,000); makeups for courses failed in Summer are not modelled. The Gemini explanations need `GEMINI_API_KEY`; without a key, or when the free tier answers 429 / 503, the page shows the computed explanation instead. |
| Fixed scope | The app targets one university's structure (GUC majors, semesters, grading). Multi-faculty or multi-tenant use is not implemented. |

---

## Screenshots

Eight screens from the seeded demo, captured at 1440×900 in the light theme.

| Sign in | Weekly schedule |
|---|---|
| ![Sign in](./docs/screenshots/login.png) | ![Weekly schedule](./docs/screenshots/schedule.png) |

| Course catalogue (Administrator) | My Students (Advisor) |
|---|---|
| ![Course catalogue](./docs/screenshots/catalogue.png) | ![My Students](./docs/screenshots/advising.png) |

| Pending-Work dashboard (Coordinator) | Advising meetings |
|---|---|
| ![Pending-Work dashboard](./docs/screenshots/dashboard.png) | ![Meetings](./docs/screenshots/meetings.png) |

| Academic history | Installment billing |
|---|---|
| ![Academic history](./docs/screenshots/academic-history.png) | ![Installment billing](./docs/screenshots/billing.png) |

> All screenshots are of seeded demo data, not mockups; names and figures come
> from the current evaluation snapshot.

---

## Tech Stack

<p align="left">
  <a href="https://skillicons.dev">
    <img src="https://skillicons.dev/icons?i=mongodb,express,react,nodejs,vite,ts,js,html,css,tailwind,git,github,postman,vscode" />
  </a>
</p>

### Frontend
- **React 18 + React Router** — screens, route guards and role-aware navigation
- **Vite** — dev server and production bundler
- **TypeScript** (strict) — types across the client
- **Tailwind CSS** — utility styling over the tokens in `brand.css`
- **Public Sans** (`@fontsource-variable/public-sans`) — self-hosted brand font
- **Lucide React** — icon set
- **jsPDF + jspdf-autotable** — client-side schedule and report PDFs
- **clsx + tailwind-merge** — conditional class composition

### Backend
- **Node.js + Express 4** — REST API
- **Mongoose 8** — schemas, indexes, transactions
- **JWT (`jsonwebtoken`) + `bcryptjs`** — sessions and password hashing
- **Zod** — request validation
- **PDFKit** — server-side academic-history and document PDFs
- **Nodemailer** — outbound email over Gmail SMTP
- **Stripe SDK** — hosted checkout, refunds and webhooks

### Database
- **MongoDB** — document store (Atlas or a local replica set)
- **Mongoose** — ODM, schemas, indexes, transactions

### Integrations
- **Google Calendar API** and **Google Meet** (OAuth 2.0)
- **Gmail SMTP** — reset codes, password changes, meeting and probation email
- **Stripe** — sandbox payments for extra-hours requests
- **Google Gemini API** (`gemini-3.5-flash-lite` by default, plain `fetch`, no SDK) — wording for the AI Academic Path explanations

### Tooling & testing
- **Jest + Supertest + mongodb-memory-server** — API and rule tests
- **Node's built-in test runner** (`node --test`) — client logic tests
- **Git + GitHub** — branch per feature and pull requests into `main`
- **Postman** — manual API checks
- **VS Code**, **concurrently**, **nodemon**

---

## Features

### Authentication & Users
- GUC email + password login (no sign-up)
- Role-based access control (Student, Advisor, Coordinator, Administrator)
- One-time password reset via email
- Role-scoped profile views
- In-app notifications with mark-as-read

### Interface
- Light, dark or system theme, applied before first paint so there is no flash
- One role-aware sidebar and dashboard, both generated from `src/lib/navigation.ts`
- Profile faces and department colours so long lists stay scannable
- Consistent loading, empty, error and confirmation states on every screen

### Academic Administration
- Course catalogue CRUD (code, name, credits, type, faculty/major, prerequisites)
- CSV bulk import with row-level validation and atomic rollback
- Academic term creation with registration/advising deadlines
- Course offerings with lecture/tutorial/lab slot groups
- Offering duplication across terms
- Publish/unpublish offerings
- Standard schedule template creation per major/semester/group

### Scheduling
- Weekly calendar view (course code, name, slots, rooms, instructors, next class,
  credit hours, department colours)
- Registered courses with credit hours
- Slot details per course
- Course slot availability, with seats left per lecture, tutorial and lab group
- PDF download/print of processed schedule
- Eligible whole-schedule swap groups
- Swap request submission, completion, withdrawal, expiry
- Slot-change requests with advisor/coordinator approval

### Advising Workflow
- Advisor assignment and reassignment
- Draft schedule creation with preferences
- Mandatory course selection & removal requests
- Validation engine (prerequisites, clashes, capacity, credit limits)
- Ready for Review → Process → Reopen lifecycle
- Graduation plans across the next Winter, Spring and Summer terms, with
  prerequisite ordering, private Advisor drafts, and Coordinator review,
  acceptance or rejection with a response note
- Graduation-plan credit-hour limits follow the student's semester allowance
  from req 59 (34 for semesters 3-4, 30 for 5-6, 28 for 7, 24 from 8 on, minus
  25% rounded up on probation), one limit per plan term
- Exit-exam requests for a student's single remaining failed course, including
  Coordinator approval or rejection and a response visible to the Advisor and
  the student
- Accepted graduation plans visible to the Advising Student
- Scheduling preferences per term, ranked by the student and kept as wishes, not
  hard rules (preferred/avoided days, time ranges and groups, day off)

### Advising Meetings
- Advisors and Coordinators schedule 15–90 minute online meetings with an
  Advising Student
- Automatic Google Meet link when the organizer has connected a Google account,
  or a pasted Meet / Zoom / Teams link as the fallback
- Upcoming meetings with a join link on both sides, plus cancellation with a
  notification and an email

### AI Academic Path (Sprint 3 extra feature)
- Normal and Advising Students compare **routes to graduation** and see **when they could
  finish** under each: Fastest (full allowance), Balanced (about 80% load) and
  Curriculum pace (never before a course's recommended semester)
- **"If things go your way" routes**, never recommended: Fastest with Summer
  (a likely finish and a best case that needs enough students to register),
  and, for a course failed in the last finished term, the first and the second
  makeup exam
- **"Take these first"**: the retake, the gateway courses and the Winter-only
  or Spring-only courses that cost a year if missed, each with its reason
- Warnings from the study regulations: 60% minimum load, the 65% duration
  extension, the 3.70 graduation GPA, probation recovery, the repeat limit (a
  failed course may be repeated at most 2 more times) and the Summer internship
- The **bachelor thesis** is placed as a full-load Winter or Spring semester
  (semester 8 or later, once the student is eligible: at most two missing core
  courses and two missing humanities, RPW 401 passed, and a cumulative GPA of
  3.70 or better), in whichever eligible semester lets the student finish
  earliest. Because a future GPA cannot be known, every course still to come is
  assumed to earn a B, and the thesis waits if that is not enough
- **Four electives and the seminar** (from the curriculum sheet) are planned as
  placeholders the student chooses later; electives already taken are subtracted
- Two **thesis routes** for students close to it: **courses beside the thesis**
  (at most 2 core plus a German or humanity course, charged as extra hours, not
  on probation; the Summer route also takes them, as an optional extra that is
  kept only when it finishes sooner) and **"If the thesis is repeated"**, a setback that shows what a
  failed thesis would cost. A student who meets the conditions is also told they
  may write the thesis abroad (GPA 2.5 or better, German level 4)
- **Ask about your path**: the student types a question ("What if I fail CSEN 301
  again?", "Can I graduate by June 2029?") and Gemini answers from their own
  computed routes and the regulation facts. An answer that names a course or
  date outside the plan is withheld; questions are limited to 10 per 10 minutes
  per student, and without a key the box says the assistant is off
- An **Advisor exception** route, for a failed prerequisite: with a passing
  coursework mark (at least D) the courses that wait on it may start before it
  is passed
- The routes are built by a **rules engine** (seasons, prerequisites, the
  Req 59 credit allowance, Summer: 10 hours and 3 courses per round, 12 hours
  with an accepted graduation plan). **Gemini only writes the explanations**,
  and its text is checked against the computed data: an unknown course code or
  date is dropped. Without a key the page shows computed text
- Hours bar, "Show all N semesters", a sticky route bar, a skeleton while it
  loads and a plain "From your record" / "Explained by Gemini" label on every
  block (see `decisions/010-ai-academic-path.md`)

### Academic Records
- Term-by-term academic history: courses, grades, credit hours, GPA and standing
- Academic-year transcript with Winter, Spring, Summer and makeup results
- PDF download of both the history and the transcript
- Semester standing finalization with probation history, warnings and dismissal
  emails

### Financial
- Wallet balance and transaction history
- Extra-hours request → approval → settlement
- Pay now (wallet or sandbox gateway) or defer to installment
- Refund and cancellation flow
- Financial records list, search, filter, export
- University tuition installments: staff-created plans, per-student assignment,
  a ledger of payments and adjustments, and deferred extra-hours charges folded
  into the next installment
- Student "My Installments" view of due amounts, payments and adjustments

### Reporting & Audit
- Coordinator pending-work dashboard
- Schedule activity history (auto-recorded)
- Search, filter, export audit logs
- Notifications for every workflow event

### Student Directory (Coordinator / Administrator / Advisor)
- Every GUC student with their workflow status, blocking step and last update
- Search by student ID, full name or GUC email
- Filter by type, advisor, major, semester, standing, status, blocking step, account
- Open one student's full details from the results
- Administrator can activate or deactivate an account
- An Advisor gets the same list, drawer and filters, but scoped server-side to
  the students assigned to them — the scope is applied after the query is
  built, so `?assignedAdvisor=` cannot widen it, and the detail route rejects
  any student who is not assigned to the signed-in advisor. Advisor assignment,
  directory statistics and the advisor dropdown stay Coordinator/Administrator
  only.

### External Integrations
- Google Calendar sync via OAuth (`configured` is read from the env; each
  student connects their own Google account once, then syncs a processed
  schedule)
- Email notifications over Gmail SMTP (reset codes, password changes, advisor add/remove)
- Extra-hours payments through Stripe hosted checkout, wallet balance or
  deferral to the next installment, with refunds and a webhook for gateway results

---

## Project Structure

```text
university-schedule-management/
├── src/                         # React + Vite frontend (TypeScript)
│   ├── components/              # Layout, drawers, workflow steps, shared widgets
│   │   └── ui/                  # Button, Input, Card, Badge, Dialog, StatusPill, ...
│   ├── hooks/                   # useSession, useTheme, usePageTitle, useUnreadCount
│   ├── lib/                     # api client, per-domain services, navigation, types
│   ├── pages/                   # One component per route
│   ├── index.css                # Public Sans, design tokens, base styles
│   └── main.tsx                 # Router and route guards
├── server/                      # Express + Node backend
│   ├── __tests__/               # Jest + Supertest suites
│   ├── config/                  # Env bootstrap, seed data, course catalogue
│   ├── controllers/             # Route handlers
│   ├── middleware/              # authenticate + requireRole
│   ├── models/                  # Mongoose schemas
│   ├── routes/                  # Express routers
│   ├── services/                # Rules, workflows, payments, calendar, email
│   ├── seed/                    # Payment fixtures used by the tests
│   └── server.js
├── seed/
│   ├── seed.cjs                 # Rebuild the demo dataset
│   ├── seed-atlas-baseline.cjs  # Restore the captured Atlas snapshot
│   └── seed-m2-complete.cjs     # Baseline plus Milestone 2 evaluation data
├── scripts/                     # Env setup, demo setup, smoke tests, seed verification
├── docs/                        # Calendar integration and demo setup guides
├── decisions/                   # One record per UI/UX decision
├── .env.example
├── Start demo (Windows).cmd     # One-click demo setup (Mac: Start demo (Mac).command)
├── package.json
└── README.md
```

## Code Style

The two halves of the app follow the conventions of their own ecosystem, and
files keep a predictable shape so a reviewer can find things quickly.

| Layer | Convention |
| --- | --- |
| React components | `PascalCase.tsx`, one component per file, function components only |
| Hooks and client services | `useSomething.ts` / `somethingService.ts`, named exports |
| Backend files | `<domain><Role>.js` — `courseController.js`, `slotChangeRequestRoutes.js` |
| Mongoose models | `PascalCase.js`, singular — `ExtraHoursRequest.js`, `SemesterStanding.js` |
| Variables and functions | `camelCase`; booleans read as predicates (`isActive`, `hasConflict`) |
| Module constants | `SCREAMING_SNAKE_CASE` when shared (`MAX_DAYS_AHEAD`, `GRADE_POINTS`) |
| Modules | CommonJS on the server (`require` / `exports`), ES modules on the client |
| Formatting | 2-space indentation and semicolons throughout; quote style follows the file |
| HTTP | Plural nouns; the verb describes the action (`PATCH /slot-change-requests/:id/approve`) |
| Errors | `Error` carrying a `status`, so a route returns the right code and a user-ready message |
| Types | TypeScript `strict` with `noUnusedLocals` and `noUnusedParameters` |

Rules the code follows rather than a formatter enforces:

- The client never reaches the database directly. Every read and write goes
  through `src/lib/<domain>Service.ts`, which calls `apiFetch`, so error
  handling, the bearer token and the 401 session-expired event live in one place.
- Routes that need a signed-in user run `authenticate`; role-limited routes add
  `requireRole(...)`. Role-sensitive handlers re-read the account, so a stale
  token cannot keep privileges after a role or `isActive` change.
- Shared primitives live in `src/components/ui`; pages compose them instead of
  re-inventing buttons, inputs, dialogs or banners.
- Colours, type and spacing come from the tokens in `brand.css`; no ad-hoc
  palette is introduced in a component.
- Comments explain *why* a rule exists, not *what* the next line does.

## Code Examples

**1. Role guard (`server/middleware/authMiddleware.js`)** — authentication and
authorisation are separate, and a wrong role is a 403, not a 401.

```js
module.exports.requireRole = (...roles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: 'Authentication required' });
  }
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({
      message: `This action is restricted to: ${roles.join(', ')}.`,
    });
  }
  next();
};
```

**2. Role-scoped routes (`server/routes/academicHistoryRoutes.js`)** — `/me`
routes come first so the word "me" is never read as an id, and staff routes are
separated by role.

```js
router.get('/me', authenticate, requireRole('Student'), academicHistoryController.getMyHistory);
router.get('/me/pdf', authenticate, requireRole('Student'), academicHistoryController.downloadMyHistoryPdf);
router.get(
  '/:studentId',
  authenticate,
  requireRole('Advisor', 'Coordinator'),
  academicHistoryController.getStudentHistory
);
```

**3. Conflict rules (`server/services/conflictService.js`)** — instructor and
room clashes are filtered in the query, then checked precisely in JavaScript.

```js
exports.checkSlotConflict = async (slotData, excludeSlotId = null) => {
  const { instructorId, roomId, dayOfWeek, startTime, endTime } = slotData;

  const instructorConflict = await CourseSlot.findOne({
    _id: { $ne: excludeSlotId },
    instructorId,
    dayOfWeek,
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  });

  if (instructorConflict &&
      timesOverlap(startTime, endTime, instructorConflict.startTime, instructorConflict.endTime)) {
    throw conflictError(`Instructor is already assigned to another slot on ${dayOfWeek} at this time.`, 409);
  }

  // ...the same query and precise check for roomId, then:
  return true;
};
```

**4. One fetch wrapper (`src/lib/api.ts`)** — components never inspect raw
responses; a dead backend and a rejected token each get a specific behaviour.

```ts
export const apiFetch = async <T>(path: string, options: RequestInit = {}): Promise<T> => {
  let response: Response;

  try {
    response = await fetch(apiUrl(path), {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
        ...(options.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  }

  if (response.status === 204) return undefined as T;

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError('The server returned an unexpected response.', response.status);
  }

  const data = payload as { message?: string };
  if (!response.ok) {
    if (response.status === 401 && !isCredentialRequest(path) && localStorage.getItem('token')) {
      window.dispatchEvent(new CustomEvent('session-expired'));
    }
    throw new ApiError(data.message || `Request failed with status ${response.status}`, response.status, payload);
  }
  return payload as T;
};
```

**5. A shared session (`src/hooks/useSession.ts`)** — one `/api/auth/me` request
per token, shared by every consumer through a module-level store.

```ts
const store = createSessionStore<SessionUser>({
  readToken: () => localStorage.getItem(TOKEN_KEY),
  clearToken: () => localStorage.removeItem(TOKEN_KEY),
  fetchUser: async () => (await apiFetch<{ user: SessionUser }>('/api/auth/me')).user,
});
```

**6. A route test (`server/__tests__/walletView.test.js`)** — Supertest mounts
only the router under test, so the assertion is about this route and its rules.

```js
test('FR89 own wallet and full history include direction, amount, date, references and resulting balance', async () => {
  const result = await http(app).get('/wallet/me').set('Authorization', auth());
  expect(result.status).toBe(200); expect(result.body.wallet.balance).toBe(300);
  expect(result.body.summary).toEqual({ totalCredits: 500, totalDebits: 200, count: 2 });
  expect(result.body.transactions[0]).toMatchObject({ direction: 'Debit', amount: 200, balanceAfter: 300 });
  expect(result.headers['cache-control']).toBe('no-store');
});
```

## Installation

### One-click demo setup

The quickest way to run everything on any Windows or Mac laptop:

1. Install [Node.js LTS](https://nodejs.org), [Git](https://git-scm.com) and
   [MongoDB Community Server](https://www.mongodb.com/try/download/community)
   (Mac: `brew tap mongodb/brew && brew install mongodb-community`).
2. Clone this repo (or `git pull` on `main`).
3. Double-click **`Start demo (Windows).cmd`**, or **`Start demo (Mac).command`** on a Mac.

It updates `main`, installs the packages, creates the env files, asks for any
missing optional keys (Google Meet, Gemini, Stripe test, team mail; Enter skips),
starts its own MongoDB replica set on port **27018** (your own MongoDB is not
touched), loads the demo data and opens http://localhost:5173.
The full guide, with how to get each key and troubleshooting, is
[`docs/demo-setup.md`](docs/demo-setup.md).

From a terminal (or an AI assistant): `npm run demo` does the same; `npm run demo -- --yes`
asks no questions, `--reset` reloads the demo data, `npm run demo:status` and
`npm run demo:stop` check and stop it. Step-by-step notes for AI assistants are in
[`AGENTS.md`](AGENTS.md#demo-setup-people-and-ai-assistants).

### Manual setup

Prerequisites: **Node.js 18+** and npm, plus a **MongoDB replica set** — either a
MongoDB Atlas cluster or a local `mongod` started with `--replSet` (the scheduling
workflows use transactions, see [Troubleshooting](#troubleshooting)).

```bash
# 1. Install dependencies for the frontend and the backend
npm install
npm install --prefix server

# 2. Create any missing env files (.env and server/.env).
#    This also generates a JWT secret and a local MongoDB connection string.
npm run setup
```

`npm run setup` never overwrites existing files. To point at MongoDB Atlas instead
of a local database, edit `MONGODB_URI` in `server/.env`.

## Running the app

The client and server are two separate processes:

```bash
# Run 1 - API server (http://localhost:5000 by default)
npm run dev:server

# Run 2 - Vite dev server (http://localhost:5173)
npm run dev:client
```

Or start both at once with prefixed logs:

```bash
npm run dev
```

By default the Vite dev server proxies `/api/*` to `VITE_API_PROXY_TARGET`, so the
app calls relative URLs in development and there is no CORS setup to maintain.
Keep that value in sync with `PORT` in `server/.env`.

If the two processes are on **different machines** — the client under WSL and the
API on Windows, for example — the proxy cannot be used, because WSL has no route
to the Windows host. Set an absolute `VITE_API_URL` instead and the browser
talks to the API directly; the server already sends permissive CORS headers:

```bash
# .env
VITE_API_URL=http://localhost:8000
```

### Database seeding

The server seeds **only when the database is empty**. A first run against a
fresh database populates it; every run after that is left exactly as it is, so
restarting the server — or saving a file, which makes `nodemon` restart it —
never destroys data.

To wipe and rebuild the demo data on purpose:

```bash
node seed/seed.cjs
```

The same rebuild is reachable by an Administrator at `GET /api/auth/seed`.
To add or refresh only the six tagged future advising-meeting fixtures in an
already-initialized database, run:

```bash
npm run seed:meetings
```

This additive command requires `MONGODB_URI` in `server/.env`, checks for the
initialized demo accounts, and does not clear other records or create Google
Calendar events.

On startup, the server fills in synthetic course history for seeded Normal
Student demo accounts that have no records, using their major and current
semester. It skips students with existing history and never deletes or
overwrites course records.

Two further seeders reproduce the evaluation snapshots used during Milestone 2
rather than the demo dataset, and both accept `--uri`:

```bash
node seed/seed-atlas-baseline.cjs   # the captured Atlas baseline (30 accounts)
node seed/seed-m2-complete.cjs      # baseline plus the Milestone 2 data
```

To confirm both halves of the empty-database rule against a throwaway database —
a fresh one gets seeded, a populated one is left alone, and the wipe route stays
shut for everyone else — run:

```bash
node scripts/verify-seed-guard.cjs
```

Seeded logins from `node seed/seed.cjs` — 26 accounts:

| Role | Email | Password | Why this account exists |
| --- | --- | --- | --- |
| Advisor | `mona.adel@guc.edu.eg` | `password123` | Holds advising students |
| Advisor | `karim.fahmy@guc.edu.eg` | `password123` | Holds advising students |
| Advisor | `advisor@guc.edu.eg` | `password123` | Holds advising students |
| Advisor | `hind.rashwan@guc.edu.eg` | `password123` | **No** assigned students, so *Remove advisor* can succeed |
| Advisor | `meriam.khalifa@guc.edu.eg` | `password123` | Additional seeded Advisor account |
| Coordinator | `coordinator@guc.edu.eg` | `password123` | Primary coordinator |
| Coordinator | `rania.hosny@guc.edu.eg` | `password123` | Spare account, so *Add advisor* has something to promote without destroying a demo login |
| Administrator | `admin@guc.edu.eg` | `password123` | Full access, and the `createdBy` on every term and course |

Every student in the base seed also gets a login account — passwords follow
`FirstnameLastname2006`:

| Student type | Email | Password |
| --- | --- | --- |
| Normal | `samy.elgedaily@student.guc.edu.eg` | `SamyElgedaily2006` |
| Normal | `mariam.fouad@student.guc.edu.eg` | `MariamFouad2006` |
| Normal | `zeyad.tarek@student.guc.edu.eg` | `ZeyadTarek2006` |
| Normal | `farida.wagdy@student.guc.edu.eg` | `FaridaWagdy2006` |
| Normal | `youssef.kamal@student.guc.edu.eg` | `YoussefKamal2006` |
| Advising | `laila.hassan@student.guc.edu.eg` | `LailaHassan2006` |
| Advising | `omar.nabil@student.guc.edu.eg` | `OmarNabil2006` |
| Advising | `salma.ibrahim@student.guc.edu.eg` | `SalmaIbrahim2006` |
| Advising | `rana.adel@student.guc.edu.eg` | `RanaAdel2006` |
| Advising | `ahmed.sherif@student.guc.edu.eg` | `AhmedSherif2006` |
| Advising | `hana.mahmoud@student.guc.edu.eg` | `HanaMahmoud2006` |
| Advising | `mariam.said@student.guc.edu.eg` | `MariamSaid2006` |
| Advising | `tamer.lotfy@student.guc.edu.eg` | `TamerLotfy2006` |
| Advising | `karim.emad@student.guc.edu.eg` | `KarimEmad2006` |
| Advising | `nour.elsayed@student.guc.edu.eg` | `NourElsayed2006` |
| Advising | `dina.mostafa@student.guc.edu.eg` | `DinaMostafa2006` |
| Advising | `hassan.rifaat@student.guc.edu.eg` | `HassanRifaat2006` |
| Advising | `yasmin.adly@student.guc.edu.eg` | `YasminAdly2006` |

`youssef.kamal@student.guc.edu.eg` is seeded deactivated in **both** the
directory and the login record, so his login is rejected with "account is
currently inactive" — useful for exercising that path.

### Evaluation snapshot accounts (`seed-m2-complete.cjs`)

The Milestone 2 seeder restores the captured Atlas baseline and then adds the
evaluation students, so a snapshot database holds **108 accounts**: 1 Administrator,
2 Coordinators, 5 Advisors and 100 Students (99 active). The staff logins and the
18 students above are part of it; the other **82 students** are listed below. They
follow the same `FirstnameLastname2006` rule (hyphens are dropped) and are all
active. The same list is exported as
[`FINAL_SEED_ACCOUNTS.xlsx`](./FINAL_SEED_ACCOUNTS.xlsx), together with the
Milestone 2 requirement matrix.

<details>
<summary>All 82 additional student accounts</summary>

| Name | Email | Password | Type |
| --- | --- | --- | --- |
| Adam Sherif | `adam.sherif@student.guc.edu.eg` | `AdamSherif2006` | Advising |
| Adham Metwaly | `adham.metwaly@student.guc.edu.eg` | `AdhamMetwaly2006` | Advising |
| Adham Samir | `adham.samir@student.guc.edu.eg` | `AdhamSamir2006` | Advising |
| Ali Mostafa | `ali.mostafa@student.guc.edu.eg` | `AliMostafa2006` | Advising |
| Alyaa Samir | `alyaa.samir@student.guc.edu.eg` | `AlyaaSamir2006` | Advising |
| Bassel Sherif | `bassel.sherif@student.guc.edu.eg` | `BasselSherif2006` | Advising |
| Bassem Adel | `bassem.adel@student.guc.edu.eg` | `BassemAdel2006` | Advising |
| Dalia Fathy | `dalia.fathy@student.guc.edu.eg` | `DaliaFathy2006` | Advising |
| Dina Wagdy | `dina.wagdy@student.guc.edu.eg` | `DinaWagdy2006` | Advising |
| Farah Gamal | `farah.gamal@student.guc.edu.eg` | `FarahGamal2006` | Advising |
| Farah Nabil | `farah.nabil@student.guc.edu.eg` | `FarahNabil2006` | Advising |
| Habiba Wael | `habiba.wael@student.guc.edu.eg` | `HabibaWael2006` | Advising |
| Hager Khaled | `hager.khaled@student.guc.edu.eg` | `HagerKhaled2006` | Advising |
| Hazem Tarek | `hazem.tarek@student.guc.edu.eg` | `HazemTarek2006` | Advising |
| Heba Nassar | `heba.nassar@student.guc.edu.eg` | `HebaNassar2006` | Advising |
| Heba Sherif | `heba.sherif@student.guc.edu.eg` | `HebaSherif2006` | Advising |
| Hoda Fathy | `hoda.fathy@student.guc.edu.eg` | `HodaFathy2006` | Advising |
| Hossam Eldin | `hossam.eldin@student.guc.edu.eg` | `HossamEldin2006` | Advising |
| Jana Khaled | `jana.khaled@student.guc.edu.eg` | `JanaKhaled2006` | Advising |
| Jana Samir | `jana.samir@student.guc.edu.eg` | `JanaSamir2006` | Advising |
| Jana Tarek | `jana.tarek@student.guc.edu.eg` | `JanaTarek2006` | Advising |
| Kareem Adel | `kareem.adel@student.guc.edu.eg` | `KareemAdel2006` | Advising |
| Kareem Samir | `kareem.samir@student.guc.edu.eg` | `KareemSamir2006` | Advising |
| Karim Nasser | `karim.nasser@student.guc.edu.eg` | `KarimNasser2006` | Normal |
| Karim Tarek | `karim.tarek@student.guc.edu.eg` | `KarimTarek2006` | Advising |
| Karim Wahid | `karim.wahid@student.guc.edu.eg` | `KarimWahid2006` | Advising |
| Khaled Walid | `khaled.walid@student.guc.edu.eg` | `KhaledWalid2006` | Advising |
| Layla Magdy | `layla.magdy@student.guc.edu.eg` | `LaylaMagdy2006` | Advising |
| Malak Youssef | `malak.youssef@student.guc.edu.eg` | `MalakYoussef2006` | Advising |
| Mariam Adel | `mariam.adel@student.guc.edu.eg` | `MariamAdel2006` | Advising |
| Mariam Hossam | `mariam.hossam@student.guc.edu.eg` | `MariamHossam2006` | Advising |
| Marwan Tarek | `marwan.tarek@student.guc.edu.eg` | `MarwanTarek2006` | Advising |
| Mazen Amr | `mazen.amr@student.guc.edu.eg` | `MazenAmr2006` | Normal |
| Mazen Nabil | `mazen.nabil@student.guc.edu.eg` | `MazenNabil2006` | Advising |
| Mazen Wael | `mazen.wael@student.guc.edu.eg` | `MazenWael2006` | Advising |
| Menna Allah | `menna.allah@student.guc.edu.eg` | `MennaAllah2006` | Advising |
| Mostafa Hatem | `mostafa.hatem@student.guc.edu.eg` | `MostafaHatem2006` | Advising |
| Mostafa Khaled | `mostafa.khaled@student.guc.edu.eg` | `MostafaKhaled2006` | Normal |
| Nada Ibrahim | `nada.ibrahim@student.guc.edu.eg` | `NadaIbrahim2006` | Advising |
| Nada Walid | `nada.walid@student.guc.edu.eg` | `NadaWalid2006` | Advising |
| Nadia Adel | `nadia.adel@student.guc.edu.eg` | `NadiaAdel2006` | Advising |
| Nadia Sherif | `nadia.sherif@student.guc.edu.eg` | `NadiaSherif2006` | Normal |
| Nadine Ashraf | `nadine.ashraf@student.guc.edu.eg` | `NadineAshraf2006` | Advising |
| Nouran Hesham | `nouran.hesham@student.guc.edu.eg` | `NouranHesham2006` | Advising |
| Nouran Magdy | `nouran.magdy@student.guc.edu.eg` | `NouranMagdy2006` | Advising |
| Nourhan Adel | `nourhan.adel@student.guc.edu.eg` | `NourhanAdel2006` | Normal |
| Nourhan Fadel | `nourhan.fadel@student.guc.edu.eg` | `NourhanFadel2006` | Advising |
| Nourhan Tarek | `nourhan.tarek@student.guc.edu.eg` | `NourhanTarek2006` | Normal |
| Omar Bakr | `omar.bakr@student.guc.edu.eg` | `OmarBakr2006` | Advising |
| Omar Dawoud | `omar.dawoud@student.guc.edu.eg` | `OmarDawoud2006` | Advising |
| Omar Khaled | `omar.khaled@student.guc.edu.eg` | `OmarKhaled2006` | Normal |
| Omar Sherif | `omar.sherif@student.guc.edu.eg` | `OmarSherif2006` | Advising |
| Ramy Hesham | `ramy.hesham@student.guc.edu.eg` | `RamyHesham2006` | Advising |
| Rana Hossam | `rana.hossam@student.guc.edu.eg` | `RanaHossam2006` | Advising |
| Rawan Essam | `rawan.essam@student.guc.edu.eg` | `RawanEssam2006` | Advising |
| Reem Nabil | `reem.nabil@student.guc.edu.eg` | `ReemNabil2006` | Advising |
| Salma Ashraf | `salma.ashraf@student.guc.edu.eg` | `SalmaAshraf2006` | Advising |
| Salma Badawi | `salma.badawi@student.guc.edu.eg` | `SalmaBadawi2006` | Advising |
| Salma Gamal | `salma.gamal@student.guc.edu.eg` | `SalmaGamal2006` | Advising |
| Salma Magdy | `salma.magdy@student.guc.edu.eg` | `SalmaMagdy2006` | Advising |
| Salma Tarek | `salma.tarek@student.guc.edu.eg` | `SalmaTarek2006` | Advising |
| Salma Wahid | `salma.wahid@student.guc.edu.eg` | `SalmaWahid2006` | Advising |
| Seif El-Masry | `seif.elmasry@student.guc.edu.eg` | `SeifElmasry2006` | Advising |
| Seif Eldin | `seif.eldin@student.guc.edu.eg` | `SeifEldin2006` | Normal |
| Sherif Hamed | `sherif.hamed@student.guc.edu.eg` | `SherifHamed2006` | Advising |
| Tamer Fawzy | `tamer.fawzy@student.guc.edu.eg` | `TamerFawzy2006` | Advising |
| Tarek Hossam | `tarek.hossam@student.guc.edu.eg` | `TarekHossam2006` | Normal |
| Tarek Mansour | `tarek.mansour@student.guc.edu.eg` | `TarekMansour2006` | Advising |
| Tarek Nabil | `tarek.nabil@student.guc.edu.eg` | `TarekNabil2006` | Advising |
| Yara Mostafa | `yara.mostafa@student.guc.edu.eg` | `YaraMostafa2006` | Advising |
| Yara Sherif | `yara.sherif@student.guc.edu.eg` | `YaraSherif2006` | Normal |
| Yasmin Tarek | `yasmin.tarek@student.guc.edu.eg` | `YasminTarek2006` | Advising |
| Yassin Mansour | `yassin.mansour@student.guc.edu.eg` | `YassinMansour2006` | Advising |
| Yehia Gamal | `yehia.gamal@student.guc.edu.eg` | `YehiaGamal2006` | Advising |
| Youssef Adel | `youssef.adel@student.guc.edu.eg` | `YoussefAdel2006` | Advising |
| Youssef Galal | `youssef.galal@student.guc.edu.eg` | `YoussefGalal2006` | Advising |
| Youssef Hegazy | `youssef.hegazy@student.guc.edu.eg` | `YoussefHegazy2006` | Advising |
| Youssef Mansour | `youssef.mansour@student.guc.edu.eg` | `YoussefMansour2006` | Advising |
| Zeina Hossam | `zeina.hossam@student.guc.edu.eg` | `ZeinaHossam2006` | Advising |
| Zeyad Essam | `zeyad.essam@student.guc.edu.eg` | `ZeyadEssam2006` | Advising |
| Ziad Amr | `ziad.amr@student.guc.edu.eg` | `ZiadAmr2006` | Advising |
| Ziad Ashraf | `ziad.ashraf@student.guc.edu.eg` | `ZiadAshraf2006` | Advising |

</details>

### What the seed guarantees

The counts below describe `node seed/seed.cjs`. The Milestone 2 snapshot applies
the same rules and scales the directory to 100 students.

The dataset is built so that no screen, filter or action is decorative:

- **18 students** cover all 15 workflow statuses (every status the filter offers
  matches at least one row), all 3 academic standings including `Dismissed`,
  both student types, both account states, all 8 semesters, and both majors the
  catalogue actually serves.
- **Every student has a login account** with the same email and the same
  `isActive` flag, so the profile join never falls back to "Not set" and a
  deactivated student really cannot sign in.
- **All 13 Advising Students have a study group** named for their current
  semester (`1st Semester` through `8th Semester`), so advisor grouping is
  populated for the evaluation.
- **Two advising students have no advisor**, so first-time assignment and the
  *Unassigned* filter have a target; the rest are spread over three advisors so
  reassignment and the advisor filter have options. One advisor deliberately has
  none, because *Remove advisor* refuses to run while students are assigned.
- **3 terms** (one closed, the current one, one ahead) with **33 course
  offerings** — a mix of `Published` and `Draft` — and **87 lecture/tutorial/lab
  slots** on a grid that cannot trip the instructor or room conflict rules.
  Three current-term tutorial groups are filled to their exact seat count so the
  seat meter, the *Full* badge and "no seats left" pickers all have content.
- **75 courses** with prerequisites linked by id (no dangling codes, no cycles),
  so the prerequisite picker and the *Required by* panel both have content.
  DMET 502 appears once in the catalogue with its DMET semester 5 placement and
  a Computer Science semester 7 override, matching both curriculum entries.
- **205 schedule rows** spanning no schedule, incomplete and complete drafts,
  review-ready and processed schedules, plus **2 saved advising drafts** so the
  draft editor opens on real courses instead of writing a migration row on first
  read.
- **5 graduation plans**: 3 Draft, 1 Submitted and 1 Accepted. Drafts are
  visible only to their creating Advisor; Coordinators see submitted and
  accepted plans, and the Advising
  Student sees only their accepted plan.
- **12 slot-change requests**: 9 Pending, 1 Approved (moved into a newly
  published second lecture group), 1 Rejected (single-group course) and 1
  Withdrawn — every review decision and every student-history status has a row.
- **2 exit-exam requests**: 1 Pending and 1 Approved.
- **10 extra-hours requests**: Rejected, Withdrawn, 2 Pending, Paid (wallet),
  Deferred, Refunded, failed gateway, and 2 Approved but awaiting a payment
  choice — one student has enough wallet balance, the other has none.
- **5 swap requests**: Open, Completed, Withdrawn and Expired, including two
  Open requests whose course sets match exactly.
- **11 schedule-history records** across 8 students, 2 actions, 3 staff roles
  and 5 staff members, with fixed staggered dates — enough for the search,
  action/date filters and CSV export to be demonstrated.
- **86 notifications**, written *from* the state above rather than from a fixed
  script: a student's notifications match their workflow status, an inactive
  student is not told they can sign in, an advisor's message names their actual
  students, and the Coordinator/Administrator counts are computed off the
  records. Every account has at least one unread and one read row, so both
  *mark as read* and *mark all as read* work everywhere.

### AI Academic Path demo data

The main seed already has students whose routes differ (see the table below).
Two more are added by a separate, repeatable command so that the evaluation
snapshot tooling is not disturbed:

```bash
npm run seed:academic-path
```

It creates or refreshes **Ziad Hamdy** (`ziad.hamdy@student.guc.edu.eg` /
`ZiadHamdy2006`, a failed prerequisite, CSEN 301, from an old semester) and
**Omar Fathy** (`omar.fathy@student.guc.edu.eg` / `OmarFathy2006`, DMET 502
failed in Winter 2026/2027, so a makeup exam is still ahead). It does not touch
any other row. To see Gemini's wording put `GEMINI_API_KEY` in `server/.env`
(a free key from <https://aistudio.google.com>) and restart the server.

The main seed also gives Normal Student demo accounts generated completed and
current-course records, so their paths are based on prior progress rather than
treating every required course as outstanding.

### Prepared demo cases

All of these are in the shared database after `node seed/seed.cjs`. The exact
same rows are produced by a fresh seed; `node scripts/verify-seed-state.cjs`
proves it and `node scripts/audit-demo-rules.cjs` checks the app's own rules.

| Login | Screen | What is ready to demonstrate |
| --- | --- | --- |
| `coordinator@guc.edu.eg` | Slot-change review | Approve one of 9 Pending requests; filter for the existing Approved, Rejected and Withdrawn rows |
| `coordinator@guc.edu.eg` | Extra-hours review / finance | Rana Adel's Pending request to decide; 10 requests and 4 payment/deferred records across all states |
| `mona.adel@guc.edu.eg` | Advising students | Laila Hassan — probation, Approved mandatory-course removal, Approved exit exam and an Approved slot change |
| `advisor@guc.edu.eg` | Advising students | Ahmed Sherif — probation with a failed mandatory course, a Pending exit exam and a Draft graduation plan |
| `karim.fahmy@guc.edu.eg` | Advising students | Hana Mahmoud — bachelor-project eligible, Draft graduation plan, Deferred extra-hours charge and an approved request awaiting payment from a well-funded wallet |
| `omar.nabil@student.guc.edu.eg` | My extra hours | Approved request awaiting payment with **zero** wallet balance, so the insufficient-funds path is reachable |
| `rana.adel@student.guc.edu.eg` | My extra hours | An approved request already refunded to her wallet (the Pending and Rejected requests are in the Coordinator's review queue) |
| `yasmin.adly@student.guc.edu.eg` / `mariam.said@student.guc.edu.eg` | Graduation plans | Submitted and Accepted plans respectively; three Draft plans are visible to their Advisors |
| `karim.emad@student.guc.edu.eg` / `yasmin.adly@student.guc.edu.eg` / `nour.elsayed@student.guc.edu.eg` | Schedule activity history | Processed and Reopened entries across 8 students, 3 staff roles and 11 dates — filter, search and export all return rows |
| `samy.elgedaily@student.guc.edu.eg` / `mariam.fouad@student.guc.edu.eg` | Schedule swaps | Two Open requests with identical course sets, so accepting one completes a real swap; Zeyad, Farida and Youssef supply Completed, Withdrawn and Expired rows |
| `salma.ibrahim@student.guc.edu.eg` | AI Academic Path | Three guaranteed routes finishing in different months (Jan 2030, Jun 2030, Jan 2031), plus a Summer route with a likely and a best-case date |
| `ahmed.sherif@student.guc.edu.eg` | AI Academic Path | Probation: a reduced allowance makes the balanced route two years slower, with the probation recovery warning |
| `ziad.hamdy@student.guc.edu.eg` | AI Academic Path | A failed prerequisite sets the finish date, so every guaranteed route ties; Summer brings it forward (needs `npm run seed:academic-path`) |
| `omar.fathy@student.guc.edu.eg` | AI Academic Path | The first and second makeup routes (Jun 2029 without a makeup, Jun 2028 with one), courses beside the thesis and a repeated thesis (needs `npm run seed:academic-path`) |
| `dina.mostafa@student.guc.edu.eg` | Weekly schedule | No schedule at all (`Not Started`) |
| `omar.nabil@student.guc.edu.eg` | Advising schedule draft | An incomplete saved draft backed by `Draft` schedule rows |
| `nour.elsayed@student.guc.edu.eg` | Advising schedule draft | A `Reopened` draft with two saved courses and a history reason |
| `karim.emad@student.guc.edu.eg` / `yasmin.adly@student.guc.edu.eg` | Weekly schedule | Processed schedules |
| `laila.hassan@student.guc.edu.eg` / `salma.ibrahim@student.guc.edu.eg` / `hassan.rifaat@student.guc.edu.eg` | Weekly schedule | Review-ready schedules, with slot-change requests already attached |

The Winter term's swap deadline is set to the advising deadline, so the seeded
Open requests stay open while the demo runs. Visiting the extra-hours screen
triggers the app's idempotent notification backfill (+6 rows); run
`node seed/seed.cjs` before taking a fresh evaluation snapshot. Calendar sync,
outbound email and Stripe are configured through `server/.env`; a real calendar
connection still needs a one-off Google OAuth sign-in from the student account.

### Troubleshooting

**"…needs a database that supports transactions (a replica set)…"** — scheduling
workflows (slot-change submissions and decisions, processing, reopening) use
MongoDB transactions, which a standalone local `mongod` cannot run. Atlas is
already a replica set. Locally, start MongoDB as a single-node replica set and
initiate it once (existing data is kept; `MONGODB_URI` does not change):

```bash
mongod --config /opt/homebrew/etc/mongod.conf --replSet rs0   # or add replication.replSetName: rs0 to mongod.conf
mongosh --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
```

**`ECONNREFUSED 127.0.0.1:27017` from WSL** — MongoDB is installed on Windows and
binds to Windows' loopback, which WSL cannot reach unless mirrored networking is
enabled. Either enable it in `%UserProfile%\.wslconfig`:

```ini
[wsl2]
networkingMode=mirrored
```

then run `wsl --shutdown` from PowerShell, or start the server with the Windows
Node binary (`node.exe server.js`) so it shares Windows' network stack.

**`http proxy error: /api/... connect ECONNREFUSED 127.0.0.1:8000`** — the dev
server is proxying to an API it cannot route to. This is the same WSL-to-Windows
networking gap as above. Set `VITE_API_URL` in `.env` to the API's absolute URL so
the browser calls it directly instead of through the proxy.

## Environment Variables

`server/.env`

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5000` | Port the API listens on |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/university_schedule` | Local DB or Atlas `mongodb+srv://` URI |
| `JWT_SECRET` | generated | Secret used to sign session tokens |
| `NODE_ENV` | `development` | Runtime mode |
| `MAIL_USER` | `engineeringvictims1@gmail.com` | Gmail address that sends outbound email |
| `MAIL_PASS` | — | 16-char Gmail **App Password** (not the account password). Blank disables email |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | — | Stripe test keys for hosted extra-hours checkout and the webhook |
| `PAYMENT_APP_ORIGIN` | `http://localhost:5173` | Client origin Stripe returns to after checkout |
| `GOOGLE_CALENDAR_CLIENT_ID` / `GOOGLE_CALENDAR_CLIENT_SECRET` / `GOOGLE_CALENDAR_REDIRECT_URI` | — | Google OAuth client used by calendar sync and meeting links |
| `CALENDAR_TOKEN_KEY` | — | Key used to encrypt stored calendar refresh tokens |
| `GEMINI_API_KEY` | — | Google Gemini key for the AI Academic Path explanations. Blank turns the AI wording off; routes and dates still work. Never sent to the browser |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model used for the explanations |
| `UNIVERSITY_TIMEZONE` | `Africa/Cairo` | Timezone calendar sync and meeting links are created in |

`.env` (client)

| Variable | Default | Description |
| --- | --- | --- |
| `VITE_API_PROXY_TARGET` | `http://localhost:5000` | Dev-only proxy target for `/api` |
| `VITE_API_URL` | empty | Absolute backend URL for production builds |
| `CLIENT_PORT` | `5173` | Port for the Vite dev server |

## API Reference

All routes live under `/api`. Protected routes expect
`Authorization: Bearer <jwt>`; the role column is the role the route accepts
after authentication. Responses are JSON unless marked otherwise.

| Method | Route | Role | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/login` | public | Sign in with a GUC email and password; returns the JWT |
| `POST` | `/api/auth/forgot-password` | public | Email a one-time reset code |
| `GET` | `/api/auth/me` | any signed-in | The current account, role and profile |
| `GET` | `/api/students` | Coordinator, Administrator, Advisor | Student directory with search and filters (Advisor: assigned students only) |
| `GET` | `/api/students/:id` | Coordinator, Administrator, Advisor | One student's full record; an Advisor may read only their own students |
| `PATCH` | `/api/students/:id/advisor` | Coordinator, Administrator | Assign or reassign an Advisor |
| `GET` | `/api/schedules/me` | Student | The signed-in student's weekly schedule |
| `GET` | `/api/schedules/:studentId` | Advisor, Coordinator, Administrator | A student's weekly schedule for staff |
| `GET` | `/api/academic-history/me` | Student | Term-by-term grades, GPA and standing |
| `GET` | `/api/academic-history/me/transcript?year=2025/2026` | Student | One academic year's transcript |
| `GET` | `/api/academic-history/me/pdf` | Student | The same history as a PDF (binary) |
| `GET` / `PUT` | `/api/preferences/me` | Student | Read or replace the current term's scheduling preferences |
| `POST` | `/api/slot-change-requests/me` | Student | Submit a slot-change request |
| `GET` | `/api/slot-change-requests` | Advisor, Coordinator | Review queue (Advisor: assigned students only) |
| `PATCH` | `/api/slot-change-requests/:id/approve` | Advisor, Coordinator | Approve a request and move the student's slot |
| `GET` | `/api/graduation-plans` | Advisor, Coordinator | An Advisor's own plans; every submitted plan for a Coordinator |
| `POST` | `/api/graduation-plans/:planId/decision` | Coordinator | Accept or reject a submitted plan with a response note |
| `GET` | `/api/wallet/me` | Student | Wallet balance, summary and full transaction history |
| `POST` | `/api/extra-hours` | Advisor | Submit an extra-hours request for a student |
| `POST` | `/api/extra-hours/mine/:id/pay-wallet` | Student | Pay an approved request from the wallet |
| `GET` | `/api/meetings` | Advisor, Coordinator, Student | Upcoming meetings and join links |
| `POST` | `/api/meetings` | Advisor, Coordinator | Schedule a meeting with an Advising Student |
| `GET` | `/api/billing/installments` | Student, Coordinator, Administrator | A student's installments, or one selected student's for staff |
| `GET` | `/api/academic-path/me` | Student | Routes to graduation, priority courses, assumptions and the explanation. `?refresh=1` asks Gemini for new wording; the dates never change |
| `POST` | `/api/academic-path/me/ask` | Student | Ask Gemini one question about your own path |
| `GET` | `/api/notifications` | any signed-in | The caller's notifications |
| `PATCH` | `/api/notifications/:id/read` | any signed-in | Mark one notification as read |
| `GET` | `/api/offerings` | Advisor, Coordinator, Administrator | Offerings with their lecture, tutorial and lab slots |
| `PATCH` | `/api/offerings/:id/publish` | Administrator | Publish or unpublish an offering |

Every endpoint above is implemented in `server/routes` and mounted in
`server/server.js`; the route file for a path is named after its domain.

## Tests

Two runners, because the two halves are tested differently.

### API and rule tests — Jest + Supertest

Sixty-two suites live in `server/__tests__`. Most mock the Mongoose models and mount
a single router inside an `express()` app, so a failure points at that route and
its rules; the integration cases use `mongodb-memory-server`.

```bash
npm --prefix server test                # every suite
npm --prefix server test -- walletView  # one suite
```

| Suite | What it proves |
| --- | --- |
| `walletView.test.js` | A student reads only their own wallet; staff, inactive accounts and normal students are refused |
| `slotChangeDecision.replset.test.js` | A slot-change approval or rejection is atomic under a replica set |
| `extraHoursPayment.integration.test.js` | Wallet payment, Stripe checkout and deferral all settle the same request exactly once |
| `advisingMeetings.test.js` | Meeting windows, link validation and role access |
| `graduationPlan.test.js` | Plan credit limits, prerequisite ordering and private drafts |
| `swapRequestSeedRace.test.js` | Two students completing the same open swap cannot both win |
| `academicPath.test.js` | The route engine on the real curriculum (seasons, prerequisites, credit limits, Summer rounds, makeup exams, study regulations), the Gemini client and its retries, and the checks that drop an invented course code or date |
| `academicPathRoutes.test.js` | Normal and Advising Students reach their own path, no name or email is returned, and the Summer limit is 12 hours with an accepted graduation plan |
| `academicPathAsk.test.js` | Ask about your path: question checks, grounding (unknown course or date withheld), rate limit, cache and access |
| `seedOnBoot.test.js` | A fresh database is seeded and a populated one is left untouched |

### Client logic tests — node:test

The client has five suites for logic that does not need a DOM, run with Node's
built-in runner:

```bash
npm test
```

`src/lib/academicPathDisplay.test.mjs`, `notificationLinks.test.mjs`, `scheduleHistoryQuery.test.mjs`,
`sessionStore.test.mjs` and `slotChangeDecisionFlow.test.mjs`.

## Contribute

This is a course project, but the repository follows a normal contribution flow:

1. Branch from `main`, one branch per feature, named for the change
   (`feat/advising-meetings`, `fix/wallet-empty-state`).
2. Keep `main` working: `npm run build` and `npm --prefix server test` before a
   pull request.
3. Open a pull request against `main` and describe the problem, the change and
   how it was verified. Screenshots help for UI work.
4. Do not edit `ui-system/**` in place. It is a vendored, read-only design
   system; visual changes go through `brand.css` and a record in `decisions/`.
5. Commit early and often, and never force-push a shared branch.

## Credits

- Course brief, requirement sheets and the README rubric: Advanced Computer Lab
  (CSEN 704 / DMET 706), German University in Cairo.
- Icons: [Lucide](https://lucide.dev) and [skillicons.dev](https://skillicons.dev);
  badges by [shields.io](https://shields.io).
- Font: [Public Sans](https://public-sans.digital.gov/) via
  [Fontsource](https://fontsource.org) (SIL OFL 1.1).
- Libraries: React, React Router, Vite, TypeScript, Tailwind CSS, Express,
  Mongoose, Zod, `jsonwebtoken`, `bcryptjs`, Nodemailer, PDFKit, jsPDF,
  `jspdf-autotable`, the Stripe SDK, Jest, Supertest, `mongodb-memory-server`,
  `concurrently` and `nodemon`.
- Services: MongoDB Atlas, the Google Calendar and Meet APIs, Gmail SMTP and
  Stripe in test mode.
- Rules used by the AI Academic Path, supplied with the course material: the
  GUC General Study Regulations, the Make-up Exams Regulations, the Summer
  Regulations and the GUC Price Policy for Repeated and Extra Hours 2026-27.
- Google AI Studio and the Gemini API documentation, for the key and the
  structured-output request format.
- Documentation used while building: the React, Express, Mongoose, Tailwind CSS,
  Stripe and Google Calendar API docs, plus MDN. Tutorials were read for
  reference; no third-party source files are copied into the project.

## License

The project is released under the **MIT License**.

Third-party components keep their own licences:

| Component | Licence |
| --- | --- |
| Stripe Node SDK / Stripe API integration | Apache-2.0 |
| React, React Router, Vite, Express, Mongoose, Zod, Nodemailer, PDFKit, jsPDF | MIT |
| Lucide icons | ISC |
| Public Sans | SIL OFL 1.1 |
| MongoDB (used as a service, not redistributed) | SSPL |
| Google Calendar / Meet APIs | Google APIs Terms of Service |
| Gemini API (used as a service, not redistributed) | Google Gemini API Additional Terms of Service |
