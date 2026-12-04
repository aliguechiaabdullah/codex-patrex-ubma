# Patrex (UBMA R13 Platform) — Room Allocation, Booking, Maintenance & Campus Property

Patrex is Université Badji Mokhtar–Annaba (UBMA)'s campus operations platform for managing room allocations, reservations, priority conflicts, live occupancy, fault maintenance workflows, campus property, and external timetable/event integrations (R2 / R6).

---

## Patrex Governance Policy vs. Original R13 Hackathon Rules

This implementation enforces the **UBMA Patrex Operations Policy**, which supersedes several broader assumptions from the original R13 hackathon specification:

1. **Room Allocation Separated from Room Booking**:
   - **Allocation** (*"Which department manages this room?"*): Every room belongs to a `Faculty` and is either unallocated (`responsibleUnitId = null`) or assigned to a single `DEPARTMENT` within that same faculty. Cross-faculty allocation is blocked. Unallocated rooms cannot be requested in the normal booking flow because no department head exists to review them. Reallocation/deallocation is auditable (`room_allocation_histories`) and blocked whenever pending requests or future confirmed bookings exist.
   - **Booking** (*"Who can use this room at this date and time?"*): Requests target an allocated room's time slot and are reviewed solely by that room's assigned department head.
2. **Faculty (`FACULTY` / N2) Is Strictly Allocation + Read-Only Faculty Oversight**:
   - *Original R13 hackathon*: Faculty acted as cross-department arbitrator and could create/confirm/refuse bookings.
   - *Current Patrex policy*: Faculty allocates/deallocates rooms within its own faculty and inspects rooms/bookings/statuses read-only within its own faculty. Faculty cannot create, confirm, refuse, cancel, or arbitrate bookings.
3. **Department Head (`DEPT_HEAD` / N1) Owns Assigned Room Decisions & Priority Conflict Review**:
   - *Original R13 hackathon*: Cross-department conflicts escalated to Faculty/Rectorate.
   - *Current Patrex policy*: Higher-priority conflicts on an allocated room are flagged directly for **that room's assigned department head** (never silently cancelling confirmed bookings and never escalating to Faculty or Rectorate). Department heads see and decide requests only for rooms assigned to their department.
4. **No Auto-Approval or API Bypass on Request Creation**:
   - *Original R13 hackathon*: Regular classes and API requests could auto-confirm immediately based on `SystemSettings.autoApproveUsageTypes`.
   - *Current Patrex policy*: Every booking request created via the UI, recurring series, or R2/R6 API starts strictly in `REQUESTED` status until approved by the assigned room's department head.
5. **Rectorate (`RECTORATE` / N3) Is Strictly Read-Only Aggregate Analytics**:
   - *Original R13 hackathon*: Rectorate had super-admin permissions including editing priority settings, approving bookings, and managing maintenance/property.
   - *Current Patrex policy*: Rectorate has a strictly read-only aggregate analytics dashboard (occupancy by faculty/building, usage trends, maintenance counts) with zero individual bookings, zero requester identities, zero create/update/delete permissions, and no access to priority settings or management pages.
6. **ATS (`ATS_STAFF`) Scoped to Maintenance Only**:
   - ATS handles maintenance tickets, preventive contracts, property condition/plans, and scheduling within its faculty scope. Maintenance windows flag affected reservations, while ATS cannot approve, refuse, or cancel bookings.

---

## Brand, Languages & Features

- **Official UBMA Brand**: Branded exclusively with the official Université Badji Mokhtar–Annaba (UBMA) emblem (`public/brand/ubma-logo.png`, documented from UBMA's official emblem on `univ-annaba.dz` / Wikimedia Commons UBMA coat of arms) and UBMA-derived red (`#B91C1C`) & emerald (`#047857`) institutional palette over high-contrast slate neutrals.
- **Trilingual RTL UI**: French (default), English, and full RTL Arabic (`FR / EN / AR`) with persistent language switching across all screens, tables, dialogs, and calendars.
- **Role-Tailored Workspaces**:
  - **Faculty (N2)**: Faculty Room Allocation & Read-Only Booking Overview.
  - **Department Head (N1)**: My Department's Rooms, Pending Requests & Flagged Conflicts.
  - **Teacher / Student**: Eligible Room Availability Search & My Requests.
  - **ATS Staff**: Scoped Maintenance Queue, R7 Quote Mock & Preventive Contracts.
  - **Rectorate (N3)**: Read-Only Aggregate University Analytics Dashboard.
- **Database Concurrency Protection**: Half-open `[start_time, end_time)` PostgreSQL `btree_gist` exclusion constraint (`reservations_no_overlap_confirmed`) + per-room transactional advisory locks.

---

## Quick Start (One-Command Local Dev)

Requires **Node.js 20+**. No external PostgreSQL or Docker installation is required for local dev (`scripts/start-local.mjs` starts embedded PostgreSQL 19 + local SMTP mail catcher on ports `1025`/`8025`, runs migrations, seeds if empty, and starts Next.js):

```bash
cp .env.example .env
npm install --legacy-peer-deps
npm run dev:local
```

- **App URL**: `http://localhost:3000`
- **Local Mail Catcher UI**: `http://localhost:8025`

---

## Demo Credentials (Development Only)

Password for all demo accounts: **`Patrex2026!`**

| Role | Email | Scope |
|---|---|---|
| Faculty A (N2) | `faculty@patrex.local` | Faculty of Engineering (`FAC-SI`) room allocations & read-only overview |
| Faculty B (N2) | `faculty.b@patrex.local` | Faculty of Sciences (`FAC-SCI`) room allocations & read-only overview |
| Dept. Head CS (N1) | `dept.info@patrex.local` | `DEPT-INFO` rooms & booking approvals/arbitration |
| Dept. Head Mech (N1) | `dept.meca@patrex.local` | `DEPT-MECA` rooms & booking approvals/arbitration |
| Dept. Head Math (N1) | `dept.math@patrex.local` | `DEPT-MATH` (`FAC-SCI`) rooms & booking approvals/arbitration |
| Teacher (CS) | `teacher@patrex.local` | Request eligible allocated rooms, fault reporting |
| Teacher (Math) | `teacher.math@patrex.local` | Request eligible allocated rooms (`FAC-SCI`), fault reporting |
| Student | `student@patrex.local` | Request free-use eligible allocated rooms, fault reporting |
| ATS Staff (Fac. SI) | `ats@patrex.local` | Maintenance, contracts & property (`FAC-SI`) |
| ATS Staff (Fac. Sci) | `ats.b@patrex.local` | Maintenance, contracts & property (`FAC-SCI`) |
| Rectorate (N3) | `rectorate@patrex.local` | Strictly read-only aggregate campus analytics |
| Lab Director | `lab.dir@patrex.local` | `LAB-IA` read/ops scope |

---

## Useful Commands

- `npm run db:reset` — Reset & re-seed the development database
- `npm test` — Run automated Vitest policy, allocation, RBAC & PostgreSQL concurrency tests
- `npm run lint && npm run typecheck && npm run build` — Lint, typecheck, and build verification
- `npm run client:r2r6` — Run the R2/R6 integration client against `/api/v1/*`
