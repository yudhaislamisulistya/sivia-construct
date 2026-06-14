# Sivia Construct — Frontend

**Integrated BIM and Engineering Platform** — a React + Vite single-page application
for structural analysis, bridge design, concrete & steel component design, and 3D
steel-building modelling. It talks **directly to PostgREST** (no custom backend).

> Engineering results shown in this app must be verified by a qualified engineer
> before use in design, fabrication, or construction.

---

## 1. Features

- **Dashboard** — projects, analyses, and design-check health at a glance.
- **Projects** — list (grid/table), 5-step create wizard, tabbed detail
  (overview, modules, models, analysis, design checks, reports, files, members).
- **10 engineering modules** — Frame 2D (matrix method), Truss 2D / Truss 3D (FEM),
  Flexibility Method, Steel Box Bridge, SCBD, PCU Bridge, Biaxial Column,
  Steel Compression Member, Warehouse 3D.
- **Engineering workspace** — BIM-style layout (tree · canvas · inspector · results):
  interactive 2D SVG canvas and a 3D viewer (React Three Fiber), MatrixViewer
  (sticky headers, scientific notation, CSV export), internal-force diagrams,
  step-by-step calculation steps with **LaTeX (KaTeX)**, member forces, reactions,
  and messages.
- **Analysis runs, design checks, reports, files, exports** — DB-wired list/detail.
- **Design system** — hand-crafted CSS design tokens, light / dark / system themes,
  tabular numerics, blueprint motifs, accessible primitives (Radix), toasts (Sonner),
  command palette (⌘K).
- **3 auth modes** — `anonymous`, `jwt`, `demo` (see §10).

## 2. Tech stack

React 19 · Vite · React Router 7 · TanStack Query 5 · TanStack Table 8 ·
React Hook Form + Zod 4 · Zustand 5 · Radix UI · Lucide · Recharts 3 ·
Three.js + React Three Fiber 9 + Drei · KaTeX · date-fns · clsx.
**Language:** JavaScript (JSX). **Styling:** hand-authored CSS + design tokens.

## 3. Requirements

- Node.js 20+ and npm.
- A running **PostgREST** instance backed by the Sivia Construct PostgreSQL schema
  (`../database/init.sql`).

## 4. Installation

```bash
cd frontend
npm install --legacy-peer-deps
cp .env.example .env   # then edit .env
```

## 5. Environment variables

All API access goes through `VITE_POSTGREST_URL` (never hard-coded). On startup the
app validates the environment and shows a configuration page if it is missing/invalid.

| Variable | Description | Default |
|---|---|---|
| `VITE_POSTGREST_URL` | Base URL of the PostgREST API (no trailing slash) — **required** | `http://202.141.15.3:8103` |
| `VITE_APP_NAME` | Display name | `Sivia Construct` |
| `VITE_APP_TAGLINE` | Tagline | `Integrated BIM and Engineering Platform` |
| `VITE_AUTH_MODE` | `anonymous` \| `jwt` \| `demo` | `anonymous` |
| `VITE_ENABLE_DEMO_SOLVER` | Enable local DEMO solver (never in prod) | `false` |
| `VITE_ENABLE_DEVTOOLS` | Show devtools | `false` |

## 6. Development

```bash
npm run dev       # start Vite dev server
npm run build     # production build → dist/
npm run preview   # serve the production build
npm run lint      # ESLint
```

## 7. PostgREST configuration

The app expects the `docker-compose.yml` stack at the repo root:
`postgres:15-alpine` + `postgrest/postgrest`. PostgREST must expose schema `public`
with anon role `web_anon` (see root `.env`). The DB schema is mounted from
`./database/init.sql`.

## 8. Project structure

