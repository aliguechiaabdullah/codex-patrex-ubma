-- Additive migration: Separate DEVELOPER role & immutable DeveloperAuditLog

ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'DEVELOPER';

CREATE TABLE IF NOT EXISTS "developer_audit_logs" (
  "id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "actor_id" TEXT,
  "actor_email" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" TEXT,
  "before_json" JSONB,
  "after_json" JSONB,
  "reason" TEXT NOT NULL,
  "ip_address" TEXT,
  "user_agent" TEXT,
  "outcome" TEXT NOT NULL DEFAULT 'SUCCESS',
  "error_message" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "developer_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "developer_audit_logs_created_at_idx" ON "developer_audit_logs"("created_at");
CREATE INDEX IF NOT EXISTS "developer_audit_logs_actor_email_action_idx" ON "developer_audit_logs"("actor_email", "action");
