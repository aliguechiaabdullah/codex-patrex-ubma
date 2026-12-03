# Patrex (R13) — R2/R6 External API Reference

- **OpenAPI 3.0.3 JSON**: `GET /api/v1/openapi.json`
- **Authentication**: `X-API-Key: <key>` (or `Authorization: Bearer <key>`)
- **Dev API Keys** (seeded for local development only):
  - **R2 (Timetable)**: `patrex-r2-timetable-dev-key-2026`
  - **R6 (Scientific Events)**: `patrex-r6-events-dev-key-2026`

## Endpoints

### 1. `GET /api/v1/rooms/availability`
Checks availability of one or more rooms over `[start, end)`.
- **Query Params**:
  - `roomCodes`: comma-separated codes (e.g. `AMPHI-A,C1-102`). Optional; omit for all rooms.
  - `start`: ISO-8601 datetime (`2026-12-04T10:00:00+01:00`)
  - `end`: ISO-8601 datetime (`2026-12-04T12:00:00+01:00`)
- **Response (`200`)**: Each room includes `status`: `"AVAILABLE" | "BOOKED" | "MAINTENANCE"` and details.

### 2. `POST /api/v1/reservations`
Creates a reservation using the exact same validation, conflict, maintenance, and priority/arbitration rules as the Patrex web UI.
- **Headers**:
  - `X-API-Key: <key>`
  - `Idempotency-Key: <unique-request-id>` (optional header or `idempotencyKey` JSON field; retrying returns `200` with `idempotentReplay: true` without creating a second booking)
- **Body**:
  ```json
  {
    "roomCode": "AMPHI-B",
    "startTime": "2026-12-04T16:00:00+01:00",
    "endTime": "2026-12-04T18:00:00+01:00",
    "purpose": "Colloque Scientifique IA (R6)",
    "usageType": "EVENT",
    "headcount": 100,
    "requiredEquipment": ["projector"]
  }
  ```

## Runnable CLI Test Client
```bash
npm run client:r2r6
```
