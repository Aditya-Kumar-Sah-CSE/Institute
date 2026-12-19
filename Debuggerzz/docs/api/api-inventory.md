# Complete API Inventory (`origin/main` Snapshot)

> **No API endpoints were deleted or modified.** Zero-UI routes marked `HOLD` must have external/mobile/cron consumers verified before any deprecation.

- **Next.js App Router API routes:** 112 (`src/app/api/**/route.ts`)
- **FastAPI endpoints:** 30 (`api_fastapi/app/`)
- **Routes with zero `src/` callers on `origin/main`:** 18 (includes crons, PWA share target, health, test-covered routes, dev-only route, and uncertain-consumer routes)

## 1. Next.js App Router Routes (112)

| Endpoint | Methods | Purpose | Authentication | Frontend Consumers (`src/`) | Backend / BFF | Cron / External | Duplicate Candidates | Recommendation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/api/admin/nptel/sync` | `POST` | Trigger NPTEL course sync (admin) | `requireAdmin` | 1 (page.tsx) | — | — | Shares NPTELSyncService with /api/cron/nptel/sync | KEEP |
| `/api/admin/users/[id]` | `PATCH,DELETE` | Update or delete user (admin) | `getUser` | 0 | — | — | Overlaps /api/super-admin/users & FastAPI admin/users | HOLD — Verify external/mobile consumers before removal |
| `/api/ai/agent-tool` | `POST` | Execute AI agent tool with permission check | `getUser` | 1 (agent-tools-client.ts) | — | tests/live-battle-upgrade.test.ts | Near-duplicate of /api/ai/gemini-live-tool | KEEP — Consolidate shared helper later |
| `/api/ai/autonomous-coding` | `POST` | Autonomous coding agent execution | `getUser` | 1 (SmartAgentSessionContext.tsx) | — | tests/live-battle-upgrade.test.ts | — | KEEP |
| `/api/ai/gemini-live-token` | `POST` | Mint ephemeral Gemini Live voice token | `getUser` | 1 (gemini-live-session.ts) | — | tests/live-battle-upgrade.test.ts | — | KEEP |
| `/api/ai/gemini-live-tool` | `POST` | Execute Gemini Live tool call | `getUser` | 1 (gemini-live-session.ts) | — | tests/live-battle-upgrade.test.ts | Near-duplicate of /api/ai/agent-tool | KEEP — Consolidate shared helper later |
| `/api/ai/summarize` | `POST` | Compact/summarize chat memory | `getUser` | 0 | — | tests/live-battle-upgrade.test.ts | — | KEEP |
| `/api/ai/transcribe` | `POST` | Transcribe voice audio | `getUser` | 1 (speech-recorder.ts) | — | tests/live-battle-upgrade.test.ts | — | KEEP |
| `/api/auth/callback` | `GET` | Supabase OAuth/OTP callback | `middleware-only/check` | 1 (middleware.ts) | — | OAuth redirect callback | — | KEEP |
| `/api/auth/google-drive/callback` | `GET` | Google Drive OAuth flow | `getUser` | 2 (route.ts, google-drive.ts) | — | OAuth redirect callback | — | KEEP |
| `/api/auth/google-drive/connect` | `GET` | Google Drive OAuth flow | `getUser` | 1 (StorageUsageIndicator.tsx) | — | OAuth redirect callback | — | KEEP |
| `/api/code-arena/files/create` | `POST` | Cloud workspace file op: create | `getCodeArenaActor` | 1 (PersonalCompiler.tsx) | — | — | Overlaps FastAPI /api/v1/runtimes/workspace/files | KEEP |
| `/api/code-arena/files/delete` | `POST` | Cloud workspace file op: delete | `getCodeArenaActor` | 1 (PersonalCompiler.tsx) | — | — | Overlaps FastAPI /api/v1/runtimes/workspace/files | KEEP |
| `/api/code-arena/files/read` | `GET` | Cloud workspace file op: read | `getCodeArenaActor` | 1 (PersonalCompiler.tsx) | — | — | Overlaps FastAPI /api/v1/runtimes/workspace/files | KEEP |
| `/api/code-arena/files/rename` | `POST` | Cloud workspace file op: rename | `getCodeArenaActor` | 1 (PersonalCompiler.tsx) | — | — | Overlaps FastAPI /api/v1/runtimes/workspace/files | KEEP |
| `/api/code-arena/files/reset` | `POST` | Cloud workspace file op: reset | `getCodeArenaActor` | 1 (PersonalCompiler.tsx) | — | — | Overlaps FastAPI /api/v1/runtimes/workspace/files | KEEP |
| `/api/code-arena/files/tree` | `GET,POST` | Cloud workspace file op: tree | `getCodeArenaActor` | 1 (PersonalCompiler.tsx) | — | — | Overlaps FastAPI /api/v1/runtimes/workspace/files | KEEP |
| `/api/code-arena/files/write` | `POST` | Cloud workspace file op: write | `getCodeArenaActor` | 2 (PersonalCompiler.tsx, GuidedCourseWorkspace.tsx) | — | — | Overlaps FastAPI /api/v1/runtimes/workspace/files | KEEP |
| `/api/code-arena/game/leaderboard` | `GET` | Breaker game API: leaderboard | `getCodeArenaActor` | 1 (page.tsx) | — | — | Overlaps FastAPI /api/v1/games/leaderboard | KEEP |
| `/api/code-arena/game/progress` | `GET` | Breaker game API: progress | `getCodeArenaActor` | 1 (page.tsx) | — | — | — | KEEP |
| `/api/code-arena/game/progress/sync` | `POST` | Breaker game API: sync | `getCodeArenaActor` | 1 (page.tsx) | — | — | — | KEEP |
| `/api/code-arena/game/session/start` | `POST` | Breaker game API: start | `getCodeArenaActor` | 1 (page.tsx) | — | — | — | KEEP |
| `/api/code-arena/game/session/submit` | `POST` | Breaker game API: submit | `getCodeArenaActor` | 1 (page.tsx) | — | — | — | KEEP |
| `/api/code-arena/game/store` | `GET,POST` | Breaker game API: store | `getCodeArenaActor` | 1 (page.tsx) | — | — | — | KEEP |
| `/api/code-arena/terminal/execute` | `POST` | Virtual shell / compiler terminal execution | `getCodeArenaActor` | 1 (TerminalWorkspace.tsx) | — | — | — | KEEP |
| `/api/coding/accounts/[platform]` | `DELETE` | Linked competitive coding platform account | `getCodeArenaActor` | 6 (CodingAccounts.tsx, CodeChefProfileCard.tsx, CodeforcesProfileCard.tsx) | — | — | — | KEEP |
| `/api/coding/accounts/[platform]/sync` | `POST` | Linked competitive coding platform account | `getCodeArenaActor` | 6 (CodingAccounts.tsx, CodeChefProfileCard.tsx, CodeforcesProfileCard.tsx) | — | — | — | KEEP |
| `/api/coding/accounts` | `GET,POST` | Linked competitive coding platform account | `getCodeArenaActor` | 6 (CodingAccounts.tsx, CodeChefProfileCard.tsx, CodeforcesProfileCard.tsx) | — | — | — | KEEP |
| `/api/coding/activity` | `GET` | Student coding activity heatmap | `getUser` | 1 (SheetDetailClient.tsx) | — | — | — | KEEP |
| `/api/coding/analyze` | `POST` | AI code complexity/quality analysis | `getCodeArenaActor` | 2 (CodeEditor.tsx, GuidedCourseWorkspace.tsx) | — | tests/live-battle-upgrade.test.ts | — | KEEP |
| `/api/coding/battles/[id]/certificate` | `GET,POST` | Live coding battle management / gameplay | `getUser` | 2 (BattleArenaClient.tsx, BattleEndScreen.tsx) | — | tests/leaderboard-exclusion-and-cert-fix.test.ts, tests/live-battle-upgrade.test.ts, tests/load/battle-k6.js | — | KEEP |
| `/api/coding/battles/[id]/disqualify` | `POST` | Live coding battle management / gameplay | `getCodeArenaActor` | 1 (BattleHostDashboard.tsx) | — | tests/battle-ux-hardening.test.ts | — | KEEP |
| `/api/coding/battles/[id]/finalize` | `POST` | Live coding battle management / gameplay | `getCodeArenaActor` | 2 (BattleHostDashboard.tsx, InstructorCodeArenaClient.tsx) | — | — | Shares logic with /api/cron/finalize-battles | KEEP |
| `/api/coding/battles/[id]/host-dashboard` | `GET` | Live coding battle management / gameplay | `getCodeArenaActor` | 2 (BattleHostDashboard.tsx, useBattleRealtime.ts) | — | tests/battle-ux-hardening.test.ts, tests/leaderboard-exclusion-and-cert-fix.test.ts, tests/live-battle-upgrade.test.ts | — | KEEP |
| `/api/coding/battles/[id]/leaderboard` | `GET` | Live coding battle management / gameplay | `getCodeArenaActor` | 2 (BattleAnalyticsModal.tsx, BattleArenaClient.tsx) | — | tests/leaderboard-exclusion-and-cert-fix.test.ts, tests/live-battle-upgrade.test.ts, tests/load/battle-k6.js | — | KEEP |
| `/api/coding/battles/[id]/leave` | `POST` | Live coding battle management / gameplay | `getCodeArenaActor` | 2 (BattleArenaClient.tsx, BattleLobby.tsx) | — | tests/battle-ux-hardening.test.ts | — | KEEP |
| `/api/coding/battles/[id]/participants` | `POST` | Live coding battle management / gameplay | `getCodeArenaActor` | 1 (BattleLobby.tsx) | — | — | — | KEEP |
| `/api/coding/battles/[id]/report-activity` | `POST` | Live coding battle management / gameplay | `getCodeArenaActor` | 1 (BattleArenaClient.tsx) | — | tests/battle-ux-hardening.test.ts | — | KEEP |
| `/api/coding/battles/[id]` | `GET,PATCH,DELETE` | Live coding battle management / gameplay | `getCodeArenaActor` | 10 (BattleAnalyticsModal.tsx, BattleArenaClient.tsx, BattleEndScreen.tsx) | — | tests/battle-flow-and-split.test.ts, tests/battle-realtime.test.ts, tests/battle-ux-hardening.test.ts | — | KEEP |
| `/api/coding/battles/[id]/start` | `POST` | Live coding battle management / gameplay | `getCodeArenaActor` | 2 (BattleLobby.tsx, InstructorCodeArenaClient.tsx) | — | — | — | KEEP |
| `/api/coding/battles/[id]/teams` | `GET,POST` | Live coding battle management / gameplay | `getCodeArenaActor` | 2 (BattleAnalyticsModal.tsx, BattleLobby.tsx) | — | tests/battle-flow-and-split.test.ts | — | KEEP |
| `/api/coding/battles/internal-sources` | `GET,POST` | Live coding battle management / gameplay | `getCodeArenaActor` | 1 (CreateBattleWizard.tsx) | — | — | — | KEEP |
| `/api/coding/battles/join` | `POST` | Live coding battle management / gameplay | `getCodeArenaActor` | 3 (BattleRegistrationModal.tsx, CodeArenaClientHome.tsx, InstructorCodeArenaClient.tsx) | — | tests/battle-flow-and-split.test.ts | — | KEEP |
| `/api/coding/battles` | `GET,POST` | Live coding battle management / gameplay | `getCodeArenaActor` | 11 (DashboardAlertMarquee.tsx, BattleAnalyticsModal.tsx, BattleArenaClient.tsx) | — | tests/battle-flow-and-split.test.ts, tests/battle-realtime.test.ts, tests/battle-ux-hardening.test.ts | — | KEEP |
| `/api/coding/certificates/[id]` | `PATCH` | Update certificate metadata | `getCodeArenaActor` | 1 (CertificateRenderer.tsx) | — | tests/leaderboard-exclusion-and-cert-fix.test.ts, tests/live-battle-upgrade.test.ts | — | KEEP |
| `/api/coding/codeforces/search` | `GET` | Instructor Codeforces problem search | `getCodeArenaActor` | 0 | — | — | — | HOLD — Verify external/mobile consumers before removal |
| `/api/coding/contests/registrations` | `GET,POST` | Contest feed / registration / verification | `getCodeArenaActor` | 1 (UpcomingContestsAlert.tsx) | — | — | — | KEEP |
| `/api/coding/contests` | `GET` | Contest feed / registration / verification | `middleware-only/check` | 7 (DashboardAlertMarquee.tsx, DashboardContestCard.tsx, LiveContestHub.tsx) | Cron/UI caches | — | — | KEEP |
| `/api/coding/contests/verify` | `POST` | Contest feed / registration / verification | `getCodeArenaActor` | 1 (UpcomingContestsAlert.tsx) | — | — | — | KEEP |
| `/api/coding/execute` | `POST` | Run code (delegates Node/JS to FastAPI) | `getUser` | 7 (BattleArenaClient.tsx, CodeEditor.tsx, PersonalCompiler.tsx) | Calls FastAPI /api/v1/code/execute for Node/JS | — | BFF target for FastAPI /api/v1/code/execute | KEEP |
| `/api/coding/problems/[id]/last-submission` | `GET` | Coding problem query / testcases / import | `getCodeArenaActor` | 2 (CodeEditor.tsx, SheetDetailClient.tsx) | — | — | — | KEEP |
| `/api/coding/problems/[id]` | `GET` | Coding problem query / testcases / import | `getCodeArenaActor` | 8 (CodeEditor.tsx, CreateBattleWizard.tsx, CreateSheetWizard.tsx) | FastAPI BFF fallback target | — | BFF target for FastAPI /api/v1/code/problems/{id} | KEEP |
| `/api/coding/problems/[id]/testcases` | `GET` | Coding problem query / testcases / import | `getCodeArenaActor` | 0 | — | — | — | HOLD — Verify external/mobile consumers before removal |
| `/api/coding/problems/hub` | `GET` | Coding problem query / testcases / import | `getCodeArenaActor` | 0 | — | — | — | HOLD — Verify external/mobile consumers before removal |
| `/api/coding/problems/import` | `POST` | Coding problem query / testcases / import | `getCodeArenaActor` | 4 (CreateBattleWizard.tsx, CreateSheetWizard.tsx, ImportProblemModal.tsx) | — | — | — | KEEP |
| `/api/coding/problems/mcq` | `POST` | Coding problem query / testcases / import | `getCodeArenaActor` | 1 (McqCreatorModal.tsx) | — | — | — | KEEP |
| `/api/coding/problems` | `GET` | Coding problem query / testcases / import | `getCodeArenaActor` | 8 (CodeEditor.tsx, CreateBattleWizard.tsx, CreateSheetWizard.tsx) | FastAPI BFF fallback target | tests/fastapi-proxy.test.ts | BFF target for FastAPI /api/v1/code/problems | KEEP |
| `/api/coding/sheets/[id]/aptitude-progress` | `GET,POST,PATCH` | Coding sheet CRUD / enrollment / progress | `getCodeArenaActor` | 1 (AptitudeSheetDetailClient.tsx) | — | — | — | KEEP |
| `/api/coding/sheets/[id]/certificate` | `GET,POST` | Coding sheet CRUD / enrollment / progress | `getUser` | 5 (AptitudeSheetDetailClient.tsx, RoadmapSheetDetailClient.tsx, SheetDetailClient.tsx) | — | tests/leaderboard-exclusion-and-cert-fix.test.ts | — | KEEP |
| `/api/coding/sheets/[id]/enroll` | `POST` | Coding sheet CRUD / enrollment / progress | `getCodeArenaActor` | 3 (PublicSheetViewer.tsx, SheetDetailClient.tsx, SheetsListClient.tsx) | — | — | — | KEEP |
| `/api/coding/sheets/[id]/roadmap-progress` | `GET,POST,PATCH` | Coding sheet CRUD / enrollment / progress | `getCodeArenaActor` | 1 (RoadmapSheetDetailClient.tsx) | — | — | — | KEEP |
| `/api/coding/sheets/[id]` | `GET,PATCH,DELETE` | Coding sheet CRUD / enrollment / progress | `getCodeArenaActor` | 10 (PublicSheetViewer.tsx, AptitudeSheetDetailClient.tsx, CreateSheetWizard.tsx) | — | tests/leaderboard-exclusion-and-cert-fix.test.ts | — | KEEP |
| `/api/coding/sheets/[id]/sql-progress` | `GET,POST,PATCH` | Coding sheet CRUD / enrollment / progress | `getCodeArenaActor` | 1 (SqlSheetDetailClient.tsx) | — | — | — | KEEP |
| `/api/coding/sheets/[id]/tcs-mocks` | `GET,POST` | Coding sheet CRUD / enrollment / progress | `getCodeArenaActor` | 1 (TcsMockExamAndAnalysisView.tsx) | — | — | — | KEEP |
| `/api/coding/sheets/[id]/tcs-progress` | `GET,POST,PATCH` | Coding sheet CRUD / enrollment / progress | `getCodeArenaActor` | 1 (TcsPrepSheetDetailClient.tsx) | — | — | — | KEEP |
| `/api/coding/sheets` | `GET,POST` | Coding sheet CRUD / enrollment / progress | `getCodeArenaActor` | 10 (PublicSheetViewer.tsx, AptitudeSheetDetailClient.tsx, CreateSheetWizard.tsx) | FastAPI BFF fallback target | tests/leaderboard-exclusion-and-cert-fix.test.ts | BFF target for FastAPI /api/v1/code/sheets | KEEP |
| `/api/coding/snippets/[id]` | `DELETE` | Saved compiler snippet CRUD | `getCodeArenaActor` | 0 | — | — | — | HOLD — Verify external/mobile consumers before removal |
| `/api/coding/snippets` | `GET,POST` | Saved compiler snippet CRUD | `getCodeArenaActor` | 1 (PersonalCompiler.tsx) | — | — | — | KEEP |
| `/api/coding/submissions` | `POST,GET` | Coding submissions list / submit | `getCodeArenaActor` | 2 (BattleArenaClient.tsx, CodeEditor.tsx) | FastAPI BFF fallback target | tests/live-battle-upgrade.test.ts, tests/load/battle-k6.js | BFF target for FastAPI /api/v1/code/submissions | KEEP |
| `/api/coding/testcases/expected` | `POST` | Evaluate/fetch expected testcase output | `getCodeArenaActor` | 1 (CodeEditor.tsx) | — | tests/live-battle-upgrade.test.ts | — | KEEP |
| `/api/cron/cleanup-pending-users` | `GET` | Scheduled job: cleanup-pending-users | `CRON_SECRET` | 0 | — | Vercel cron (0 3 * * *) | — | KEEP |
| `/api/cron/cleanup-stories` | `GET` | Scheduled job: cleanup-stories | `CRON_SECRET` | 1 (stories.ts) | — | — | — | KEEP |
| `/api/cron/finalize-battles` | `GET` | Scheduled job: finalize-battles | `CRON_SECRET` | 0 | — | GitHub Action (*/5 * * * *) | Shares logic with /api/coding/battles/[id]/finalize | KEEP |
| `/api/cron/nptel/sync` | `GET` | Scheduled job: nptel/sync | `CRON_SECRET` | 0 | — | Vercel cron (0 0 * * *) | Shares NPTELSyncService with /api/admin/nptel/sync | KEEP |
| `/api/drive/files/[fileId]` | `GET,DELETE` | Google Drive file proxy / resumable upload | `getUser` | 2 (ChatComposer.tsx, storage-service.ts) | — | — | — | KEEP |
| `/api/drive/upload/resumable` | `POST` | Google Drive file proxy / resumable upload | `getUser` | 2 (ChatComposer.tsx, SolutionEditor.tsx) | — | — | — | KEEP |
| `/api/games/create` | `POST` | Multiplayer mini-game session/stats API | `getUser` | 3 (page.tsx) | — | — | Overlaps FastAPI /api/v1/games/sessions | KEEP |
| `/api/games/forfeit` | `POST` | Multiplayer mini-game session/stats API | `getUser` | 2 (page.tsx) | — | — | — | KEEP |
| `/api/games/join` | `POST` | Multiplayer mini-game session/stats API | `getUser` | 2 (page.tsx) | — | — | — | KEEP |
| `/api/games/move` | `POST` | Multiplayer mini-game session/stats API | `getUser` | 2 (page.tsx) | — | — | — | KEEP |
| `/api/games/ready` | `POST` | Multiplayer mini-game session/stats API | `getUser` | 2 (page.tsx) | — | — | — | KEEP |
| `/api/games/rematch` | `POST` | Multiplayer mini-game session/stats API | `getUser` | 2 (page.tsx) | — | — | — | KEEP |
| `/api/games/session/[gameId]` | `GET` | Multiplayer mini-game session/stats API | `getUser` | 4 (page.tsx) | — | — | — | KEEP |
| `/api/games/stats` | `GET` | Multiplayer mini-game session/stats API | `getUser` | 2 (page.tsx) | FastAPI BFF fallback target | — | BFF target for FastAPI /api/v1/games/stats | KEEP |
| `/api/gamification/badges/list` | `GET` | Badges & monthly rewards API | `withApiHandler+getUser` | 1 (BadgesModal.tsx) | — | — | — | KEEP |
| `/api/gamification/badges` | `GET,POST` | Badges & monthly rewards API | `withApiHandler` | 3 (DynamicWrappers.tsx, BadgeCelebrator.tsx, BadgesModal.tsx) | — | — | — | KEEP |
| `/api/gamification/monthly` | `GET,POST` | Badges & monthly rewards API | `getUser` | 2 (DynamicWrappers.tsx, MonthlyCelebrator.tsx) | — | — | — | KEEP |
| `/api/goals` | `GET,POST,PATCH,DELETE` | Goals, routines & focus sessions API | `withApiHandler` | 5 (AddGoalDashboardCard.tsx, FocusModeScreen.tsx, GoalsClient.tsx) | — | — | — | KEEP |
| `/api/goals/routines/completions` | `GET,POST` | Goals, routines & focus sessions API | `getUser` | 3 (AddGoalDashboardCard.tsx, GoalsClient.tsx, PinnedGoalAlert.tsx) | — | — | — | KEEP |
| `/api/goals/routines` | `GET,POST` | Goals, routines & focus sessions API | `getUser` | 3 (AddGoalDashboardCard.tsx, GoalsClient.tsx, PinnedGoalAlert.tsx) | — | — | — | KEEP |
| `/api/goals/sessions` | `POST,PATCH,GET` | Goals, routines & focus sessions API | `getUser` | 5 (AddGoalDashboardCard.tsx, FocusModeScreen.tsx, GoalsClient.tsx) | — | — | — | KEEP |
| `/api/goals/stats` | `GET` | Goals, routines & focus sessions API | `getUser` | 2 (GoalsClient.tsx, PinnedGoalAlert.tsx) | — | — | — | KEEP |
| `/api/health` | `GET` | Service health probe (?db=true optional) | `public/env` | 1 (middleware.ts) | FastAPI BFF fallback target | Uptime / deploy probe | BFF target for FastAPI /api/v1/health | KEEP |
| `/api/nptel/courses` | `GET` | List NPTEL catalog courses | `getUser` | 1 (NptelCoursesClient.tsx) | — | — | — | KEEP |
| `/api/public/sheets/[slug]` | `GET` | Public cached sheet JSON endpoint | `middleware-only/check` | 0 | — | External/public consumer | — | KEEP |
| `/api/pwa-share-target` | `POST` | PWA Web Share Target receiver | `getUser` | 0 | — | public/manifest.json share_target | — | KEEP |
| `/api/share/[token]` | `GET,DELETE` | Temporary share token create/read/revoke | `getUser` | 0 | — | tests/leaderboard-exclusion-and-cert-fix.test.ts, tests/live-battle-upgrade.test.ts | — | KEEP |
| `/api/share` | `POST` | Temporary share token create/read/revoke | `withApiHandler` | 0 | — | tests/leaderboard-exclusion-and-cert-fix.test.ts, tests/live-battle-upgrade.test.ts | — | KEEP |
| `/api/sql/execute` | `POST` | Server-side SQL query execution | `getUser` | 0 | — | — | — | HOLD — Verify external/mobile consumers before removal |
| `/api/student/nptel/assignments` | `unknown` | Student NPTEL courses / assignments | `middleware-only/check` | 0 | — | — | Re-export alias of assignments/upcoming | KEEP (verify alias callers before deprecating) |
| `/api/student/nptel/assignments/upcoming` | `GET` | Student NPTEL courses / assignments | `getUser` | 0 | — | — | Aliased by /api/student/nptel/assignments | HOLD — Verify external/mobile consumers before removal |
| `/api/student/nptel/courses/[courseId]` | `DELETE` | Student NPTEL courses / assignments | `getUser` | 1 (NptelCoursesClient.tsx) | — | — | — | KEEP |
| `/api/student/nptel/courses` | `GET,POST` | Student NPTEL courses / assignments | `getUser` | 1 (NptelCoursesClient.tsx) | — | — | — | KEEP |
| `/api/super-admin/audit-logs` | `GET` | Super-admin console API | `requireSuperAdmin+withSafeApiHandler` | 0 | — | api_fastapi/tests/test_migration_157_and_rls_security.py | — | KEEP |
| `/api/super-admin/club` | `GET,POST,DELETE` | Super-admin console API | `requireAdmin` | 1 (SuperAdminClubManager.tsx) | — | — | — | KEEP |
| `/api/super-admin/club/upload` | `POST` | Super-admin console API | `requireAdmin` | 1 (SuperAdminClubManager.tsx) | — | — | — | KEEP |
| `/api/super-admin/features` | `GET,POST` | Super-admin console API | `requireSuperAdmin+withSafeApiHandler` | 1 (page.tsx) | — | — | — | KEEP |
| `/api/super-admin/landing` | `GET,POST,DELETE` | Super-admin console API | `requireSuperAdmin` | 1 (page.tsx) | — | — | — | KEEP |
| `/api/super-admin/overview` | `GET` | Super-admin console API | `requireSuperAdmin+withSafeApiHandler` | 1 (page.tsx) | — | — | Overlaps FastAPI /api/v1/admin/overview-stats | KEEP |
| `/api/super-admin/users` | `GET,PATCH,DELETE` | Super-admin console API | `requireSuperAdmin+withSafeApiHandler` | 1 (page.tsx) | — | — | Overlaps /api/admin/users/[id] & FastAPI admin/users | KEEP |
| `/api/test-schema` | `GET` | Dev-only DB schema inspection (404 in prod) | `requireSuperAdmin` | 0 | — | — | — | KEEP (dev-only; 404 in prod) |
| `/api/v1/[...path]` | `GET,POST,PUT,PATCH,DELETE` | BFF catch-all proxy to FastAPI backend | `middleware-only/check` | 2 (fastapi-bff.ts, fastapi-proxy.ts) | Proxies to FastAPI /api/v1/* | FastAPI gateway + tests | — | KEEP |
## 2. FastAPI Endpoints (30)

| Module | Endpoint | Method | Handler | Authentication | Next.js Overlap / Notes |
| --- | --- | --- | --- | --- | --- |
| `root` | `/health` | `GET` | `root_health` | `public` | Root liveness probe (overlaps Next.js /api/health) |
| `root` | `/ready` | `GET` | `root_readiness` | `public` | Root readiness probe |
| `platform` | `/api/v1/health` | `GET` | `health` | `public` | BFF fallback -> /api/health |
| `platform` | `/api/v1/health/ready` | `GET` | `readiness` | `public` | Readiness check (~ /api/health?db=true) |
| `platform` | `/api/v1/platform/leaderboard` | `GET` | `get_leaderboard` | `public` | No legacy /api/* equivalent (SSR or v1) |
| `platform` | `/api/v1/platform/me` | `GET` | `get_my_profile` | `get_current_profile` | No legacy /api/* equivalent (SSR or v1) |
| `platform` | `/api/v1/platform/dashboard` | `GET` | `get_dashboard_summary` | `get_current_profile` | No legacy /api/* equivalent (SSR or v1) |
| `courses` | `/api/v1/courses/catalog` | `GET` | `get_course_catalog` | `public` | No legacy /api/* equivalent (SSR or v1) |
| `courses` | `/api/v1/courses/{course_id}` | `GET` | `get_course_by_id` | `public` | No legacy /api/* equivalent (SSR or v1) |
| `courses` | `/api/v1/courses/{course_id}/lessons/{lesson_id}/complete` | `POST` | `mark_lesson_complete` | `get_current_profile` | No legacy /api/* equivalent (SSR or v1) |
| `code_arena` | `/api/v1/code/problems` | `GET` | `get_coding_problems` | `get_current_profile` | BFF fallback -> /api/coding/problems |
| `code_arena` | `/api/v1/code/problems/{problem_id}` | `GET` | `get_coding_problem_detail` | `get_current_profile` | BFF fallback -> /api/coding/problems/[id] |
| `code_arena` | `/api/v1/code/sheets` | `GET` | `get_public_coding_sheets` | `public` | BFF fallback -> /api/coding/sheets (note auth diff!) |
| `code_arena` | `/api/v1/code/submissions` | `GET` | `get_my_coding_submissions` | `get_current_profile` | BFF fallback -> /api/coding/submissions |
| `code_arena` | `/api/v1/code/execute` | `POST` | `execute_code` | `get_current_profile` | BFF fallback -> /api/coding/execute (Node/JS routed here) |
| `admin` | `/api/v1/admin/overview-stats` | `GET` | `get_admin_overview_stats` | `require_admin` | Overlaps /api/super-admin/overview |
| `admin` | `/api/v1/admin/users` | `GET` | `list_users_for_admin` | `require_admin` | Overlaps /api/super-admin/users |
| `admin` | `/api/v1/admin/users/{user_id}/role` | `PATCH` | `update_user_role` | `require_admin` | Overlaps /api/admin/users/[id] & /api/super-admin/users |
| `lab` | `/api/v1/lab/templates` | `GET` | `get_lab_templates` | `public` | No legacy /api/* equivalent (SSR or v1) |
| `lab` | `/api/v1/lab/sql-questions` | `GET` | `get_sql_questions` | `get_current_profile` | No legacy /api/* equivalent (SSR or v1) |
| `runtimes` | `/api/v1/runtimes/capabilities` | `GET` | `get_runtime_capabilities` | `public` | No legacy /api/* equivalent (SSR or v1) |
| `runtimes` | `/api/v1/runtimes/templates` | `GET` | `get_runtime_templates` | `public` | No legacy /api/* equivalent (SSR or v1) |
| `runtimes` | `/api/v1/runtimes/workspace/files` | `GET` | `get_workspace_files` | `get_current_profile` | Overlaps 7 /api/code-arena/files/* routes |
| `runtimes` | `/api/v1/runtimes/workspace/files` | `PUT` | `save_workspace_file` | `get_current_profile` | Overlaps 7 /api/code-arena/files/* routes |
| `runtimes` | `/api/v1/runtimes/workspace/files` | `DELETE` | `remove_workspace_file` | `get_current_profile` | Overlaps 7 /api/code-arena/files/* routes |
| `games` | `/api/v1/games/stats` | `GET` | `get_my_game_stats` | `get_current_profile` | BFF fallback -> /api/games/stats (shape differs) |
| `games` | `/api/v1/games/leaderboard` | `GET` | `get_breaker_leaderboard` | `public` | Overlaps /api/code-arena/game/leaderboard |
| `games` | `/api/v1/games/sessions` | `POST` | `create_game_session` | `get_current_profile` | Overlaps /api/games/create |
| `notifications` | `/api/v1/notifications` | `GET` | `list_my_notifications` | `get_current_profile` | No legacy /api/* equivalent (SSR or v1) |
| `notifications` | `/api/v1/notifications/{notification_id}/read` | `PATCH` | `mark_notification_read` | `get_current_profile` | No legacy /api/* equivalent (SSR or v1) |


## 3. Notable Risks Spotted (Read-Only)

1. `/api/drive/files/[fileId]` supports `isPublicCertificate`, but `/api/drive/` is not listed in `middleware.ts` `isPublicApi`.
2. `public/sw.js` configures caching for `/api/courses` and `/api/lessons`, which do not exist in `src/app/api/`.
3. `/api/coding/testcases/expected/route.ts` has an unreachable duplicate `return`.
4. `FastAPI` `.env.example` documents `RUN_RATE_LIMIT_DEFAULT`, while `app/core/config.py` defines `rate_limit_default_per_min` (no alias, silently ignored).
5. `src/app/api/coding/battles/[id]/report-activity` and `participants` are actively used on `origin/main` (`BattleArenaClient.tsx`, `BattleLobby.tsx`).