```
src/
  app/            App, router, providers, queryClient, environment, ErrorBoundary
  components/
    ui/           design-system primitives (Button, Badge, DataTable, Dialog, …)
    construct/    domain shell (AppShell, Sidebar, Topbar, MatrixViewer,
                  StructuralCanvas2D, EngineeringChart, EquationBlock, …)
  config/         routes, modules, navigation, statuses, permissions
  features/<x>/   api (repository + query hooks) · components · pages · schemas
                  auth · dashboard · projects · organizations · modules ·
                  structural-model · analysis · design-checks · reports · files ·
                  reference · settings · workspace
  lib/            postgrest (client + helpers + error) · repository factory ·
                  formatting · engineering (units, solver, designChecks) · validation
  stores/         Zustand: theme, ui, workspace
  styles/         tokens.css, base, utilities, components, overlays, layout
  pages/          system pages (NotFound, AuthRequired, EnvironmentError)
```

Data access pattern: **components → query hooks → repository → PostgREST client**.
Components never call `fetch`. Query keys come from `makeKeys(scope)` factories.

## 9. Authentication limitations

The infrastructure currently exposes only the anonymous role; there is **no JWT
issuer** yet. Therefore:

- **anonymous** (default): reads public catalog only; tenant data returns 401/403 and
  the UI shows *"Modul ini membutuhkan autentikasi JWT dan hak akses organisasi."*
- **jwt**: ready for a future provider — supply a token via `setSession(token)`; the
  client sends `Authorization: Bearer`. No fake tokens are ever sent.
- **demo**: UI-only fixtures, clearly labelled, never written to the database.

RLS in PostgreSQL is the authoritative security gate; UI permission checks only hide
affordances.

### Demo account (real login + seeded data)

A loginable demo account with coherent dummy data is provided by the migrations:

| | |
|---|---|
| Email | `demo@sivia.construct` |
| Password | `demo12345` |

It owns an organization and a full sample flow: 3 projects, a Frame 2D portal-frame
model (6 nodes / 5 elements + supports + loads), a completed analysis run with
matrices, calculation steps and results, a design-check set (pass / warning / fail),
a report and files.

To use it against your database:

```bash
# 1) apply the migrations (order matters), e.g. with the values from the root .env
psql "postgresql://root:<password>@202.141.15.3:5445/sivia_construct" -f database/migrations/001_auth.sql
psql "postgresql://root:<password>@202.141.15.3:5445/sivia_construct" -f database/migrations/002_rls_fixes.sql
psql "postgresql://root:<password>@202.141.15.3:5445/sivia_construct" -f database/migrations/003_demo_seed.sql

# 2) make PostgREST validate the tokens (PGRST_JWT_SECRET is in the root .env), then restart it
docker compose up -d sivia_construct_api
```

Then open `/login` and sign in with the credentials above. Thanks to the token-first
auth provider, a real login works **even while `VITE_AUTH_MODE=demo`** — signing in
replaces the local fixtures with your real, RLS-scoped database data.

> The seed uses a known password — apply it to demo/dev databases only, not production.

## 10. Solver limitations

There is no backend solver. Model input is saved, but numerical analysis requires an
external calculation service. The app uses `UnavailableSolverAdapter` by default and
**never fabricates engineering results**. A deterministic, watermarked `DemoSolver`
exists only when `VITE_ENABLE_DEMO_SOLVER=true`. See `DATABASE_GAPS.md`.

## 11. Troubleshooting

**PostgREST not reachable** — check the container is up, the host port, that
`VITE_POSTGREST_URL` matches, and network/firewall. The topbar shows a live
connection status; `/settings/connection` has a Test Connection + schema probe.

**Project data returns 401 / 403** — expected in anonymous mode. A JWT session with
organization access is required; RLS enforces tenant isolation.

**Table not found / empty** — verify `PGRST_DB_SCHEMA=public`, that `init.sql` ran,
and reload the PostgREST schema cache (`NOTIFY pgrst, 'reload schema'` or restart).

**Login/register: "Could not find the function public.login(...) in the schema cache"**
(PostgREST PGRST202) — the auth RPCs aren't on the server. Apply `001_auth.sql`
(it ends with `NOTIFY pgrst, 'reload schema'` to refresh the cache automatically),
ensure `PGRST_JWT_SECRET` is set, and restart PostgREST if needed. Meanwhile, the
demo account (`demo@sivia.construct` / `demo12345`) logs in locally in demo mode with
no backend required.

---

Built as the frontend for the Sivia Construct schema in `../database/init.sql`.
