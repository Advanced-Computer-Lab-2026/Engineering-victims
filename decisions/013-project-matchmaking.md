# Decision: Group Project Matchmaking System

**Date:** 2026-12-11
**Owner:** Project team
**Surface / route:** `/projects`, `/projects/:projectId`
**Status:** accepted

### Context

Courses with group projects need structured team formation per published `CourseOffering`: configurable minimum and maximum team sizes, an optional post-deadline autofill & merge engine, public browsing vs. private invite-code join requests to the Team Leader, an always-visible total team count (including private teams), and a 1-day post-deadline notice window where students see their projected merge/breakup fate and the Coordinator can make any manual override before teams finalize.

Based on `Requirements.xlsx` (`functional_requirements.csv`) and the four system roles (`Student`, `Advisor`, `Coordinator`, `Administrator`), **Coordinator** owns project creation, publishing, settings, and 1-day notice overrides (matching Exam Conflicts and Internship Verification). **Administrator** and **Advisor** (for offerings with assigned students) have read-only oversight. Enrolled **Normal** and **Advising** Students participate in published projects for courses in their active/processed `StudentSchedule`.

### Options

| | Option A: Unified `/projects` list + `/projects/:projectId` tabbed workspace | Option B: Separate routes per sub-workflow |
| --- | --- | --- |
| Summary | `/projects` lists projects; `/projects/:projectId` pins stats (`total teams`, `public/private`, `deadline`, `phase`) and switches tabs for student formation, 1-day notice overrides, unassigned pool, and audit log | Separate sidebar routes for project creation, team browsing, join requests, and notice overrides |
| Pros | Single `Group Projects` entry under `Studies`; reversible breadcrumb back to `/projects`; live team count & phase badge stay pinned across every tab | Smaller initial page files |
| Cons | Detail page delegates to modular panels under `src/components/project/` | Fragments context across routes and bloats the sidebar |
| Reference | Portal's `ExamConflictsPage` / `InternshipDetailPage` (`FilterTabs` + modal `useFocusTrap`) | Generic CRUD admin routes |

### Decision

Option A.

### Key rules (enforced on the server)

- **Always-visible count, private details hidden:** `stats.totalTeamsCount` always counts both public and private active teams, while private team names, members, and join codes are never exposed to non-members (and join codes are visible only to the Team Leader).
- **Public vs. Private joining:** Public teams allow atomic one-click join up to `maxTeamSize`. Entering a private team code creates a `Pending` `ProjectJoinRequest` routed to the Team Leader for approval or rejection.
- **2 or 3 student options:** Students see **Join a team**, **Host a team**, and (only when `autofillEnabled === true`) **Autofill**.
- **Post-deadline autofill & 1-day notice:**
  1. Incomplete teams (`< minTeamSize`) merge whole when combined size `<= maxTeamSize` (larger team keeps its leader; equal-sized teams pick a leader randomly via a persisted seed).
  2. Unassigned enrolled students (explicit autofill opt-ins first, then remaining ungrouped enrolled students) fill incomplete teams first before filling open seats or forming new autofill teams.
  3. Still-incomplete teams break up smallest first, distributing members to larger incomplete teams first and then valid teams with spare seats.
- **1-day notice overrides & finalization:** During `Notice`, students see their exact merge/breakup fate and target team, while Coordinators can accept small teams as-is, merge, break up, move students, change leaders, create manual teams, re-run autofill, or finalize early. A background worker + lazy deadline check auto-transitions `Open -> Notice -> Finalized`.
- **Immutable audit trail:** `ProjectMatchmakingAuditEvent` refuses single-document mutations at the model layer.
