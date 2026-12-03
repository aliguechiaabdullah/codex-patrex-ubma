import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const startStr = sp.get("start");
  const endStr = sp.get("end");
  const roomId = sp.get("roomId") || "";
  const buildingId = sp.get("buildingId") || "";
  const unitId = sp.get("unitId") || "";

  const start = startStr ? new Date(startStr) : new Date(Date.now() - 7 * 86400000);
  const end = endStr ? new Date(endStr) : new Date(Date.now() + 14 * 86400000);

  const roomWhere = {
    ...(roomId ? { id: roomId } : {}),
    ...(buildingId ? { buildingId } : {}),
    ...(unitId ? { responsibleUnitId: unitId } : {}),
  };

  const [rooms, reservations, maintenances, buildings, units] = await Promise.all([
    prisma.room.findMany({
      where: roomWhere,
      select: { id: true, code: true, name: true, nameEn: true, nameAr: true, buildingId: true, responsibleUnitId: true, status: true },
      orderBy: { code: "asc" },
    }),
    prisma.reservation.findMany({
      where: {
        startTime: { lt: end },
        endTime: { gt: start },
        room: roomWhere,
      },
      include: {
        room: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true, buildingId: true, responsibleUnitId: true } },
        requester: { select: { id: true, fullName: true, role: true } },
      },
      orderBy: { startTime: "asc" },
    }),
    prisma.maintenanceTicket.findMany({
      where: {
        status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
        scheduledStart: { lt: end },
        scheduledEnd: { gt: start },
        room: roomWhere,
      },
      include: {
        room: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      },
      orderBy: { scheduledStart: "asc" },
    }),
    prisma.building.findMany({ orderBy: { code: "asc" } }),
    prisma.organizationalUnit.findMany({ orderBy: { code: "asc" } }),
  ]);

  return NextResponse.json({
    reservations,
    maintenances,
    rooms,
    buildings,
    units,
  });
}
