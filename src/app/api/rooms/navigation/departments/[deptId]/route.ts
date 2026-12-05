import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDepartmentBuildings } from "@/lib/services/rooms-navigation";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ deptId: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { deptId } = await context.params;
  const semesterId = req.nextUrl.searchParams.get("semesterId") || undefined;

  const result = await getDepartmentBuildings(user, deptId, semesterId);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.message || "Forbidden", code: result.code },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data);
}
