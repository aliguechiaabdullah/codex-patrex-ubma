import { NextRequest, NextResponse } from "next/server";
import { RoomType } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { getUnassignedFacultyRooms } from "@/lib/services/rooms-navigation";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const rawType = sp.get("type") || "";
  const validType = Object.values(RoomType).includes(rawType as RoomType)
    ? (rawType as RoomType)
    : "";

  const result = await getUnassignedFacultyRooms({
    user,
    semesterId: sp.get("semesterId") || undefined,
    buildingId: sp.get("buildingId") || undefined,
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
