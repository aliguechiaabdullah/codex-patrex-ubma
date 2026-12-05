-- Additive migration: M2M DepartmentMembership & configurable policy/privacy flags

ALTER TABLE "system_settings"
  ADD COLUMN IF NOT EXISTS "allow_teacher_central_event_booking" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "allow_teacher_lab_room_access" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "allow_r6_event_cross_scope" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "small_group_privacy_threshold" INTEGER NOT NULL DEFAULT 3;

CREATE TABLE IF NOT EXISTS "department_memberships" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "unit_id" TEXT NOT NULL,
  "membership_role" TEXT NOT NULL DEFAULT 'MEMBER',
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "start_date" TIMESTAMP(3),
  "end_date" TIMESTAMP(3),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "granted_by_id" TEXT,
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "department_memberships_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "department_memberships_user_id_unit_id_membership_role_key"
  ON "department_memberships"("user_id", "unit_id", "membership_role");
CREATE INDEX IF NOT EXISTS "department_memberships_user_id_is_active_idx"
  ON "department_memberships"("user_id", "is_active");
CREATE INDEX IF NOT EXISTS "department_memberships_unit_id_is_active_idx"
  ON "department_memberships"("unit_id", "is_active");

DO $$ BEGIN
  ALTER TABLE "department_memberships"
    ADD CONSTRAINT "department_memberships_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "department_memberships"
    ADD CONSTRAINT "department_memberships_unit_id_fkey"
    FOREIGN KEY ("unit_id") REFERENCES "organizational_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Non-destructive backfill ONLY from existing explicit User.unit_id records (never guesses NULL unit users)
INSERT INTO "department_memberships" ("id", "user_id", "unit_id", "membership_role", "is_primary", "is_active", "notes")
SELECT
  'mem_' || md5(u.id || ':' || u.unit_id),
  u.id,
  u.unit_id,
  CASE
    WHEN u.role = 'DEPT_HEAD' THEN 'DEPT_HEAD'
    WHEN u.role = 'LAB_DIRECTOR' THEN 'LAB_MEMBER'
    WHEN u.role IN ('MAINTENANCE_MANAGER', 'MAINTENANCE_AGENT') THEN 'STAFF'
    WHEN u.role IN ('FACULTY', 'FACULTY_ROOM_MANAGER', 'RECTORATE') THEN 'MANAGER'
    ELSE 'TEACHER'
  END,
  true,
  u.is_active,
  'Backfilled from explicit users.unit_id'
FROM "users" u
WHERE u.unit_id IS NOT NULL
  AND u.role <> 'STUDENT'
  AND u.role <> 'DEVELOPER'
ON CONFLICT ("user_id", "unit_id", "membership_role") DO NOTHING;
