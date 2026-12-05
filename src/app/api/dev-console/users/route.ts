import { NextRequest } from "next/server";
import { devJson, guardDevApi } from "@/lib/dev-console/http";
import { listUniversityUsers, mutateUniversityUser } from "@/lib/dev-console/service";

export async function GET(req: NextRequest) {
  const guard = await guardDevApi(req, { bucketPrefix: "dev-users-get" });
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(req.url);
  const data = await listUniversityUsers(searchParams.get("q") || undefined);
  return devJson(data);
}

export async function POST(req: NextRequest) {
  const guard = await guardDevApi(req, { write: true, bucketPrefix: "dev-users-post" });
  if (!guard.ok) return guard.response;

  const body = (await req.json()) as {
    action: "CREATE_TEST_USER" | "UPDATE_USER" | "IMPERSONATE";
    userId?: string;
    email?: string;
    password?: string;
    fullName?: string;
    role?: string;
    unitId?: string | null;
    isActive?: boolean;
    confirmText?: string;
    reason?: string;
    dryRun?: boolean;
  };
  const result = await mutateUniversityUser(guard.ctx, body);
  if (!result.ok) return devJson({ error: result.error }, result.status);
  return devJson(result);
}
