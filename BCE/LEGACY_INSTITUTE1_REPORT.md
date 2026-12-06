# SmartLearn — Legacy `institute1/` Deletion Report

> **Report Date:** 2026-12-02  
> **Repository:** `Aditya-Kumar-Sah-CSE/Institute` (`D:\smart learn`)  
> **Comparison Baseline:** `main` (`5657de6181254312cbec1b41f7dfc189bbf951c0`, `712` files under `institute1/`) vs `deploy/fastapi-staging` (`b97bd2e25069638f5d0d20381ef51fd04395f183`, `0` files under `institute1/`)  
> **Action Taken:** **Read-only audit only** — nothing deleted or restored on any branch or working tree.

---

## 1. Exact Affected Paths (`712` Files Removed on `deploy/fastapi-staging`)

`git ls-tree -r --name-only main -- institute1/` returns **`712`** tracked files on `main` (`git diff --numstat main..HEAD -- institute1/` shows **`712`** deletions, **`0`** files remaining on `HEAD`):

| Path Prefix / Group | File Count | Contents Summary |
|---|---:|---|
| `institute1/src/app/` | `153` | Legacy pre-split Next.js App Router pages and route handlers |
| `institute1/src/features/` | `98` | Legacy feature components/actions |
| `institute1/supabase/migrations/` | `90` | Older migration subset (`001`–`090` era, superseded by `157` files in `BCE/supabase/migrations/`) |
| `institute1/tools/apache-maven-3.9.4/` | `89` | Embedded Maven binary/JAR toolchain distribution |
| `institute1/src/components/` | `72` | Legacy UI components |
| `institute1/src/lib/` | `43` | Legacy Supabase/helper utilities |
| `institute1/public/images/` (+ other `public/` assets) | `12` | Icons, `manifest.json`, `sw.js`, static PNGs |
| `institute1/scripts/database/` | `2` | Legacy DB helper scripts |
| `institute1/src/{services,styles,types}/` | `6` | `2` files each (`services`, `styles`, `types`) |
| `institute1/*` root dumps, logs, debug scripts & docs | `147` | Historical `.log`/`.txt` build outputs (`build-log*.txt`, `lint_*.txt`, `err.log`, `dev_server*.log`), DB/profile JSON dumps (`all_users.json`, `db_audit.json`, `courses_dump*.json`), ad-hoc `*.js` fixers (`create_superadmin.js`, `fix-rls.js`, `run-migration.js`), `doc/*` implementation notes, `package.json`, `next.config.ts`, `tsconfig.json`, `middleware.ts`, `supabase/config.toml` |
| **Total** | **`712`** | Exact extension breakdown: `230` `.tsx`, `94` `.ts`, `90` `.sql`, `50` `.css`, `49` `.jar`, `48` `.js`, `30` `.txt`, `30` extensionless, `22` `.license`, `16` `.json`, `12` `.md`, `10` `.png`, `8` `.log`, `5` `.html`, `3` `.mjs`, `2` `.gitignore`/`.cmd`/`.xml`/`.dll`, `1` `.npmrc`/`.ps1`/`.ico`/`.toml`/`.conf`/`.properties`/`.py` |

---

## 2. Git History

