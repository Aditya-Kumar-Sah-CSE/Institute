# Scripts Directory

## Active Content Seeders (Depth-1 Preserved)

These folders stay directly under `scripts/` because their scripts resolve `../../.env`, `../../supabase/migrations/`, and `../../src/` relative to `__dirname`:

- `aptitude-sheet/` — Aptitude mastery sheet seeder
- `dsa-roadmap/` — DSA roadmap seeder
- `js-course/` — JavaScript mastery course builder & seeder
- `tcs-prep/` — TCS prep & mock paper parser/seeder
- `tcs-sheet/` — TCS 220 problem sheet generator & validator
- `tcs-sql-sheet/` — TCS SQL mastery sheet seeder

## Maintenance

- `maintenance/google-apps-script.js` — Reference Google Apps Script for admission webhook sync.

## Database Utilities (`database/`)

> **Security warning:** Legacy `database/apply_102_migration.js`, `database/apply_125_migration.js`, `database/create_indexes.js`, and `database/inject_security_triggers.js` have had hardcoded connection strings replaced with `process.env.DATABASE_URL` guards on `chore/repo-cleanup` — rotate the previously exposed credentials externally because git history still contains them. Do **not** run `inject_security_triggers.js` (obsolete trigger logic risks weakening hardening). Prefer versioned Supabase migrations and `ENV_FILE`-driven tooling.

## Archived Scripts (Pending Deletion Approval)

- `archive/probes/` — Aug 2026 ad-hoc external API test scripts (`test_*.js`).
- `archive/legacy-oneoff/` — Historical root one-off migration/debug scripts (`apply_*.js`, `check_*.js`, `fix_*.js`, etc.). Hardcoded connection strings in `apply_fix.js`, `check_bucket.js`, `fix_bucket.js`, and `test_feed.js` have been replaced with `process.env.DATABASE_URL` guards on `chore/repo-cleanup`; rotate those legacy secrets externally and do not run them against production.

