# AGENTS.md — Project pointer

## UI/UX

Before touching any UI file, read `ui-system/AGENTS.md`, then `PRODUCT.md`
and `brand.css`.

- `ui-system/**` is read-only. Replace it wholesale to update.
- Brand palette and font: `brand.css` only.
- Product facts and journey: `PRODUCT.md`.
- Exceptions: `decisions/` (one record per decision).

## Demo setup (people and AI assistants)

People: double-click `Start demo (Windows).cmd` or `Start demo (Mac).command` in the repo root.

AI assistants, from the repo root:

1. Prerequisites, only if missing (ask the user first, it installs software):
   - Windows: `winget install --id OpenJS.NodeJS.LTS`, `winget install --id Git.Git`, `winget install --id MongoDB.Server`
   - Mac: `brew install node git`, then `brew tap mongodb/brew && brew install mongodb-community`
2. `npm run demo -- --yes` keeps running (it serves the app), so start it as a background process. Wait
   for the line `DEMO READY http://localhost:5173`; the first run takes a few minutes (npm install). On
   `DEMO SETUP FAILED: <reason>` (exit code 1), fix the reason and run it again. It is safe to repeat.
3. `npm run demo:status` shows what runs. `npm run demo:stop` stops the demo database; end the
   background process to stop the app.
4. Fresh demo data: `npm run demo -- --yes --reset` (removes the Google connection; reconnect after).
   All options: `node scripts/demo-setup.mjs --help`.

Rules:
- Never print, paste or commit keys. Optional keys (Google OAuth, Gemini, Stripe test, team mail) live
  in `server/.env`, which git ignores. Ask the user to paste them into that file, or to double-click the
  launcher, which asks for them. How to get each key: `docs/demo-setup.md`, "Optional keys".
- The demo runs its own MongoDB replica set on port 27018 (data in `~/GUC-Advising-Hub-demo`) and does
  not change `MONGODB_URI` in `server/.env`. So `npm run dev` and `npm run demo:reset` on their own
  use the database in `server/.env`, not the demo one.
- Logins: README, "Database seeding". Google Meet works only on `http://localhost:5173`.
- Full guide and troubleshooting for people: `docs/demo-setup.md`.
