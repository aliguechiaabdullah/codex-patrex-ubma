import { NextRequest } from "next/server";
import { devJson, guardDevApi } from "@/lib/dev-console/http";
import { createJsonBackupSnapshot } from "@/lib/dev-console/service";

export async function POST(req: NextRequest) {
  const guard = await guardDevApi(req, { write: true, limit: 10, windowMs: 60_000, bucketPrefix: "dev-backup" });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as { reason?: string };
  const snapshot = await createJsonBackupSnapshot(guard.ctx, body.reason);
  return devJson(snapshot);
}
