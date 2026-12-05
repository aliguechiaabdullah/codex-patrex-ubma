import { NextRequest } from "next/server";
import { devJson, guardDevApi } from "@/lib/dev-console/http";
import { isDevRawSqlEnabled } from "@/lib/dev-console/security";
import { executeDevReadOnlySql } from "@/lib/dev-console/service";

export async function GET(req: NextRequest) {
  const guard = await guardDevApi(req, { bucketPrefix: "dev-sql-get" });
  if (!guard.ok) return guard.response;

  return devJson({
    enabled: isDevRawSqlEnabled(),
    nodeEnv: process.env.NODE_ENV || "development",
    maxRows: 100,
    timeoutMs: 3000,
    mode: "READ_ONLY",
  });
}

export async function POST(req: NextRequest) {
  const guard = await guardDevApi(req, { write: true, limit: 20, windowMs: 60_000, bucketPrefix: "dev-sql-post" });
  if (!guard.ok) return guard.response;

  const body = (await req.json()) as { sql?: string; reason?: string };
  const result = await executeDevReadOnlySql(guard.ctx, body);
  if (!result.ok) return devJson({ error: result.error }, result.status);
  return devJson(result);
}
