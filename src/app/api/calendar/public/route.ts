import { NextRequest, NextResponse } from "next/server";
import { OwnerScope } from "@prisma/client";
import { getPublicOccupancyCalendar } from "@/lib/services/calendar";
import { getCampusNow } from "@/lib/clock";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const campusNow = await getCampusNow();
  const from = sp.get("from")
    ? new Date(sp.get("from")!)
    : new Date(campusNow.getTime() - 2 * 86400 * 1000);
  const to = sp.get("to")
    ? new Date(sp.get("to")!)
    : new Date(campusNow.getTime() + 14 * 86400 * 1000);

  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
  }

  const data = await getPublicOccupancyCalendar({
    from,
    to,
    facultyId: sp.get("facultyId") || undefined,
    buildingId: sp.get("buildingId") || undefined,
    roomId: sp.get("roomId") || undefined,
    ownerScope: (sp.get("ownerScope") as OwnerScope | null) || undefined,
    semesterId: sp.get("semesterId") || undefined,
  });

  return NextResponse.json(data);
}
