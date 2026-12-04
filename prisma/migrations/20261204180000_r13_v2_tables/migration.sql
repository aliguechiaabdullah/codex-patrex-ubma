-- Step 2 of R13 v2.0 migration: additive tables, nullable central owners,
-- building opening schedules (Sun-Thu 07:30-18:30, Fri/Sat closed), exam capacity,
-- furniture inventory, semester allocations, shared weekly slots, academic calendar,
-- usage tracking, SLA deadlines, escalations, and system rules.

-- 1. Institutional Ownership on Buildings & Rooms (RG-01, M1)
ALTER TABLE "buildings"
  ALTER COLUMN "faculty_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "owner_scope" "OwnerScope" NOT NULL DEFAULT 'FACULTY',
  ADD COLUMN IF NOT EXISTS "condition" "RoomCondition" DEFAULT 'GOOD';

ALTER TABLE "rooms"
  ALTER COLUMN "faculty_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "owner_scope" "OwnerScope" NOT NULL DEFAULT 'FACULTY',
  ADD COLUMN IF NOT EXISTS "exam_capacity" INTEGER NOT NULL DEFAULT 15;

UPDATE "rooms"
SET "exam_capacity" = GREATEST(1, FLOOR("normal_capacity" * 0.5)::INTEGER);

DROP INDEX IF EXISTS "rooms_faculty_id_idx";
CREATE INDEX IF NOT EXISTS "rooms_faculty_id_owner_scope_idx" ON "rooms"("faculty_id", "owner_scope");

