import { NextRequest, NextResponse } from "next/server";
import { RoomType } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { getDepartmentBuildingRooms } from "@/lib/services/rooms-navigation";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ deptId: string; buildingId: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { deptId, buildingId } = await context.params;
  const sp = req.nextUrl.searchParams;
  const rawType = sp.get("type") || "";
  const validType = Object.values(RoomType).includes(rawType as RoomType)
    ? (rawType as RoomType)
    : "";

  const result = await getDepartmentBuildingRooms({
    user,
    deptId,
    buildingId,
    semesterId: sp.get("semesterId") || undefined,
    date: sp.get("date") || undefined,
    startTime: sp.get("startTime") || undefined,
    endTime: sp.get("endTime") || undefined,
    type: validType,
    availableOnly: sp.get("availableOnly") === "true",
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.message || "Forbidden", code: result.code },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data);
}
