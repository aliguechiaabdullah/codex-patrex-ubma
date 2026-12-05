import { NextRequest } from "next/server";
import { devJson, guardDevApi } from "@/lib/dev-console/http";
import { executeNonProdDemoReset, getSeedAndResetPreview } from "@/lib/dev-console/service";

export async function GET(req: NextRequest) {
  const guard = await guardDevApi(req, { bucketPrefix: "dev-seed-get" });
  if (!guard.ok) return guard.response;

  const preview = await getSeedAndResetPreview();
  return devJson(preview);
}

export async function POST(req: NextRequest) {
  const guard = await guardDevApi(req, { write: true, limit: 5, windowMs: 60_000, bucketPrefix: "dev-seed-post" });
  if (!guard.ok) return guard.response;

  const body = (await req.json()) as {
    confirmText?: string;
    backupAcknowledged?: boolean;
    reason?: string;
    dryRun?: boolean;
  };
  const result = await executeNonProdDemoReset(guard.ctx, body);
  if (!result.ok) return devJson({ error: result.error }, result.status);
  return devJson(result);
}
