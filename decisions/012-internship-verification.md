# Decision: Internship Verification System

**Date:** 2026-12-11
**Owner:** Project team
**Surface / route:** `/internships`, `/internships/new`, `/internships/:id`, `/internships/:id/edit`, `/internship-reports/:reportId`
**Status:** accepted

### Context

Students register internships, upload company-issued evidence, log hours and write progress reports. University roles verify everything inside the portal; the company never signs in (`Internship_Verification_System_Implementation.pdf`, FR-01 – FR-10). Coordinators verify placements, assign advisors and decide completion. The assigned Advisor reviews hours and reports and recommends. Advising Students give non-binding peer feedback on reports shared with them. Administrators set policy and have read-only oversight.

### Options

| | Option A: One workspace per internship with tabs | Option B: Separate pages per evidence type |
| --- | --- | --- |
| Summary | `/internships/:id` with Overview, Documents, Hours, Reports, Timeline tabs, and a role-aware action bar | Separate sidebar routes for hour logs, documents, reports and a coordinator queue |
| Pros | Each reviewer checks the evidence in order without losing the record's context; one place for the single next decision | Smaller pages |
| Cons | Larger page split into `src/components/internship/*` panels | Advisors would jump between routes to check hours against timesheets; four extra sidebar entries |
| Reference | Portal's `ExamConflictsPage` / `FilterTabs` pattern; GitHub pull-request tabs (Conversation, Commits, Files) | Generic admin CRUD lists |

### Decision

Option A. The list at `/internships` is role-aware (student records, advisor assignments, coordinator queue grouped by stage, Administrator policy plus oversight). Reports have their own page so an Advising Student with a share can reach one report and nothing else.

### What we borrowed

- **From GitHub pull requests:** tabs that follow the review order, plus a timeline of every decision.
- **From `ExamPeriodDialog` / `ConfirmDialog`:** a modal shell with focus trap, Escape to close and exactly one primary action. Every rejection, change request, hold and override asks for a written reason.
- **Deliberately not copied:** browser `confirm()`, gradient status cards, nested cards.

### Key rules (enforced on the server)

- Status transitions live in one table (`server/services/internshipWorkflow.js`), so no client can skip an approval stage.
- Hours are calculated from start, end and break. A client total is refused. The server rejects overlapping entries (across all of a student's internships), entries outside the period, future dates, weekend or holiday days and remote work where policy excludes them, and days over the daily maximum.
- Only advisor-approved hours count. Only the assigned advisor reviews hours and reports.
- Files live in private storage (`server/storage/`, gitignored) under random keys. Every download is authorized. Type is checked against the file's own leading bytes, size against policy. No antivirus is available, so PDFs with JavaScript, launch actions or embedded files are refused instead of claiming a scan.
- Completion is blocked until verified hours, periodic and final reports, accepted documents and an advisor recommendation exist. Completing against a negative recommendation needs a written reason.
- The audit log refuses updates at the model layer.

### Consequences

- Easier: one record carries its whole story; demos can walk the full lifecycle with seeded data (`npm run seed:internships`).
- Harder: uploads use a raw request body (no multipart dependency), so the client sends metadata in the query string.
- Not doing: company accounts, job board, analytics.
- Revisit if: the university supplies an antivirus service or object storage.

### Follow-up

- [x] Decision record written
- [x] Loading, empty, error, 403/404 and confirmation states covered
- [x] Backend tests: `internshipRules`, `internshipVerification` (every §9 acceptance criterion), `internshipDemoSeed`; full suite 69 suites / 1556 passed
- [x] Frontend `npm test` passes; `vite build` succeeds. `tsc` reports one pre-existing error in `MeetingsPage.tsx`, unrelated to this feature
