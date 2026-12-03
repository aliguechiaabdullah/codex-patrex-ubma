# Patrex (Module R13) — University Room, Reservation, Maintenance & Property Platform

Patrex is a complete, multi-role university operations platform for managing room availability, reservations, priority arbitration, live occupancy, maintenance workflows, campus property, and external timetable/event integrations (R2 / R6).

## Key Features

- **Brand & Trilingual RTL UI**: Custom geometric floor-plan **Patrex** SVG lockup & icon (`#0F172A` / `#2563EB`), French (default), English, and full RTL Arabic (`FR / EN / AR`) with persistent language switching.
- **Role & Scope Security**: Server- and API-enforced RBAC across 7 university roles (`STUDENT`, `TEACHER`, `ATS_STAFF`, `DEPT_HEAD`, `FACULTY`, `RECTORATE`, `LAB_DIRECTOR`) with audit logging.
- **M1 — Room Directory & Search**: 40 campus rooms across 6 types, multi-criteria filtering (capacity, equipment, wheelchair access, building, and time-slot availability).
- **M2 — Reservations, Approvals & Conflicts**: Half-open `[start, end)` PostgreSQL `btree_gist` exclusion constraint + per-room advisory locks, configurable auto-approval, 3+ compatible alternatives on conflict, priority-based arbitration (`REGULAR_CLASS > EXAM > EVENT > MEETING > FREE_USE`), and atomic displacement.
- **M3 — Live Occupancy Calendar**: Day / Week / Month views with combined filters, distinct maintenance blocks, and real-time Server-Sent Events (`/api/events`) updates across sessions.
- **M4 — Fault Reporting & Maintenance**: 360px mobile-friendly fault reporting with persistent photo uploads, ATS scheduling, affected-booking flagging + alternatives, acceptance-before-closure enforcement, and local dev mail catcher notifications.
- **M5 — Documented R2/R6 REST API**: Versioned `/api/v1/rooms/availability` & idempotent `POST /api/v1/reservations`, OpenAPI 3.0.3 (`/api/v1/openapi.json`), and runnable CLI client (`npm run client:r2r6`).
- **Bonus Modules (M6–M9)**:
  - **M6**: Weekly semester recurrence with partial-success booking + QR pass generation & live slot verification (`/verify/[token]`).
  - **M7**: Real DB monthly occupancy reports, peak hours, underused rooms, CSV & localized PDF exports (including reshaped RTL Arabic PDF).
  - **M8**: Campus property hierarchy (`University → Faculty → Building → Block → Floor → Room`), PDF/DWG plan attachments, and annual condition report.
  - **M9**: Preventive maintenance contracts, due inspection reminders, cumulative room costs, and local **R7** budget quote approval mock.

---

## Quick Start (One-Command Local Dev)

Requires **Node.js 20+**. No external PostgreSQL or Docker installation is required for local dev (`scripts/start-local.mjs` automatically initializes embedded PostgreSQL 19 + local SMTP mail catcher on ports `1025`/`8025`, runs migrations, seeds if empty, and starts Next.js):

```bash
cp .env.example .env
npm install --legacy-peer-deps
npm run dev:local
```

- **App URL**: `http://localhost:3000`
- **Local Mail Catcher UI**: `http://localhost:8025`

### Docker Compose Startup

```bash
docker compose up --build
```

---

## Demo Credentials (Development Only)

Password for all demo accounts: **`Patrex2026!`**

| Role | Email | Scope |
|---|---|---|
| Student | `student@patrex.local` | Eligible free-use rooms, fault reporting |
| Teacher | `teacher@patrex.local` | Classes, exams, events, meetings (Dept. Info) |
| ATS Staff | `ats@patrex.local` | Campus rooms, maintenance, quotes & property |
| Dept. Head | `dept.info@patrex.local` | Dept. Info room approvals & dept arbitration |
| Faculty | `faculty@patrex.local` | Cross-department arbitration & faculty oversight |
| Rectorate | `rectorate@patrex.local` | Priority ordering, auto-approval & global oversight |
| Lab Director | `lab.dir@patrex.local` | AI Lab (`LAB-IA`) rooms, bookings & lab costs |

---

## Useful Commands & Docs

- `npm run db:reset` — Reset & re-seed the development database
- `npm test` — Run automated integration & concurrency test suite (Vitest against PostgreSQL)
- `npm run lint && npm run typecheck && npm run build` — Lint, typecheck, and production build
- `npm run client:r2r6` — Run the R2/R6 integration test client
- [Database Diagram & Constraints](docs/DATABASE_DIAGRAM.md)
- [R2/R6 API Reference](docs/API_REFERENCE.md)
- [7-Minute Jury Demo Script](docs/DEMO_SCRIPT.md)
