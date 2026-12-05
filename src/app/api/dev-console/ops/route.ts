import { NextRequest } from "next/server";
import { devJson, guardDevApi } from "@/lib/dev-console/http";
import { getOpsOverview, runOpsAction } from "@/lib/dev-console/service";

export async function GET(req: NextRequest) {
  const guard = await guardDevApi(req, { bucketPrefix: "dev-ops-get" });
  if (!guard.ok) return guard.response;

  const data = await getOpsOverview();
  return devJson(data);
}

export async function POST(req: NextRequest) {
  const guard = await guardDevApi(req, { write: true, bucketPrefix: "dev-ops-post" });
  if (!guard.ok) return guard.response;

  const body = (await req.json()) as {
    action: "RUN_SCHEDULED_JOBS" | "ADVANCE_DEMO_CLOCK" | "SEND_TEST_EMAIL";
    addHours?: number;
    recipientEmail?: string;
    reason?: string;
  };
  const result = await runOpsAction(guard.ctx, body);
  if (!result.ok) return devJson({ error: result.error }, result.status);
  return devJson(result);
}
