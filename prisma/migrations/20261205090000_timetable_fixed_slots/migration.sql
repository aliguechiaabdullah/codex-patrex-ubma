-- Additive migration: Fixed UBMA Timetable Grid & Reversible Legacy Slot Migration Review

CREATE TABLE IF NOT EXISTS "timetable_slots" (
  "id" TEXT NOT NULL,
  "slot_order" INTEGER NOT NULL,
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "start_time" TEXT NOT NULL,
  "end_time" TEXT NOT NULL,
  "is_break" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "timetable_slots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "timetable_slots_slot_order_key" ON "timetable_slots"("slot_order");
CREATE UNIQUE INDEX IF NOT EXISTS "timetable_slots_code_key" ON "timetable_slots"("code");

INSERT INTO "timetable_slots" ("id", "slot_order", "code", "label", "start_time", "end_time", "is_break", "is_active")
VALUES
  ('tt-slot-1', 1, 'S1', 'Créneau 1 (08:00-09:30)', '08:00', '09:30', false, true),
  ('tt-slot-2', 2, 'S2', 'Créneau 2 (09:30-11:00)', '09:30', '11:00', false, true),
  ('tt-slot-3', 3, 'S3', 'Créneau 3 (11:00-12:30)', '11:00', '12:30', false, true),
  ('tt-break-1', 4, 'BREAK', 'Pause (12:30-13:00)', '12:30', '13:00', true, true),
  ('tt-slot-4', 5, 'S4', 'Créneau 4 (13:00-14:30)', '13:00', '14:30', false, true),
  ('tt-slot-5', 6, 'S5', 'Créneau 5 (14:30-16:00)', '14:30', '16:00', false, true),
  ('tt-slot-6', 7, 'S6', 'Créneau 6 (16:00-17:30)', '16:00', '17:30', false, true)
ON CONFLICT ("code") DO NOTHING;

CREATE TABLE IF NOT EXISTS "timetable_slot_migration_items" (
  "id" TEXT NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" TEXT NOT NULL,
  "room_code" TEXT NOT NULL,
  "faculty_id" TEXT,
  "unit_id" TEXT,
  "original_date" TEXT,
  "original_day_of_week" INTEGER NOT NULL,
  "original_start_time" TEXT NOT NULL,
  "original_end_time" TEXT NOT NULL,
  "mismatch_reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
  "proposed_start_time" TEXT,
  "proposed_end_time" TEXT,
  "reviewed_by_id" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "review_notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "timetable_slot_migration_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "timetable_slot_migration_items_entity_type_entity_id_key"
  ON "timetable_slot_migration_items"("entity_type", "entity_id");
CREATE INDEX IF NOT EXISTS "timetable_slot_migration_items_status_faculty_id_idx"
  ON "timetable_slot_migration_items"("status", "faculty_id");