- **On `main` (`5657de6181254312cbec1b41f7dfc189bbf951c0`):** The last commits modifying `institute1/` were `81f39c1` (`fix: resolve production build errors across institute1 and BCE`), following `9314be3` (`feat: Add Voice-Controlled LaTeX Code & Template Workspace integrated with Smart Learn AI Agent`), `6f5abd8`, `6cf4365`, and `eb16823`.
- **On `deploy/fastapi-staging`:** Commit [`a74f949136fdd2bd37ce1b41f7dfc189bbf951c0`](https://github.com/Aditya-Kumar-Sah-CSE/Institute/commit/a74f949136fdd2bd37ce1b41f7dfc189bbf951c0) (`Prepare SmartLearn modular FastAPI staging deployment`) removed all `712` files under `institute1/` in a single commit alongside scaffolding [`api_fastapi/`](file:///d:/smart%20learn/BCE/api_fastapi). Subsequent commits (`bd02f0f`, `fb22fb8`, `2661847`, `b97bd2e`) did not touch `institute1/`.
- **Production Integrity:** Because all `712` deletions exist **only** on `deploy/fastapi-staging` and `main` remains untouched at `5657de6181254312cbec1b41f7dfc189bbf951c0`, full Git history of `institute1/` remains preserved in `main` and commit `81f39c1` regardless of branch direction.

---

## 3. Dependency Audit (Monorepo Root, `BCE/`, `tools/`)

1. **Monorepo Root Configuration:**
   - [`package.json`](file:///d:/smart%20learn/package.json) delegates every script (`dev`, `build`, `start`, `lint`) strictly via `npm --prefix BCE run ...` and points `companion` to `node tools/smart-learn-companion/companion.js`.
   - [`vercel.json`](file:///d:/smart%20learn/vercel.json) runs `npm --prefix BCE install` and `npm --prefix BCE run build` (and Vercel project `prj_ipJAVQLZHDO7S0xx5ZRXlZQzpKck` has Root Directory set to `BCE`).
   - **Zero** root build, cron, or deploy config depends on `institute1/`.
2. **`BCE/` Application & Backend (`src/`, `api_fastapi/`, `package.json`, `next.config.ts`):**
   - Full repository scan confirmed **`0`** TypeScript, JavaScript, Python, SQL, or config runtime imports referencing `institute1/`.
   - Scanning all non-`institute1/` files across `BCE/` and `tools/` found **`21`** matches, none in active application runtime:
     - `3` obsolete standalone utility scripts in `BCE/` with hardcoded `d:\Institute\institute1` paths (`extract_dup.js:4,24`, `reorder-layout.js:26`, `tmp_audit_db.js:4,90-91`).
     - [`supabase/config.toml`](file:///d:/smart%20learn/BCE/supabase/config.toml#L5) retains legacy `project_id = "institute1"` (local CLI metadata string only).
     - [`SUPABASE_SETUP.md`](file:///d:/smart%20learn/BCE/SUPABASE_SETUP.md#L13-L16), [`doc/implementation_plan_apprB`](file:///d:/smart%20learn/BCE/doc/implementation_plan_apprB#L15), [`SMARTLEARN_MIGRATION_AUDIT.md`](file:///d:/smart%20learn/BCE/SMARTLEARN_MIGRATION_AUDIT.md#L30), [`PRODUCTION_READINESS_AUDIT.md`](file:///d:/smart%20learn/BCE/PRODUCTION_READINESS_AUDIT.md), and [`PRODUCTION_RELEASE_REPORT.md`](file:///d:/smart%20learn/BCE/PRODUCTION_RELEASE_REPORT.md) contain documentation/audit references only.
3. **Repository Root Historical Docs (`211` additional text/markdown references):**
   - Strictly historical markdown implementation plans, `.patch`/`.txt` diff notes, `sync_landing.ps1`, and [`institute1_audit_report.md`](file:///d:/smart%20learn/institute1_audit_report.md). None are imported by Vercel, Render, or Next.js builds.

---

## 4. Risks of Restoring vs. Keeping Deleted

| Option | Risks & Trade-Offs |
|---|---|
| **Restore `institute1/` onto `deploy/fastapi-staging` / `main`** | **High operational & security noise:** re-introduces `147+` debug logs, HTML error dumps, DB JSON exports, bundled Maven `.jar`/`.dll` binaries (`89` files), outdated `90`-file migration tree, and legacy `.js` DB mutation scripts (`create_superadmin.js`, `fix-rls.js`), risking accidental execution or secret/scanner false positives while duplicating outdated Next.js code (`BCE` is the active Vercel/Render root). |
| **Keep `institute1/` deleted on merge to `main` (without Git tag/sign-off)** | **Medium governance risk if unapproved:** merging `deploy/fastapi-staging` into `main` without explicit owner sign-off removes `712` tracked files from `HEAD` (`main`) and could surprise collaborators expecting `institute1/` to stay browsable at tip of `main`. Also, any untracked credential history inside `institute1/` stays in Git history regardless unless rewritten (separate concern). |
| **Recommended Balanced Disposition (Keep deleted + Archive tag)** | **Lowest risk:** (1) Obtain explicit repository owner sign-off, (2) create a lightweight annotated preservation branch/tag from `main` prior to merge (e.g., `archive/pre-fastapi-institute1` at `5657de6`), (3) verify no separate external Vercel/Render service points Root Directory to `institute1/`, and (4) allow the `institute1/` deletion commit to merge into `main` while leaving Git history recoverable in one checkout. |

---

## 5. Recommended Merge Strategy

1. **Confirm External Hosting Pointers:** Verify in Vercel and Render dashboards that no secondary project deploys `Root Directory = institute1` (only `institute` -> `BCE` and `smartlearn-fastapi-staging` -> `BCE/api_fastapi` were verified).
2. **Preserve Clean Reference Point:** Before merging `deploy/fastapi-staging` -> `main`, tag the last `main` commit containing `institute1/` (`git branch archive/legacy-institute1 5657de6181254312cbec1b41f7dfc189bbf951c0 && git tag pre-fastapi-cutover-2026-12-02 5657de6181254312cbec1b41f7dfc189bbf951c0`).
3. **Merge via Reviewed PR (Never Blind Squash Without Reviewing `a74f949`):** Keep `a74f949` and follow-up commits in PR history from `deploy/fastapi-staging` -> `main`, after explicit owner approval of the `712`-file removal and committing/ignoring the finalized cutover docs and Migration `159`.
4. **Post-Merge Housekeeping:** Optionally clean up or quarantine the 3 stale `d:\Institute\institute1`-hardcoded root scripts (`BCE/extract_dup.js`, `BCE/reorder-layout.js`, `BCE/tmp_audit_db.js`) in a separate cleanup commit.

