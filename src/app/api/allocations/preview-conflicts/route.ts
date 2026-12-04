import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { previewPublishConflicts } from "@/lib/services/allocations";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const semesterId = req.nextUrl.searchParams.get("semesterId") || "";
  const facultyId = req.nextUrl.searchParams.get("facultyId") || user.facultyId || "";
  if (!semesterId || !facultyId) {
    return NextResponse.json({ error: "semesterId and facultyId are required" }, { status: 400 });
  }

  const res = await previewPublishConflicts({ semesterId, facultyId });
  if (!res.ok) {
    return NextResponse.json({ error: res.message }, { status: res.status });
  }
  return NextResponse.json(res);
}
