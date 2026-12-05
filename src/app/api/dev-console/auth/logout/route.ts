import { NextRequest } from "next/server";
import { clearDevSessionCookiesOnResponse } from "@/lib/auth";
import { recordDeveloperAudit } from "@/lib/dev-console/security";
import { devJson, guardDevApi } from "@/lib/dev-console/http";

export async function POST(req: NextRequest) {
  const guard = await guardDevApi(req, { write: true, bucketPrefix: "dev-logout" });
  if (!guard.ok) return guard.response;

  await recordDeveloperAudit({
    requestId: guard.ctx.requestId,
    actorId: guard.ctx.user.id,
    actorEmail: guard.ctx.user.email,
    action: "DEV_CONSOLE_LOGOUT",
    entityType: "DeveloperSession",
    reason: "Explicit developer logout",
    ipAddress: guard.ctx.ipAddress,
    userAgent: guard.ctx.userAgent,
    outcome: "SUCCESS",
  });

  const res = devJson({ ok: true });
  clearDevSessionCookiesOnResponse(res);
  return res;
}
