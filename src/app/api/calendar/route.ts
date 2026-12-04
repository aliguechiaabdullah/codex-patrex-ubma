import { NextRequest, NextResponse } from "next/server";
import { OwnerScope } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getPublicOccupancyCalendar, getAlgiersDateParts } from "@/lib/services/calendar";
import { getCampusNow } from "@/lib/clock";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const campusNow = await getCampusNow();
  const fromStr = sp.get("from");
  const toStr = sp.get("to");
  const facultyId = sp.get("facultyId") || undefined;
  const buildingId = sp.get("buildingId") || undefined;
  const roomId = sp.get("roomId") || undefined;
  const ownerScope = (sp.get("ownerScope") as OwnerScope | null) || undefined;

  const from = fromStr ? new Date(fromStr) : new Date(campusNow.getTime() - 2 * 86400 * 1000);
  const to = toStr ? new Date(toStr) : new Date(campusNow.getTime() + 14 * 86400 * 1000);

  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
  }

  // STUDENT (A1) & anonymous mode: reuse strictly anonymous public occupancy feed (zero PII)
  if (user.role === "STUDENT") {
    const pub = await getPublicOccupancyCalendar({
      from,
      to,
      facultyId,
      buildingId,
      roomId,
      ownerScope,
    });
    return NextResponse.json({
      anonymous: true,
      campusNow: campusNow.toISOString(),
      rooms: pub.rooms,
      events: pub.events.map((e) => ({
        id: e.id,
        kind: "RESERVATION",
        roomId: e.roomId,
        startTime: e.startTime,
        endTime: e.endTime,
        usageType: e.usageType,
        isEmd: e.isEmd,
        usageStatus: e.usageStatus,
        status: "CONFIRMED",
        anonymized: true,
      })),
      maintenance: pub.maintenanceBlocks.map((m) => ({
        id: m.id,
        kind: "MAINTENANCE",
        roomId: m.roomId,
        scheduledStart: m.startTime,
        scheduledEnd: m.endTime,
        status: m.status,
      })),
      academicCalendar: pub.academicCalendar,
    });
  }

  const rooms = await prisma.room.findMany({
    where: {
      status: { not: "INACTIVE" },
      ...(facultyId ? { facultyId } : {}),
      ...(buildingId ? { buildingId } : {}),
      ...(roomId ? { id: roomId } : {}),
      ...(ownerScope ? { ownerScope } : {}),
    },
    select: {
      id: true,
      code: true,
      name: true,
      nameEn: true,
      nameAr: true,
      type: true,
      ownerScope: true,
      facultyId: true,
      buildingId: true,
      responsibleUnitId: true,
      normalCapacity: true,
      maxCapacity: true,
      examCapacity: true,
      wheelchairAccess: true,
      status: true,
    },
    orderBy: { code: "asc" },
  });

  const roomIds = rooms.map((r) => r.id);

  const [reservations, maintenanceTickets, academicCalendar] = await Promise.all([
    roomIds.length > 0
      ? prisma.reservation.findMany({
          where: {
            roomId: { in: roomIds },
            status: { in: ["CONFIRMED", "REQUESTED"] },
            startTime: { lt: to },
            endTime: { gt: from },
          },
          include: {
            room: {
              select: {
                id: true,
                code: true,
                name: true,
                ownerScope: true,
                facultyId: true,
                responsibleUnitId: true,
              },
            },
            requester: { select: { id: true, fullName: true } },
          },
          orderBy: { startTime: "asc" },
        })
      : Promise.resolve([]),
    roomIds.length > 0
      ? prisma.maintenanceTicket.findMany({
          where: {
            roomId: { in: roomIds },
            status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
            scheduledStart: { lt: to },
            scheduledEnd: { gt: from },
          },
          select: {
            id: true,
            ticketNumber: true,
            roomId: true,
            description: true,
            status: true,
            urgency: true,
            isBlocking: true,
            scheduledStart: true,
            scheduledEnd: true,
          },
          orderBy: { scheduledStart: "asc" },
        })
      : Promise.resolve([]),
    prisma.academicCalendarEntry.findMany({
      where: {
        startDate: { lte: getAlgiersDateParts(to).dateStr },
        endDate: { gte: getAlgiersDateParts(from).dateStr },
      },
      orderBy: { startDate: "asc" },
    }),
  ]);

  const sanitizedReservations = reservations
    .map((r) => {
      const isOwn = r.requesterId === user.id;
      const isSameFacultyManager =
        (user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") &&
        user.facultyId === r.room.facultyId;
      const isDeptManager =
        (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR") &&
        user.unitId === r.room.responsibleUnitId;
      const isCentralManager = user.role === "RECTORATE" && r.room.ownerScope === "RECTORATE";

      const hasFullDetailAccess =
        isOwn || isSameFacultyManager || isDeptManager || isCentralManager;

      if (r.status === "REQUESTED" && !hasFullDetailAccess) {
        return null;
      }

      if (hasFullDetailAccess) {
        return {
          id: r.id,
          kind: "RESERVATION" as const,
          referenceCode: r.referenceCode,
          roomId: r.roomId,
          startTime: r.startTime,
          endTime: r.endTime,
          purpose: r.purpose,
          usageType: r.usageType,
          isEmd: r.isEmd,
          status: r.status,
          usageStatus: r.usageStatus,
          usageSource: r.usageSource,
          sourceSystem: r.sourceSystem,
          requesterName: r.requester.fullName,
          isOwn,
          anonymized: false,
        };
      }

      return {
        id: r.id,
        kind: "RESERVATION" as const,
        referenceCode: r.referenceCode,
        roomId: r.roomId,
        startTime: r.startTime,
        endTime: r.endTime,
        purpose: null,
        usageType: r.usageType,
        isEmd: r.isEmd,
        status: r.status,
        usageStatus: r.usageStatus,
        usageSource: r.usageSource,
        sourceSystem: r.sourceSystem,
        requesterName: null,
        isOwn: false,
        anonymized: true,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return NextResponse.json({
    anonymous: false,
    campusNow: campusNow.toISOString(),
    rooms,
    events: sanitizedReservations,
    maintenance: maintenanceTickets.map((m) => ({
      ...m,
      kind: "MAINTENANCE" as const,
    })),
    academicCalendar,
  });
}
