# Decision: Online advising meetings through Google Meet, with a pasted link as backup

**Date:** 2026-12-08
**Owner:** Project team
**Surface / route:** `/meetings` (Advisor, Coordinator, Advising Student), "Schedule meeting" on the student record
**Status:** accepted

### Context

Advisors and advising students need a voice or video call without leaving the portal's workflow. Google Calendar is already connected for students (Req 116), and the evaluation runs on a freshly pulled laptop that may not have the Google keys in `server/.env`.

### Options

| | Option A: Google Meet link + pasted-link backup | Option B: Call inside the portal (WebRTC) |
| --- | --- | --- |
| Summary | The organizer's Google account creates a Meet link; without Google, the organizer pastes a Meet, Zoom or Teams link | A peer-to-peer voice/video call on a portal page, signalled by our server |
| Pros | Reuses the Calendar OAuth client; small; works with no keys through the pasted link | The call stays in the portal; no outside account |
| Cons | The call opens in another tab; Google needs keys and a test-user listing | New realtime dependency, camera handling, NAT issues across networks; about a day more |
| Reference | Google Calendar "Add Google Meet video conferencing"; Calendly's meeting-link field | Jitsi / Whereby embedded rooms |
| Accessibility impact | Join is a normal link that says it opens a new tab | Needs our own call controls to be accessible |
| Implementation cost | About half a day | 1 to 1.5 days |

Layout options for the page: (1) the scheduling form on the page above the list, or (2) a "Schedule meeting" button that opens a dialog. We chose (1): one primary action on the page, no extra focus-trapped dialog, and the form stays visible while the advisor checks the list.

### Decision

Option A with layout (1), chosen by the product owner.

1. **Google when it can, a pasted link when it cannot.** "Create a Google Meet link" is enabled only when the server has the Google keys and the organizer connected Google. Otherwise the form switches to "Paste a meeting link" and says why.
2. **Pasted links are restricted** to `https://` links on Google Meet, Zoom or Microsoft Teams hosts, with no user name, password or port, so a staff account cannot send students to an arbitrary page.
3. **Who:** an Advisor schedules with the advising students assigned to them; a Coordinator with any advising student. Only the organizer or a Coordinator cancels. Normal Students and Administrators have no access.
4. **The student is notified** in the app on scheduling and on cancelling. No email is sent and the student is not added as a Google attendee, so nothing leaves the portal except the organizer's own calendar event.
5. **No double booking:** neither the organizer nor the student can have two scheduled meetings that overlap.

### Consequences

- Easier: a call can be arranged in seconds, and the evaluation works without Google keys.
- Harder: the Google path needs `http://<app>/meetings` added as an authorized redirect URI next to `/schedule` (see `docs/calendar-integrations.md`).
- Not doing: in-portal calls, recordings, email invitations.
- Revisit if: the course or GUC asks for calls inside the portal (Option B).
