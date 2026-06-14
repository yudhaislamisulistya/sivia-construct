# Database Gaps & Integration Notes

This document records places where the **frontend** needed something the database
(`database/init.sql`) does not provide, or where an external service is required.
Per the project rules, the database was **not** modified to suit the frontend — these
are documented here instead.

The schema itself is comprehensive (102 tables, RLS, views, seeds). Nothing was found
*missing* for the modelled domains. The gaps below are about **runtime services and
external integrations** that sit outside PostgreSQL/PostgREST.

## 0. RESOLVED — Authentication is now provided via additive migrations
`database/migrations/001_auth.sql` adds email/password auth **without touching
init.sql**: a `user_credentials` table (bcrypt), an HS256 JWT signer built on
pgcrypto, and `signup()` / `login()` / `me()` RPCs that issue PostgREST-valid JWTs
(claims `role=authenticated`, `sub`, `organization_id` — matching init.sql's RLS
helpers). `signup()` also creates a personal organization + owner membership so the
account is immediately usable.

`database/migrations/002_rls_fixes.sql` fixes one RLS defect in init.sql's `projects`
policies: they resolved the org by looking the project up *by id*, which fails on
INSERT/INSERT…RETURNING (the row doesn't exist yet), so authenticated users could not
create projects. 002 recreates the `projects` policies keyed on the row's own
`organization_id` column.

To activate: apply both migrations to the database, set `PGRST_JWT_SECRET` (in root
`.env`) equal to `app.jwt_secret` from 001, and restart PostgREST. The compose file
mounts them so a FRESH volume runs init → 001 → 002 automatically. Verified on a local
PostgreSQL 15: signup→login issues a signature-valid JWT, an authenticated user can
create projects, and anonymous access stays denied. **Change the dev secret for
production.** Section 1 below remains the original context.

## 1. (Historical) No JWT issuer — now addressed by migration 001 above
- `init.sql` defines the PostgREST roles `web_anon`, `authenticated`, `service_role`
  and full RLS, but the infrastructure has **no JWT-issuing auth provider**.
- Impact: in the default `anonymous` mode, only the public catalog is readable
  (`engineering_modules`, `engineering_standards`, `unit_definitions`, system
  `materials`/`section_profiles`, categories, capabilities). Every tenant table
  (projects, models, analyses, results, reports, files) returns **401/403** until a
  signed JWT with `sub` / `organization_id` claims is supplied.
- Frontend handling: a 3-mode auth architecture (`anonymous` | `jwt` | `demo`) is in
  place (`src/features/auth/`). When a JWT provider exists, set `VITE_AUTH_MODE=jwt`
  and call `setSession(token)` — the PostgREST client already forwards
  `Authorization: Bearer`. No DB change required; this is purely an external service.
- **Recommended (not applied):** add a `login` / `refresh` RPC or an external issuer
  (e.g. GoTrue) producing JWTs whose claims match `current_app_user_id()` /
  `current_organization_id()` used by the RLS policies.

## 2. No numerical solver / calculation service
- The database stores analysis **input, configuration, steps, matrices and results**
  but performs no engineering computation (correct per its responsibility boundary).
- There is no remote solver endpoint configured. The frontend therefore defaults to
  `UnavailableSolverAdapter` (`src/lib/engineering/solver/`) and never fabricates
  results. "Run analysis" saves intent and shows: *"Solver belum dikonfigurasi…"*.
- **Recommended (not applied):** a calculation service that reads a model + revision,
  writes `analysis_runs`, `calculation_steps`, `analysis_matrices`, and the
  `*_results` / `*_design_results` tables, then flips `analysis_runs.status`.

## 3. No object-storage uploader for `files`
- `files` stores object-storage **references** (`storage_provider`, `storage_bucket`,
  `storage_key`, `public_url`, `checksum_sha256`) — never binaries (correct).
- No storage backend (S3/MinIO/etc.) is configured, so the frontend exposes a
  `StorageAdapter` seam and shows a setup notice; it still lists file **metadata**
  from the table and offers download when `public_url` is present.
- **Recommended (not applied):** presigned-URL service + an `exports`/`reports`
  generator that fills `file_id` / `public_url`.

## 4. Aggregations computed client-side (no summary RPCs consumed)
- The dashboard metrics (counts of projects, runs, failed checks) are computed with
  individual `count=exact` PostgREST requests, wrapped so RLS denials degrade to "—".
- `init.sql` ships convenient summary **views** (`v_project_module_summary`,
  `v_analysis_run_summary`, `v_design_check_summary`, `v_bridge_design_summary`,
  `v_warehouse_analysis_summary`, `v_rc_biaxial_summary`,
  `v_steel_compression_summary`, `v_structural_model_summary`). These are **not yet
  consumed** by the UI (they require an authenticated session to return rows under
  `security_invoker`). Wiring them in is a future optimisation, not a gap.

## 5. Minor / cosmetic
- `engineering_modules.route_slug` / `launch_path` exist in the DB but the frontend
  maps module `code → slug/illustration/accent` in `src/config/modules.js` (the DB
  values are not depended upon, to keep routing/illustrations under frontend control).
- No `notifications` table — the topbar bell is a visual placeholder.
- No audit-log read surface was built into the UI beyond what RLS allows; the
  dashboard "activity feed" was intentionally omitted because `audit_logs` is not
  readable in anonymous mode (would always be empty/denied).

## Summary
No schema changes are required to run the frontend. The only blockers to full
functionality are **external services** (JWT issuer, solver, object storage) that are
explicitly outside the database's scope and outside this frontend task's scope.
