# Modèle de Données — Patrex R13 v2.0

Architecture PostgreSQL / Prisma (`prisma/schema.prisma`) couvrant les entités M1–M9 :

```mermaid
erDiagram
  University ||--o{ Faculty : owns
  Faculty ||--o{ OrganizationalUnit : has
  Faculty ||--o{ Building : optional_owner
  Building ||--o{ BuildingOpeningSchedule : opens
  Building ||--o{ Block : contains
  Block ||--o{ Floor : contains
  Floor ||--o{ Room : contains
  Room ||--o{ InventoryItem : holds
  InventoryItem ||--o{ InventoryMovement : tracked_by
  AcademicSemester ||--o{ SemesterRoomAllocation : governs
  Room ||--o{ SemesterRoomAllocation : allocated_in
  SemesterRoomAllocation ||--o{ SharedAllocationSlot : splits
  OrganizationalUnit ||--o{ SharedAllocationSlot : assigned_slot
  Faculty ||--o{ AcademicCalendarEntry : scoped_calendar
  AcademicCalendarEntry ||--o{ CalendarDerogation : overridden_by
  Room ||--o{ Reservation : booked_in
  Room ||--o{ MaintenanceTicket : maintained_for
  InventoryItem ||--o{ MaintenanceTicket : faulty_asset
  SystemSettings ||--o{ WebhookDeliveryLog : logs_webhooks
```

## Contraintes & Règles Structurantes

- **`rooms.owner_scope` + nullable `faculty_id`** : Sépare les locaux appartenant aux facultés (`FACULTY`) des salles centrales gérées par le Rectorat (`RECTORATE`, `faculty_id IS NULL`).
- **`reservations_no_overlap_confirmed` (`EXCLUDE USING gist`)** + `pg_advisory_xact_lock(hashtext(roomId))` : Garantit l'absence de double réservation confirmée au niveau SGBD même en forte concurrence.
- **`semester_room_allocations` (`DRAFT` / `PUBLISHED`) & `shared_allocation_slots`** : Représente l'affectation semestrielle réversible et le partage hebdomadaire d'amphithéâtres entre départements.
- **Traçabilité `RG-16`** : Chaque changement d'affectation, transfert d'inventaire, dérogation N2, modification de règles N3 ou décision de réservation/maintenance écrit dans `audit_logs` + tables historiques dédiées.
