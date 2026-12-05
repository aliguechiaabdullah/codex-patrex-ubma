import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { logSecurityAudit, PRIVATE_NO_STORE_HEADERS, resolveUserScope } from "@/lib/policy";
import { previewPublishConflicts } from "@/lib/services/allocations";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (user.role !== "FACULTY" && user.role !== "FACULTY_ROOM_MANAGER") {
    await logSecurityAudit({
      actorId: user.id,
      action: "ACCESS_DENIED",
      entityType: "AllocationsPreviewConflicts",
      scopeSummary: user.role,
    });
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: PRIVATE_NO_STORE_HEADERS });
  }

  const scope = await resolveUserScope(user);
  const semesterId = req.nextUrl.searchParams.get("semesterId") || "";
  const facultyId = scope.facultyId || "";
  if (!semesterId || !facultyId) {
    return NextResponse.json({ error: "semesterId and faculty scope are required" }, { status: 400 });
  }

  const res = await previewPublishConflicts({ semesterId, facultyId });
  if (!res.ok) {
    return NextResponse.json({ error: res.message }, { status: res.status });
  }
  return NextResponse.json(res, { headers: PRIVATE_NO_STORE_HEADERS });
}
