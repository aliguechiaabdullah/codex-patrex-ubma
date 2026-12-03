-- Patrex PostgreSQL Constraints: Half-open [start_time, end_time) overlap prevention
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "reservations"
  ADD CONSTRAINT "reservations_valid_time_range"
  CHECK ("end_time" > "start_time");

ALTER TABLE "reservations"
  ADD CONSTRAINT "reservations_no_overlap_confirmed"
  EXCLUDE USING gist (
    "room_id" WITH =,
    tstzrange("start_time", "end_time", '[)') WITH &&
  )
  WHERE ("status" = 'CONFIRMED');

ALTER TABLE "maintenance_tickets"
  ADD CONSTRAINT "maintenance_valid_schedule_range"
  CHECK ("scheduled_start" IS NULL OR "scheduled_end" IS NULL OR "scheduled_end" > "scheduled_start");
