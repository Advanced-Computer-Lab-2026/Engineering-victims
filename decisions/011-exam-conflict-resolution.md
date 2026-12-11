# Decision: Exam Conflict Detection & Resolution Workspace

**Date:** 2026-12-11
**Owner:** Project team
**Surface / route:** `/exam-conflicts` (Coordinator, Administrator), `/exam-timetable` and `/exam-timetable/:studentId` (Student, Advising Student, Advisor, Coordinator)
**Status:** accepted

### Context

The university needs to detect and resolve overlapping exams for students through a controlled coordinator workflow (`Exam_Conflict_Resolution_Implementation.pdf`, FR-01 through FR-12). Existing enrollment records live in `StudentSchedule` (`Active` and `Processed` rows tied to `CourseSlot` -> `CourseOffering` -> `Course` + `AcademicTerm`). Coordinators manage periods, exam schedules, scans, candidate slot suggestions, approvals/overrides, schedule versions, student issue reports, and audit logs; Students and Advising Students view their personal exam timetable and conflict status (and can report issues or opt-in to share conflict status with an Advising Student peer); Advisors inspect assigned students read-only; Administrators configure policies and read audit history without running routine timetable edits.

### Options

| | Option A: Unified Coordinator workspace with tabs | Option B: Separate sidebar pages per workflow |
| --- | --- | --- |
| Summary | One `/exam-conflicts` workspace using `FilterTabs` for Periods & Timetable, Conflicts & Suggestions, Change Requests & Overrides, Student Issues, and History & Policy | Separate routes in the sidebar for Exam Timetable, Exam Conflicts, Exam Issues, and Policy/History |
| Layout / interaction | Period selector pinned at top; one primary action per tab; `/exam-timetable` + `/exam-timetable/:studentId` handle Student, Advisor, and opted-in peer read-only views | Four extra Coordinator entries in the sidebar; context switches reset selected exam period across routes |
| Pros | Keeps the selected exam period and scan summary live while switching between timetable, conflicts, requests, issues, and audit log; keeps sidebar clean | Smaller per-file JSX modules initially |
| Cons | Workspace component delegates to tab subcomponents for modularity | Fragmented navigation; repeated period selectors and fetch boilerplate |
| Reference | Portal's `AcademicPathPage` / `FilterTabs` pattern and Atlassian Jira project tabs | Separate admin CRUD lists |
| Accessibility impact | `FilterTabs` uses pressed-state toggle buttons with 44px touch targets and visible focus rings | Standard route transitions |
| Implementation cost | Similar | Similar |

### Decision

Option A, chosen by the product owner. A single `/exam-conflicts` route for Coordinators (and read/policy access for Administrators) keeps the active `ExamPeriod` and live conflict counts visible across all five stages of resolution without fragmenting the sidebar. Student, Advising Student, and Advisor views live on `/exam-timetable` and `/exam-timetable/:studentId`, reusing one read-only timetable component and keeping peer shares strictly scoped to conflict status (never grades or academic history).

### What we borrowed

- **From `FilterTabs` and Atlassian project tabs:** pinned context bar (period selector, status pill, publish/scan action) above clean segmented tabs with live counts.
- **From `CourseImportDialog`:** pre-validated CSV upload with row-level error reporting and downloadable template, never committing partial invalid imports.
- **Deliberately not copied:** gradient status cards, nested cards inside cards, or browser `window.confirm` dialogs (all destructive/publish/override actions use `ConfirmDialog` or inline confirmation with explicit reason).

### Consequences

- Easier: Coordinators keep full context across scan -> suggestion -> change request -> revalidation -> publish in one workspace.
- Harder: Tab subcomponents must stay cleanly split in `src/components/exam/` so each stays focused and readable.
- Not doing: Online exam delivery, grading, or browser `confirm()`/`alert()`.
- Revisit if: Separate exam invigilation scheduling grows large enough to require its own top-level navigation section.

### Follow-up

- [x] Decision record written
- [x] Tokens and UI system check verified (`bash ui-system/check.sh`: 0 errors, 4 pre-existing source-audit warnings)
- [x] Loading, empty, error, 403, and confirmation states covered (role guards, `EmptyState`, `AlertBanner`, and `ConfirmDialog` on publish/approve/reject)
- [x] Backend unit/integration tests and frontend typecheck/build verified (`npm test`, `npm run build`, `npm --prefix server test`: 66 suites, 1523 passed, 38 skipped)
- [x] Demo seed validated end to end: 5 exams, 22 conflicts (6 open, 15 under review, 1 overridden), 6 suggestions, 1 pending change request, 2 student issues, 1 peer share, 1 published version
- [x] Seeded API smoke test passed 91 checks across Coordinator, Administrator, Advisor, Student and Advising Student flows, including change-request approval/rejection, overrides, successful v2 publish, issue resolution, room configuration and peer-share revocation
- [x] Smoke testing caught and fixed a missing `ExamConflict` import in the Advisor overview; a regression test now covers that route

**Note:** `npm run lint` cannot run in this checkout because `eslint` is not declared in `package.json` or installed in `node_modules` (pre-existing repository issue, unrelated to this feature).