-- 2. Building Opening Schedules (RG-05: Sun-Thu 07:30-18:30, Fri/Sat closed)
CREATE TABLE IF NOT EXISTS "building_opening_schedules" (
  "id" TEXT NOT NULL,
  "building_id" TEXT NOT NULL,
  "day_of_week" INTEGER NOT NULL,
  "open_time" TEXT NOT NULL,
  "close_time" TEXT NOT NULL,
  "is_closed" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "building_opening_schedules_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "building_opening_schedules_building_id_day_of_week_key"
  ON "building_opening_schedules"("building_id", "day_of_week");
ALTER TABLE "building_opening_schedules"
  ADD CONSTRAINT "building_opening_schedules_building_id_fkey"
  FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "building_opening_schedules" ("id", "building_id", "day_of_week", "open_time", "close_time", "is_closed")
SELECT
  'bs_' || b."id" || '_' || d.dow::text,
  b."id",
  d.dow,
  CASE WHEN d.dow IN (5, 6) THEN '00:00' ELSE '07:30' END,
  CASE WHEN d.dow IN (5, 6) THEN '00:00' ELSE '18:30' END,
  (d.dow IN (5, 6))
FROM "buildings" b
CROSS JOIN (VALUES (0), (1), (2), (3), (4), (5), (6)) AS d(dow)
ON CONFLICT ("building_id", "day_of_week") DO NOTHING;

-- 3. Furniture Inventory & Atomic Movements (M1, SA-03, RG-15)
CREATE TABLE IF NOT EXISTS "inventory_items" (
  "id" TEXT NOT NULL,
  "inventory_code" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'FURNITURE',
  "condition" "RoomCondition" NOT NULL DEFAULT 'GOOD',
  "entry_date" TIMESTAMP(3) NOT NULL,
  "current_room_id" TEXT NOT NULL,
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "inventory_items_inventory_code_key" ON "inventory_items"("inventory_code");
CREATE INDEX IF NOT EXISTS "inventory_items_current_room_id_idx" ON "inventory_items"("current_room_id");
ALTER TABLE "inventory_items"
  ADD CONSTRAINT "inventory_items_current_room_id_fkey"
  FOREIGN KEY ("current_room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "inventory_movements" (
  "id" TEXT NOT NULL,
  "item_id" TEXT NOT NULL,
  "from_room_id" TEXT,
  "to_room_id" TEXT NOT NULL,
  "actor_id" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "moved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "inventory_movements_item_id_moved_at_idx" ON "inventory_movements"("item_id", "moved_at");
ALTER TABLE "inventory_movements"
  ADD CONSTRAINT "inventory_movements_item_id_fkey"
  FOREIGN KEY ("item_id") REFERENCES "inventory_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_movements"
  ADD CONSTRAINT "inventory_movements_from_room_id_fkey"
  FOREIGN KEY ("from_room_id") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inventory_movements"
  ADD CONSTRAINT "inventory_movements_to_room_id_fkey"
  FOREIGN KEY ("to_room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements"
  ADD CONSTRAINT "inventory_movements_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 4. Semesters & Draft/Published Allocations + Shared Slots (M2, AT-01..04, RG-02)
CREATE TABLE IF NOT EXISTS "academic_semesters" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "name_en" TEXT NOT NULL,
  "name_ar" TEXT NOT NULL,
  "start_date" TIMESTAMP(3) NOT NULL,
  "end_date" TIMESTAMP(3) NOT NULL,
  "status" "SemesterStatus" NOT NULL DEFAULT 'DRAFT',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "academic_semesters_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "academic_semesters_code_key" ON "academic_semesters"("code");

CREATE TABLE IF NOT EXISTS "semester_room_allocations" (
  "id" TEXT NOT NULL,
  "semester_id" TEXT NOT NULL,
  "room_id" TEXT NOT NULL,
  "assigned_unit_id" TEXT,
  "is_shared" BOOLEAN NOT NULL DEFAULT false,
  "status" "AllocationStatus" NOT NULL DEFAULT 'DRAFT',
  "prepared_by_id" TEXT,
  "validated_by_id" TEXT,
  "published_at" TIMESTAMP(3),
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "semester_room_allocations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "semester_room_allocations_semester_id_room_id_key"
  ON "semester_room_allocations"("semester_id", "room_id");
CREATE INDEX IF NOT EXISTS "semester_room_allocations_semester_id_status_idx"
  ON "semester_room_allocations"("semester_id", "status");
ALTER TABLE "semester_room_allocations"
  ADD CONSTRAINT "semester_room_allocations_semester_id_fkey"
  FOREIGN KEY ("semester_id") REFERENCES "academic_semesters"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "semester_room_allocations"
  ADD CONSTRAINT "semester_room_allocations_room_id_fkey"
  FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "semester_room_allocations"
  ADD CONSTRAINT "semester_room_allocations_assigned_unit_id_fkey"
  FOREIGN KEY ("assigned_unit_id") REFERENCES "organizational_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "semester_room_allocations"
  ADD CONSTRAINT "semester_room_allocations_prepared_by_id_fkey"
  FOREIGN KEY ("prepared_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "semester_room_allocations"
  ADD CONSTRAINT "semester_room_allocations_validated_by_id_fkey"
  FOREIGN KEY ("validated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "shared_allocation_slots" (
  "id" TEXT NOT NULL,
  "allocation_id" TEXT NOT NULL,
  "semester_id" TEXT NOT NULL,
  "room_id" TEXT NOT NULL,
  "unit_id" TEXT NOT NULL,
  "day_of_week" INTEGER NOT NULL,
  "start_time" TEXT NOT NULL,
  "end_time" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shared_allocation_slots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "shared_allocation_slots_semester_id_room_id_day_of_week_idx"
  ON "shared_allocation_slots"("semester_id", "room_id", "day_of_week");
ALTER TABLE "shared_allocation_slots"
  ADD CONSTRAINT "shared_allocation_slots_allocation_id_fkey"
  FOREIGN KEY ("allocation_id") REFERENCES "semester_room_allocations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shared_allocation_slots"
  ADD CONSTRAINT "shared_allocation_slots_semester_id_fkey"
  FOREIGN KEY ("semester_id") REFERENCES "academic_semesters"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shared_allocation_slots"
  ADD CONSTRAINT "shared_allocation_slots_room_id_fkey"
  FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shared_allocation_slots"
  ADD CONSTRAINT "shared_allocation_slots_unit_id_fkey"
  FOREIGN KEY ("unit_id") REFERENCES "organizational_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 5. Academic Calendar, Ramadan Timetable & N2 Derogations (RG-04)
CREATE TABLE IF NOT EXISTS "academic_calendar_entries" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "title_en" TEXT NOT NULL,
  "title_ar" TEXT NOT NULL,
  "type" "AcademicCalendarType" NOT NULL,
  "start_date" TEXT NOT NULL,
  "end_date" TEXT NOT NULL,
  "faculty_id" TEXT,
  "source_system" TEXT NOT NULL DEFAULT 'R2',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "academic_calendar_entries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "academic_calendar_entries_code_key" ON "academic_calendar_entries"("code");
CREATE INDEX IF NOT EXISTS "academic_calendar_entries_start_date_end_date_type_idx"
  ON "academic_calendar_entries"("start_date", "end_date", "type");
ALTER TABLE "academic_calendar_entries"
  ADD CONSTRAINT "academic_calendar_entries_faculty_id_fkey"
  FOREIGN KEY ("faculty_id") REFERENCES "faculties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "ramadan_timetable_slots" (
  "id" TEXT NOT NULL,
  "unit_id" TEXT,
  "standard_start" TEXT NOT NULL,
  "standard_end" TEXT NOT NULL,
  "ramadan_start" TEXT NOT NULL,
  "ramadan_end" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ramadan_timetable_slots_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "ramadan_timetable_slots"
  ADD CONSTRAINT "ramadan_timetable_slots_unit_id_fkey"
  FOREIGN KEY ("unit_id") REFERENCES "organizational_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "calendar_derogations" (
  "id" TEXT NOT NULL,
  "calendar_entry_id" TEXT,
  "date" TEXT NOT NULL,
  "faculty_id" TEXT NOT NULL,
  "building_id" TEXT,
  "room_id" TEXT,
  "granted_by_id" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "calendar_derogations_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "calendar_derogations_date_faculty_id_idx"
  ON "calendar_derogations"("date", "faculty_id");
ALTER TABLE "calendar_derogations"
  ADD CONSTRAINT "calendar_derogations_calendar_entry_id_fkey"
  FOREIGN KEY ("calendar_entry_id") REFERENCES "academic_calendar_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "calendar_derogations"
  ADD CONSTRAINT "calendar_derogations_faculty_id_fkey"
  FOREIGN KEY ("faculty_id") REFERENCES "faculties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_derogations"
  ADD CONSTRAINT "calendar_derogations_building_id_fkey"
  FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_derogations"
  ADD CONSTRAINT "calendar_derogations_room_id_fkey"
  FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_derogations"
  ADD CONSTRAINT "calendar_derogations_granted_by_id_fkey"
  FOREIGN KEY ("granted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 6. Reservations & Maintenance Enhancements (RG-07..14)
ALTER TABLE "reservations"
  ADD COLUMN IF NOT EXISTS "is_emd" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "idempotency_response" JSONB,
  ADD COLUMN IF NOT EXISTS "usage_status" "UsageDeclarationStatus" NOT NULL DEFAULT 'UNKNOWN',
  ADD COLUMN IF NOT EXISTS "usage_source" "UsageDeclarationSource" NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "attendance_opened" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "usage_declared_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "usage_declared_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "reminder_48h_sent_at" TIMESTAMP(3);

ALTER TABLE "reservations"
  ADD CONSTRAINT "reservations_usage_declared_by_id_fkey"
  FOREIGN KEY ("usage_declared_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "maintenance_tickets"
  ADD COLUMN IF NOT EXISTS "inventory_item_id" TEXT,
  ADD COLUMN IF NOT EXISTS "assigned_agent_id" TEXT,
  ADD COLUMN IF NOT EXISTS "is_blocking" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "sla_hours" INTEGER NOT NULL DEFAULT 72,
  ADD COLUMN IF NOT EXISTS "due_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "escalation_level" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "escalated_1_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "escalated_2_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "is_recurrent_alert" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "maintenance_tickets_due_at_status_escalation_level_idx"
  ON "maintenance_tickets"("due_at", "status", "escalation_level");

ALTER TABLE "maintenance_tickets"
  ADD CONSTRAINT "maintenance_tickets_inventory_item_id_fkey"
  FOREIGN KEY ("inventory_item_id") REFERENCES "inventory_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "maintenance_tickets"
  ADD CONSTRAINT "maintenance_tickets_assigned_agent_id_fkey"
  FOREIGN KEY ("assigned_agent_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill SLA hours and due dates safely for existing tickets without overwriting custom due_at
UPDATE "maintenance_tickets"
SET
  "sla_hours" = CASE
    WHEN "urgency" = 'CRITICAL' THEN 24
    WHEN "urgency" = 'HIGH' THEN 72
    ELSE 168
  END,
  "due_at" = COALESCE("due_at", "created_at" + (
    CASE
      WHEN "urgency" = 'CRITICAL' THEN INTERVAL '24 hours'
      WHEN "urgency" = 'HIGH' THEN INTERVAL '72 hours'
      ELSE INTERVAL '168 hours'
    END
  ));

-- 7. System Settings & Webhook Delivery Log (RG-05, RG-08, RG-10, RG-12, AP-04)
ALTER TABLE "system_settings"
  ALTER COLUMN "closing_hour" SET DEFAULT '18:30',
  ADD COLUMN IF NOT EXISTS "exam_priority_order" TEXT[] NOT NULL DEFAULT ARRAY['EXAM', 'REGULAR_CLASS', 'EVENT', 'DEFENSE', 'MEETING', 'EXTERNAL_RENTAL']::TEXT[],
  ADD COLUMN IF NOT EXISTS "closed_days" INTEGER[] NOT NULL DEFAULT ARRAY[5, 6]::INTEGER[],
  ADD COLUMN IF NOT EXISTS "min_lead_hours" INTEGER NOT NULL DEFAULT 24,
  ADD COLUMN IF NOT EXISTS "max_lead_days" INTEGER NOT NULL DEFAULT 90,
  ADD COLUMN IF NOT EXISTS "reminder_hours" INTEGER NOT NULL DEFAULT 48,
  ADD COLUMN IF NOT EXISTS "sla_urgent_hours" INTEGER NOT NULL DEFAULT 24,
  ADD COLUMN IF NOT EXISTS "sla_important_hours" INTEGER NOT NULL DEFAULT 72,
  ADD COLUMN IF NOT EXISTS "sla_normal_hours" INTEGER NOT NULL DEFAULT 168,
  ADD COLUMN IF NOT EXISTS "demo_clock_offset_hours" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "webhook_url" TEXT;

CREATE TABLE IF NOT EXISTS "webhook_delivery_logs" (
  "id" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "target_url" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status_code" INTEGER,
  "delivered" BOOLEAN NOT NULL DEFAULT false,
  "error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "webhook_delivery_logs_pkey" PRIMARY KEY ("id")
);

-- 8. Additive preservation of legacy ATS_STAFF demo accounts (non-destructive mapping; unknown rows stay ATS_STAFF and are reported)
UPDATE "users" SET "role" = 'MAINTENANCE_MANAGER' WHERE "email" = 'ats@patrex.local' AND "role" = 'ATS_STAFF';
UPDATE "users" SET "role" = 'MAINTENANCE_AGENT' WHERE "email" = 'ats.meca@patrex.local' AND "role" = 'ATS_STAFF';
UPDATE "users" SET "role" = 'FACULTY_ROOM_MANAGER' WHERE "email" = 'ats.b@patrex.local' AND "role" = 'ATS_STAFF';
