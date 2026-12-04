-- Separate room ownership (faculty_id) from department allocation (nullable responsible_unit_id)
-- and add auditable room_allocation_histories table.

ALTER TABLE "rooms" ADD COLUMN "faculty_id" TEXT;

UPDATE "rooms" AS r
SET "faculty_id" = b."faculty_id"
FROM "buildings" AS b
WHERE r."building_id" = b."id";

ALTER TABLE "rooms" ALTER COLUMN "faculty_id" SET NOT NULL;
ALTER TABLE "rooms" ALTER COLUMN "responsible_unit_id" DROP NOT NULL;

ALTER TABLE "rooms"
  ADD CONSTRAINT "rooms_faculty_id_fkey"
  FOREIGN KEY ("faculty_id") REFERENCES "faculties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "rooms_faculty_id_idx" ON "rooms"("faculty_id");

CREATE TABLE "room_allocation_histories" (
  "id" TEXT NOT NULL,
  "room_id" TEXT NOT NULL,
  "from_unit_id" TEXT,
  "to_unit_id" TEXT,
  "actor_id" TEXT NOT NULL,
  "reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "room_allocation_histories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "room_allocation_histories_room_id_created_at_idx" ON "room_allocation_histories"("room_id", "created_at");

ALTER TABLE "room_allocation_histories"
  ADD CONSTRAINT "room_allocation_histories_room_id_fkey"
  FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "room_allocation_histories"
  ADD CONSTRAINT "room_allocation_histories_from_unit_id_fkey"
  FOREIGN KEY ("from_unit_id") REFERENCES "organizational_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "room_allocation_histories"
  ADD CONSTRAINT "room_allocation_histories_to_unit_id_fkey"
  FOREIGN KEY ("to_unit_id") REFERENCES "organizational_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "room_allocation_histories"
  ADD CONSTRAINT "room_allocation_histories_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
