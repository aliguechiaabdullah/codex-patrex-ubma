import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";

export type SecurityAuditAction =
  | "ACCESS_DENIED"
  | "SENSITIVE_EXPORT"
  | "MEMBERSHIP_GRANTED"
  | "MEMBERSHIP_REVOKED"
  | "POLICY_SETTINGS_UPDATED";

export async function logSecurityAudit(params: {
  actorId: string | null;
  action: SecurityAuditAction;
  entityType: string;
  entityId?: string | null;
  scopeSummary?: string;
  reason?: string;
  ipAddress?: string;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: params.actorId ?? null,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId ?? "",
        details: {
          scopeSummary: params.scopeSummary ?? null,
          ipAddress: params.ipAddress ?? null,
          reason: params.reason ? params.reason.slice(0, 300) : null,
          recordedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
  } catch {
    // Never break request lifecycle if audit logging encounters a transient error
  }
}
