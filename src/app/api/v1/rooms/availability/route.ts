import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateApiRequest } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const client = await authenticateApiRequest(req);
  if (!client) {
    return NextResponse.json({ error: "Unauthorized: valid X-API-Key required" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const startStr = sp.get("start");
  const endStr = sp.get("end");
  const roomCodesParam = sp.get("roomCodes") || sp.get("rooms") || "";
  const roomIdsParam = sp.get("roomIds") || "";

  if (!startStr || !endStr) {
    return NextResponse.json({ error: "Query parameters 'start' and 'end' (ISO-8601) are required" }, { status: 400 });
  }

  const start = new Date(startStr);
  const end = new Date(endStr);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return NextResponse.json({ error: "Invalid [start, end) time range" }, { status: 400 });
  }

  const codes = roomCodesParam
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const ids = roomIdsParam
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const rooms = await prisma.room.findMany({
    where: {
      ...(codes.length > 0 ? { code: { in: codes } } : {}),
      ...(ids.length > 0 ? { id: { in: ids } } : {}),
    },
    include: {
      building: { select: { code: true, name: true } },
      responsibleUnit: { select: { code: true, name: true } },
    },
    orderBy: { code: "asc" },
  });

  const roomIdList = rooms.map((r) => r.id);

  const [bookings, maintenances] = await Promise.all([
    prisma.reservation.findMany({
      where: {
        roomId: { in: roomIdList },
        status: "CONFIRMED",
        startTime: { lt: end },
        endTime: { gt: start },
      },
      select: {
        id: true,
        roomId: true,
        referenceCode: true,
        usageType: true,
        startTime: true,
        endTime: true,
      },
    }),
    prisma.maintenanceTicket.findMany({
      where: {
        roomId: { in: roomIdList },
        status: { in: ["SCHEDULED", "IN_PROGRESS"] },
        scheduledStart: { lt: end },
        scheduledEnd: { gt: start },
      },
      select: {
        id: true,
        roomId: true,
        ticketNumber: true,
        status: true,
        scheduledStart: true,
        scheduledEnd: true,
      },
    }),
  ]);

  const results = rooms.map((room) => {
    const maint = maintenances.find((m) => m.roomId === room.id);
    if (room.status === "MAINTENANCE" || maint) {
      return {
        roomId: room.id,
        roomCode: room.code,
        roomName: room.name,
        buildingCode: room.building.code,
        allocatedUnitCode: room.responsibleUnit?.code ?? null,
        requestable: Boolean(room.responsibleUnitId),
        status: "MAINTENANCE" as const,
        capacity: room.maxCapacity,
        facilities: room.facilities,
        details: maint
          ? {
              ticketNumber: maint.ticketNumber,
              scheduledStart: maint.scheduledStart,
              scheduledEnd: maint.scheduledEnd,
            }
          : { reason: "Room marked under maintenance" },
      };
    }

    const booking = bookings.find((b) => b.roomId === room.id);
    if (booking) {
      return {
        roomId: room.id,
        roomCode: room.code,
        roomName: room.name,
        buildingCode: room.building.code,
        allocatedUnitCode: room.responsibleUnit?.code ?? null,
        requestable: Boolean(room.responsibleUnitId),
        status: "BOOKED" as const,
        capacity: room.maxCapacity,
        facilities: room.facilities,
        details: {
          referenceCode: booking.referenceCode,
          usageType: booking.usageType,
          startTime: booking.startTime,
          endTime: booking.endTime,
        },
      };
    }

    return {
      roomId: room.id,
      roomCode: room.code,
      roomName: room.name,
      buildingCode: room.building.code,
      allocatedUnitCode: room.responsibleUnit?.code ?? null,
      requestable: Boolean(room.responsibleUnitId),
      status:
        room.status === "INACTIVE"
          ? ("MAINTENANCE" as const)
          : !room.responsibleUnitId
            ? ("UNALLOCATED" as const)
            : ("AVAILABLE" as const),
      capacity: room.maxCapacity,
      facilities: room.facilities,
      details: null,
    };
  });

  return NextResponse.json({
    system: client.systemCode,
    window: { start: start.toISOString(), end: end.toISOString() },
    count: results.length,
    rooms: results,
  });
}
