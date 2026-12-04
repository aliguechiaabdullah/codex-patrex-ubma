import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getRoleDashboardSummary } from "@/lib/services/dashboards";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const summary = await getRoleDashboardSummary(user);
  return NextResponse.json(summary);
}
