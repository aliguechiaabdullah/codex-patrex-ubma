# Référence API — UBMA · Patrex (R13 v2.0)

> [!IMPORTANT]
> **Statut du Contrat Externe M6 (`/api/v1/*`) — PROVISOIRE**
> Le fichier OpenAPI partagé officiel des organisateurs (R2 / R6 / R13) est absent du dépôt et des répertoires locaux à la date d'audit (`2026-12-04`). Tous les endpoints `/api/v1/*` ci-dessous et `/api/v1/openapi.json` sont donc documentés comme **provisoires**.

---

## 1. API Externe R2 / R6 (`X-API-Key`, Provisoire)

- `GET /api/v1/openapi.json` — Spécification OpenAPI 3.0.3 marquée `x-provisional: true`.
- `GET /api/v1/rooms` (`AP-01`) — Recherche du catalogue des salles (`facultyCode`, `ownerScope`, `type`, `minCapacity`, `minExamCapacity`, `wheelchairAccess`).
- `GET /api/v1/rooms/availability` (`AP-02`) — Disponibilité sur `[start, end)` évaluant `RG-02`..`RG-07` (`AVAILABLE | BOOKED | MAINTENANCE | CLOSED | UNASSIGNED` + `ruleId`).
- `POST /api/v1/reservations` (`AP-03`) — Création idempotente (`Idempotency-Key`, `isEmd`, exemption délai 24h `RG-10` pour clients vérifiés R2/R6, auto-confirmation R2 uniquement sur salle/créneau publié).
- `POST /api/v1/reservations/series` (`W4 / AP-03`) — Série hebdomadaire R2 : confirme les occurrences libres, saute les jours fériés (`RG-04`) sans rollback, retourne les conflits par occurrence et supporte la relecture idempotente.
- `DELETE /api/v1/reservations/[id]` (`AP-03`) — Annulation par ID ou `referenceCode` libérant immédiatement le créneau.
- `POST /api/v1/attendance/import` (`RG-11`) — Import des preuves de présence R2 (`attendanceOpened: true/false`).
- `GET / POST /api/v1/webhooks` (`AP-04`) — Consultation des journaux `WebhookDeliveryLog` et test de notification d'indisponibilité.

---

## 2. API Applicatives Principales R13 v2.0

- **Salles & Registre (M1)** : `GET / POST /api/rooms`, `GET / PATCH /api/rooms/[id]`, `POST /api/rooms/[id]/allocation`.
- **Inventaire R7 (M1 / SA-02)** : `GET / POST /api/inventory`, `POST /api/inventory/[id]/move` (transfert atomique avec `InventoryMovement` + `AuditLog`).
- **Affectations Semestrielles (M2 / W1)** : `GET / POST /api/allocations`, `POST /api/allocations/copy`, `GET /api/allocations/preview-conflicts`, `POST /api/allocations/publish`.
- **Réservations & Usage Réel (M3 / M4)** : `GET / POST /api/reservations`, `POST /api/reservations/[id]/decision`, `POST /api/reservations/[id]/arbitration`, `POST /api/reservations/[id]/usage` (`USED | NOT_USED`).
- **Calendrier & Dérogations (M3 / M4)** : `GET /api/calendar/public` (anonyme sans PII), `GET /api/calendar`, `GET / POST /api/calendar/academic` (jours fériés, examens, Ramadan, dérogations N2).
- **Maintenance & Horloge Démo (M5)** : `GET / POST /api/maintenance`, `GET /api/maintenance/[id]`, `POST /api/maintenance/[id]/schedule`, `POST /api/maintenance/[id]/transition`, `POST /api/admin/jobs/run`, `POST /api/admin/clock/advance`.
- **Analytique, Tableaux de Bord & Exports (`D-01..D-05`, `TB-01..TB-04`)** : `GET /api/dashboard`, `GET /api/reports/occupancy`, `GET /api/reports/export?doc=D-01|D-02|D-03|D-04|D-05&format=pdf|csv`, `GET / PATCH /api/settings`.
