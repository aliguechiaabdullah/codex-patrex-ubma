# Patrex (R13) — Database Schema & Constraints

```mermaid
erDiagram
  University ||--o{ Faculty : contains
  Faculty ||--o{ OrganizationalUnit : has
  Faculty ||--o{ Building : owns
  Faculty ||--o{ ConditionReport : tracks
  Building ||--o{ Block : contains
  Block ||--o{ Floor : contains
  Floor ||--o{ Room : contains
  OrganizationalUnit ||--o{ User : assigns
  OrganizationalUnit ||--o{ Room : manages
  User ||--o{ Reservation : requests
  Room ||--o{ Reservation : hosts
  Reservation ||--o{ ReservationHistory : logs
  RecurrenceSeries ||--o{ Reservation : generates
  Room ||--o{ MaintenanceTicket : has
  User ||--o{ MaintenanceTicket : reports
  MaintenanceTicket ||--o{ MaintenanceTimeline : tracks
  MaintenanceTicket ||--o{ Reservation : flags_affected
  MaintenanceContract ||--o{ ContractRoom : covers
  Room ||--o{ ContractRoom : covered_by
  MaintenanceContract ||--o{ ContractInspection : logs
  Building ||--o{ PropertyPlan : attaches
  ConditionReport ||--o{ ConditionFinding : contains
  User ||--o{ Notification : receives
  User ||--o{ AuditLog : performs
  User ||--o{ ApiClient : acts_as
```

## PostgreSQL Concurrency & Overlap Constraints (`prisma/migrations/20261203180500_pg_constraints/migration.sql`)

1. **`btree_gist` Exclusion Constraint** on `reservations`:
   ```sql
   EXCLUDE USING gist (
     "room_id" WITH =,
     tstzrange("start_time", "end_time", '[)') WITH &&
   ) WHERE ("status" = 'CONFIRMED')
   ```
   - Guarantees at the PostgreSQL engine level that no two `CONFIRMED` reservations can ever overlap for the same room.
   - Uses half-open intervals `[start_time, end_time)`, so a booking ending at `11:00` never conflicts with one starting at `11:00`.

2. **Per-Room Advisory Lock Serialization**:
   - Both `createReservation`, `decideReservation`, `resolveArbitration`, and `scheduleMaintenanceTicket` acquire `SELECT pg_advisory_xact_lock(hashtext(room_id))` inside `prisma.$transaction`, serializing concurrent confirmation and maintenance scheduling requests for the same room.

3. **Check Constraints**:
   - `end_time > start_time` on `reservations`.
   - `scheduled_end > scheduled_start` on `maintenance_tickets`.
