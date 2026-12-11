# Decision: AI Academic Path, rules build the routes and Gemini only explains them

**Date:** 2026-12-09
**Owner:** Project team (Sprint 3 extra feature)
**Surface / route:** `/academic-path` (Normal and Advising Students)
**Status:** accepted

### Context

Students need to see how and when they can graduate. A language model alone would invent prerequisites, seasons and credit limits, and academic rules must stay authoritative (`PRODUCT.md`). Gemini is available, but the team has no key yet, and the evaluation laptop may not have one either.

### Options

| | Option A: Rules engine builds routes, Gemini explains | Option B: Gemini builds the routes |
| --- | --- | --- |
| Summary | Routes, dates and course order come from the existing plan rules; Gemini only words explanations over that data | The model is given the record and asked for a plan |
| Pros | Cannot break a rule; works with no key; testable; dates are reproducible | Less server code |
| Cons | More server code | Can place a course in the wrong season or break a prerequisite; not testable; unusable without a key |
| Implementation cost | About 1 day | About half a day, plus a validator it would still need |

Layout options: (1) the three routes as selectable summary cards, with the chosen route's terms below; (2) three full timelines side by side. We chose (1): it reads at 360 px, compares the three finish dates at a glance, and keeps one timeline on screen.

Reference: the existing `FilterTabs` pressed-button pattern, and plan-comparison cards on pricing pages (one chosen plan, detail below).

### Decision

Option A with layout (1).

1. **Three routes:** Fastest (full allowance), Balanced (about 80% of the allowance) and Curriculum pace (never before the recommended semester). Each is checked with `validatePlan` before it is returned.
2. **Gemini is optional.** Without `GEMINI_API_KEY`, or when Gemini fails, the page shows computed explanations and says so ("Computed explanation").
3. **Gemini's answer is filtered** to route ids and course codes the server sent; anything else is dropped. It cannot move a course or change a date.
4. **Privacy:** only major, semester, GPA, standing and course codes are sent. No name, email or student ID.
5. **No filled primary button.** The page is read-only; "Ask again" is a secondary action.

### Consequences

- Easier: the demo works offline; the routes can be unit tested.
- Harder: a new rule in plan validation must also be reflected in the route engine (it reuses `validatePlan`, so most changes carry over).
- Not doing: electives, bachelor project timing, Summer terms (the catalogue offers no Summer courses), advisor view.
- Revisit if: the catalogue gains Summer offerings or approved extra hours should open a fourth route.

### Update: routes grouped by how certain they are (2026-12-09)

The first layout put every route in one grid. With Summer and makeup routes added, a student could face up to six cards and had to work out which dates are certain and which are "if". Two options were considered:

| | Option 1: two groups of cards | Option 2: one comparison table |
| --- | --- | --- |
| Summary | "Your routes" (guaranteed by the rules) and "If things go your way" (conditional), the same card in both | One row per route, with finish, terms, busiest term and what it depends on |
| Pros | Smallest change; separates certain from uncertain at a glance; reuses the selectable card | Easiest to compare routes side by side |
| Cons | Comparison still needs a glance across cards | New table pattern, more work to keep readable on a phone |
| Reference | Pricing-page "plans" grouped by tier | The comparison tables on the same pages |

**Decision:** Option 1, chosen by the product owner. Option 2 stays open as a later improvement.

- A route that depends on something outside the student's control (Summer rounds, a makeup exam) is never recommended and sits in its own section with a plain explanation.
- Cards say "Finish" (or "Likely finish" with a "Best case" line) and "busiest term N credit hours", instead of "up to N credit hours a term".
- Condition badges are short ("Depends on Summer", "If you pass makeup") and wrap inside the card rather than running past its edge. The full explanation stays in the notice on the open route.

### Update: thesis, electives and the seminar (2026-12-09)

Three more things from the Bachelor Thesis Regulations and the MET bylaws now shape the routes:

1. **Electives and the seminar** (four electives and a 2-hour Seminar the catalogue does not list) are planned as placeholders marked "You choose".
2. **The 3.70 GPA rule** can move the thesis later. The plan assumes a B (2.0) in every course still to come, because a future GPA cannot be known. This is an assumption, stated on the page.
3. **Two conditional routes**: courses beside the thesis (an upside, in "If things go your way") and a repeated thesis (a setback). The repeated thesis has its own section, "If something goes wrong", so a downside never sits among the upsides. Both are never recommended.

The thesis abroad only adds a note, because it does not change the semester.

### Update: available to all students (2026-12-11)

By product-owner direction, both Normal and Advising Students can view and ask about their own academic path. The route engine already builds from each student's major, current semester, academic record and course history; the API still resolves identity from the authenticated account and does not expose another student's path. Staff access remains excluded.
