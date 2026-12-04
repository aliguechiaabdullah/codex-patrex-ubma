import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canReadReservation } from "@/lib/permissions";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (user.role === "RECTORATE") {
    return NextResponse.json(
      { error: "Forbidden: Rectorate dashboard is strictly aggregate analytics" },
      { status: 403 }
    );
  }

  const sp = req.nextUrl.searchParams;
  const startStr = sp.get("start");
  const endStr = sp.get("end");
  const roomId = sp.get("roomId") || "";
  const buildingId = sp.get("buildingId") || "";
  const unitId = sp.get("unitId") || "";

  const start = startStr ? new Date(startStr) : new Date(Date.now() - 7 * 86400000);
  const end = endStr ? new Date(endStr) : new Date(Date.now() + 14 * 86400000);

  // Enforce faculty scope for FACULTY & ATS_STAFF, and department scope for DEPT_HEAD management calendar
  const roleRoomScope: Prisma.RoomWhereInput =
    user.role === "FACULTY" || user.role === "ATS_STAFF"
      ? { facultyId: user.facultyId || "__none__" }
      : {};

  const roomWhere: Prisma.RoomWhereInput = {
    ...roleRoomScope,
    ...(roomId ? { id: roomId } : {}),
    ...(buildingId ? { buildingId } : {}),
    ...(unitId ? { responsibleUnitId: unitId } : {}),
  };

  const [rooms, rawReservations, maintenances, buildings, units] = await Promise.all([
    prisma.room.findMany({
      where: roomWhere,
      select: {
        id: true,
        code: true,
        name: true,
        nameEn: true,
        nameAr: true,
        facultyId: true,
        buildingId: true,
        responsibleUnitId: true,
        status: true,
      },
      orderBy: { code: "asc" },
    }),
    prisma.reservation.findMany({
      where: {
        startTime: { lt: end },
        endTime: { gt: start },
        status: { in: ["CONFIRMED", "REQUESTED"] },
        room: roomWhere,
      },
      include: {
        room: {
          select: {
            id: true,
            code: true,
            name: true,
            nameEn: true,
            nameAr: true,
            facultyId: true,
            buildingId: true,
            responsibleUnitId: true,
            responsibleStaffId: true,
          },
        },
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
    prisma.building.findMany({
      where:
        user.role === "FACULTY" || user.role === "ATS_STAFF"
          ? { facultyId: user.facultyId || "__none__" }
          : {},
      orderBy: { code: "asc" },
    }),
    prisma.organizationalUnit.findMany({
      where: {
        type: "DEPARTMENT",
        ...(user.role === "FACULTY" || user.role === "ATS_STAFF"
          ? { facultyId: user.facultyId || "__none__" }
          : {}),
      },
      orderBy: { code: "asc" },
    }),
  ]);

  // Never leak pending requests (REQUESTED) or requester identities across unauthorized scopes:
  // - Only CONFIRMED occupancy blocks are visible to other users on the calendar (anonymized if !canReadReservation)
  // - REQUESTED items are visible ONLY if canReadReservation(user, r)
  const reservations = rawReservations
    .filter((r) => r.status === "CONFIRMED" || canReadReservation(user, r))
    .map((r) => {
      const readable = canReadReservation(user, r);
      return {
        ...r,
        requester: readable ? r.requester : null,
        purpose: readable ? r.purpose : r.usageType,
      };
    });

  return NextResponse.json({
    reservations,
    maintenances,
    rooms,
    buildings,
    units,
  });
}
