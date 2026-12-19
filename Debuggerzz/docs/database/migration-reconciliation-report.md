# Migration Reconciliation Report (`157–159`, `160–162`, Host Certificate `160`)

> **Database Safety Status:** **READ-ONLY REPORT.** Zero migrations were renamed, edited, deleted, or executed.

## 1. Current Migration Divergence Across Branches & Worktrees

| Migration File | Location | Size | SHA-256 (12) | Status vs Production |
| --- | --- | ---: | --- | --- |
| `157_live_battle_competitive_upgrade.sql` | `origin/main` | 30,320 B | `2EF6C8571E91` | **Canonical on `origin/main`** (missing from `optimize-login`) |
| `158_live_battle_realtime_hardening.sql` | `origin/main` | 4,184 B | `1CAD0043F456` | **Canonical on `origin/main`** (missing from `optimize-login`) |
| `159_battle_leaderboard_and_cert_hardening.sql` | `origin/main` | 11,143 B | `68835AC5FDB8` | **Canonical on `origin/main`** (missing from `optimize-login`) |
| `160_security_remediation_hardening.sql` | `optimize-login` (also duplicated in `supabase/proposed/`) | 46,865 B | `0ECC55111B2A` | **NOT on `origin/main`** — collides with host-cert `160` |
| `161_public_coding_profile_links_and_credentials.sql` | `d:\smart learn` untracked (backed up) | 3,215 B | `FE7536DC95CF` | **NOT on `origin/main`** |
| `162_contest_reminders_push_and_host_certificates.sql` | `d:\smart learn` untracked (backed up) | 5,725 B | `287EE0F6FE60` | **NOT on `origin/main`** — conflicts with `159` & host-cert `160` |
| `160_battle_host_certificates.sql` | `.wt-battle-audit-upgrade` & `D:\smart learn-integration` untracked (backed up) | 6,566 B | `0F14D145C217` | **NOT on `origin/main`** — collides with security `160` & `162` |
| `production_security_hardening_unversioned.sql` | `D:\smart learn-integration` `supabase/proposed/` (backed up) | 8,017 B | `13F6DB227CCD` | Unversioned draft; overlaps `profiles` & `coding_battle_participants` |

**Pre-existing historical prefix duplicates (do NOT renumber already-applied history):** `028`, `072`, `074`, `079`, `083`, `105`, `115`, `116`, `132`, `134`.

## 2. Exact SQL Object Conflicts & Risks

### Conflict A: `optimize-login 160` Overwrites `157` & `158` Functions/Policies
`160_security_remediation_hardening.sql` redefines objects that `origin/main` already hardened in `157` and `158`:
- `public.code_arena_is_battle_creator` (updated in `157`)
- `public.code_arena_is_battle_participant` (updated in `158` — note parameter-name mismatch causes PostgreSQL `42P13: cannot change name of input parameter` if recreated without `DROP FUNCTION` or matching arg name!)
- RLS policies:
  - `Code Arena battles visible to users ON public.coding_battles` (`158`)
  - `Code Arena submissions ... ON public.coding_submissions` (`157`)
  - `Code Arena participants ... ON public.coding_battle_participants` (`157`)
- **Risk:** Applying `160` verbatim after `157–159` will regress live-battle visibility, participant integrity, or Realtime authorization rules — or fail mid-migration with `42P13`.

### Conflict B: Two Incompatible Host Certificate Designs (`160_battle_host_certificates.sql` vs `162`)
- **`.wt-battle-audit-upgrade` `160_battle_host_certificates.sql`**:
  - Creates a dedicated table `public.coding_battle_host_certificates` with 1 host-only RLS policy and 3 indexes.
  - Redefines `public.verify_certificate_by_code` (which `origin/main 157` also defines!).
- **`optimize-login` `162_contest_reminders_push_and_host_certificates.sql`**:
  - Bundles three features together: contest reminder indexes, `push_subscriptions` + `push_delivery_queue` tables/triggers, **AND** host certificates stored inside `public.certificates` with `certificate_type IN ('PARTICIPATION', 'WINNER', 'COURSE', 'SHEET', 'participant', 'host')`.
  - **Direct index bug vs `159`:** `162` drops constraint `certificates_user_battle_unique` (wrong name!), leaving `159`'s partial unique index `idx_certificates_battle_user_unique ON public.certificates(user_id, battle_id)` intact. That prevents a host from holding both a participant and a host certificate in `public.certificates`.
- **Risk:** Merging both architectures leaves orphaned tables/routes and broken certificate verification.

### Conflict C: `161_public_coding_profile_links_and_credentials.sql`
- Recreates `public.public_profiles` view (`WITH (security_barrier = true, security_invoker = false)`) with `GRANT SELECT ... TO anon, authenticated`.
- **Risk:** Must confirm column/privacy projection aligns with `origin/main` profile components and the security hardening goals of `160` (and `production_security_hardening_unversioned.sql`) before executing.

### Conflict D: `production_security_hardening_unversioned.sql`
- Modifies `public.profiles` (`profiles_visible_to_owner_or_active_admin`) and `public.coding_battle_participants` (`coding_battle_participants_private_select`), adding `public.is_active_profile_admin`.
- Overlaps policy logic in both `157–158` and `optimize-login 160`.

## 3. Recommended Non-Destructive Reconciliation Plan (Requires Explicit Approval)

1. **Keep `001–159` frozen** on `origin/main`. Never edit, rename, or delete applied production migrations.
2. **Choose ONE host-certificate schema** before numbering anything:
   - *Option 1 (Cleaner separation, lower regression risk):* Dedicated `public.coding_battle_host_certificates` table (from `wt-battle-audit 160`), preserving `157`'s `verify_certificate_by_code` extensions cleanly.
   - *Option 2 (Single `certificates` table):* Use `162`'s approach, explicitly dropping `idx_certificates_battle_user_unique` cleanly and adding `(user_id, battle_id, certificate_type)` uniqueness.
3. **Rebase/rewrite `160_security_remediation_hardening.sql` into a delta migration `160_security_remediation_delta.sql`** that keeps ALL `157–159` battle/realtime hardening intact (matching `code_arena_is_battle_participant` arg names exactly) and only adds missing non-battle hardening (`profiles`, `chat_*`, `doubts*`, `has_batch_access`, etc.). Reconcile `production_security_hardening_unversioned.sql` into this same diff review.
4. **Sequential numbering after approval:**
   - `160_security_remediation_delta.sql` (reconciled delta — no regressions over `157–159`)
   - `161_public_coding_profile_links_and_credentials.sql` (privacy-reviewed `public_profiles` view)
   - `162_contest_reminders_and_web_push.sql` (split cleanly from host certificates!)
   - `163_battle_host_certificates.sql` (chosen single host-certificate architecture + `verify_certificate_by_code` merge)
5. **Test on staging first** (never directly on production), run `api_fastapi/tests/test_migration_157_and_rls_security.py` + `test_profile_status_enforcement.py`, and remove the duplicate `supabase/proposed/160_security_remediation_hardening.sql` only after promotion.

