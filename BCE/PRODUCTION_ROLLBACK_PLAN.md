# Production rollback plan

Prepare and verify these rollback targets before cutover: previous Vercel deployment, previous FastAPI image/revision, prior environment settings, database backup/PITR timestamp, and Storage object backup/manifest. Keep their identifiers in the operator's private change record, not in this repository.

## Application rollback

1. Detect elevated 5xx, readiness failure, auth failure, private data exposure, or core course/enrollment failure.
2. Roll Vercel back to the last known-good deployment and restore its matching FastAPI backend URL/environment.
3. Roll FastAPI to its matching prior image/revision. Check `/health`, `/ready`, login, course catalog and an authorized staff path.
4. Revoke/rotate compromised integration credentials through their provider dashboards if a secret exposure is suspected.

## Database changes

- Application rollback does not reverse SQL. Do not drop tables/views or reverse RLS blindly. First determine whether a targeted policy/grant correction is safe and preserves access boundaries.
- Migration 160 should be applied only after verified backup and staging behavior. If it causes a compatibility or authorization incident, stop traffic to affected paths, preserve logs and catalog snapshots, and have the database owner assess a reviewed forward fix or restore plan.
- Restoring a full database snapshot can discard writes made after that snapshot. Require the database owner to assess data-loss window, Storage object consistency, and PITR recovery point before restore.
- Restore database and Storage files from matching recovery points where possible; validate Auth/profile references and object URLs after restore.

## Recovery validation

Run the critical smoke/authorization matrix in `POST_DEPLOYMENT_SMOKE_TEST.md`, confirm no cross-user access, verify notifications/enrollments and certificate file access, and monitor readiness/error rates before returning traffic. Record incident time, selected recovery point, known data-loss window, operator and outcome.
