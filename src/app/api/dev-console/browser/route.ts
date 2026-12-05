import { NextRequest } from "next/server";
import { devJson, guardDevApi } from "@/lib/dev-console/http";
import { browseKnownTable, KNOWN_TABLES } from "@/lib/dev-console/service";

export async function GET(req: NextRequest) {
  const guard = await guardDevApi(req, { bucketPrefix: "dev-browser" });
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(req.url);
  const table = searchParams.get("table");
  if (!table) {
    return devJson({ tables: KNOWN_TABLES });
  }

  const page = Number(searchParams.get("page") || "1");
  const pageSize = Number(searchParams.get("pageSize") || "20");
  const q = searchParams.get("q") || undefined;

  const res = await browseKnownTable({ table, page, pageSize, q });
  if (!res.ok) return devJson({ error: res.error }, res.status);
  return devJson({ tables: KNOWN_TABLES, ...res });
}
