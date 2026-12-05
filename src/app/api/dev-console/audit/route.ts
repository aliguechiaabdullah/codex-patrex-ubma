import { NextRequest } from "next/server";
import { devJson, guardDevApi } from "@/lib/dev-console/http";
import { listDeveloperAuditLogs } from "@/lib/dev-console/service";

export async function GET(req: NextRequest) {
  const guard = await guardDevApi(req, { bucketPrefix: "dev-audit-get" });
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(req.url);
  const data = await listDeveloperAuditLogs({
    q: searchParams.get("q") || undefined,
    outcome: searchParams.get("outcome") || undefined,
    page: Number(searchParams.get("page") || "1"),
    pageSize: Number(searchParams.get("pageSize") || "25"),
  });
  return devJson(data);
}
