import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { runScheduledJobs } from "@/lib/services/jobs";

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (
    user.role !== "RECTORATE" &&
    user.role !== "FACULTY" &&
    user.role !== "MAINTENANCE_MANAGER"
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const nowOverride =
    body?.nowOverride && !Number.isNaN(new Date(body.nowOverride).getTime())
      ? new Date(body.nowOverride)
      : undefined;

  const summary = await runScheduledJobs(nowOverride);
  return NextResponse.json(summary);
}
