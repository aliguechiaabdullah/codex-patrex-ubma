-- Add EXTERNAL_RENTAL below FREE_USE in priorityOrder, room opening schedules,
-- schedule exceptions, maintenance interventionType/category, finding category/isMajor,
-- room external rent eligibility & nullable condition fields, and valorization tariffs/windows.

ALTER TYPE "UsageType" ADD VALUE IF NOT EXISTS 'EXTERNAL_RENTAL';

CREATE TYPE "MaintenanceInterventionType" AS ENUM ('CORRECTIVE', 'PREVENTIVE');

CREATE TYPE "TicketCategory" AS ENUM (
  'SAFETY',
  'ACCESSIBILITY',
  'IT_NETWORK',
  'ELECTRICAL',
  'HVAC',
  'PLUMBING',
  'STRUCTURAL',
  'EQUIPMENT',
  'OTHER'
);

CREATE TYPE "FindingCategory" AS ENUM (
  'SAFETY',
  'ACCESSIBILITY',
  'STRUCTURAL',
  'MEP',
  'ENERGY',
  'OTHER'
);

ALTER TABLE "rooms"
  ALTER COLUMN "construction_year" DROP NOT NULL,
  ALTER COLUMN "condition" DROP NOT NULL,
  ALTER COLUMN "estimated_value" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "external_rent_eligible" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "hourly_rate_dzd" DOUBLE PRECISION;

ALTER TABLE "maintenance_tickets"
  ADD COLUMN IF NOT EXISTS "intervention_type" "MaintenanceInterventionType" NOT NULL DEFAULT 'CORRECTIVE',
  ADD COLUMN IF NOT EXISTS "category" "TicketCategory" NOT NULL DEFAULT 'OTHER';

ALTER TABLE "condition_findings"
  ADD COLUMN IF NOT EXISTS "category" "FindingCategory" NOT NULL DEFAULT 'OTHER',
  ADD COLUMN IF NOT EXISTS "is_major" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "system_settings"
  ADD COLUMN IF NOT EXISTS "underused_threshold_percent" DOUBLE PRECISION NOT NULL DEFAULT 30;

CREATE TABLE IF NOT EXISTS "room_opening_schedules" (
  "id" TEXT NOT NULL,
  "room_id" TEXT NOT NULL,
  "day_of_week" INTEGER NOT NULL,
  "open_time" TEXT NOT NULL,
  "close_time" TEXT NOT NULL,
  "is_closed" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "room_opening_schedules_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "room_opening_schedules_room_id_day_of_week_key"
  ON "room_opening_schedules"("room_id", "day_of_week");

ALTER TABLE "room_opening_schedules"
  ADD CONSTRAINT "room_opening_schedules_room_id_fkey"
  FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "room_schedule_exceptions" (
  "id" TEXT NOT NULL,
  "room_id" TEXT,
  "building_id" TEXT,
  "faculty_id" TEXT,
  "date" TEXT NOT NULL,
  "is_closed" BOOLEAN NOT NULL DEFAULT true,
  "open_time" TEXT,
  "close_time" TEXT,
  "reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "room_schedule_exceptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "room_schedule_exceptions_date_room_id_building_id_faculty_id_idx"
  ON "room_schedule_exceptions"("date", "room_id", "building_id", "faculty_id");

ALTER TABLE "room_schedule_exceptions"
  ADD CONSTRAINT "room_schedule_exceptions_room_id_fkey"
  FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "room_schedule_exceptions"
  ADD CONSTRAINT "room_schedule_exceptions_building_id_fkey"
  FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "room_schedule_exceptions"
  ADD CONSTRAINT "room_schedule_exceptions_faculty_id_fkey"
  FOREIGN KEY ("faculty_id") REFERENCES "faculties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "external_rental_windows" (
  "id" TEXT NOT NULL,
  "room_id" TEXT NOT NULL,
  "day_of_week" INTEGER NOT NULL,
  "start_time" TEXT NOT NULL,
  "end_time" TEXT NOT NULL,
  "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "external_rental_windows_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "external_rental_windows_room_id_day_of_week_start_time_end_time_key"
  ON "external_rental_windows"("room_id", "day_of_week", "start_time", "end_time");

ALTER TABLE "external_rental_windows"
  ADD CONSTRAINT "external_rental_windows_room_id_fkey"
  FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "room_type_tariffs" (
  "room_type" "RoomType" NOT NULL,
  "hourly_rate_dzd" DOUBLE PRECISION,
  "currency" TEXT NOT NULL DEFAULT 'DZD',
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "room_type_tariffs_pkey" PRIMARY KEY ("room_type")
);

-- Default weekday schedules (Sun-Thu 08:00-16:00) for existing rooms if none exist yet
INSERT INTO "room_opening_schedules" ("id", "room_id", "day_of_week", "open_time", "close_time", "is_closed")
SELECT
  'sched_' || r."id" || '_' || d.dow::text,
  r."id",
  d.dow,
  '08:00',
  '16:00',
  false
FROM "rooms" r
CROSS JOIN (VALUES (0), (1), (2), (3), (4)) AS d(dow)
ON CONFLICT ("room_id", "day_of_week") DO NOTHING;
