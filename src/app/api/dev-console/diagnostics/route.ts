import { NextRequest } from "next/server";
import { devJson, guardDevApi } from "@/lib/dev-console/http";
import { performDomainRepair, runDomainDiagnostics } from "@/lib/dev-console/service";

export async function GET(req: NextRequest) {
  const guard = await guardDevApi(req, { bucketPrefix: "dev-diag-get" });
  if (!guard.ok) return guard.response;

  const data = await runDomainDiagnostics();
  return devJson(data);
}

export async function POST(req: NextRequest) {
  const guard = await guardDevApi(req, { write: true, bucketPrefix: "dev-diag-post" });
  if (!guard.ok) return guard.response;

  const body = (await req.json()) as {
    action: "CANCEL_RESERVATION" | "SYNC_ROOM_MAINTENANCE_STATUS" | "RESEND_NOTIFICATION" | "RECOMPUTE_METRICS";
    targetId?: string;
    confirmText?: string;
    reason?: string;
    dryRun?: boolean;
  };
  const result = await performDomainRepair(guard.ctx, body);
  if (!result.ok) return devJson({ error: result.error }, result.status);
  return devJson(result);
}
