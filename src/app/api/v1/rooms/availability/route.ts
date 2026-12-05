import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateApiRequest } from "@/lib/api-auth";
import {
  checkAcademicCalendarAndRamadan,
  checkBuildingOpeningWindow,
} from "@/lib/services/calendar";
import { resolveEffectiveRoomManager } from "@/lib/services/allocations";
import { PRIVATE_NO_STORE_HEADERS, resolveUserScope, scopedRoomWhere } from "@/lib/policy";

/**
 * AP-02 Room Availability Check (PROVISIONAL — awaiting organizers' shared OpenAPI file).
 */
export async function GET(req: NextRequest) {
  const client = await authenticateApiRequest(req);
  if (!client) {
    return NextResponse.json({ error: "Unauthorized: invalid or missing X-API-Key" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const startRaw = sp.get("start");
  const endRaw = sp.get("end");
  const roomCodesRaw = sp.get("roomCodes") || "";

  if (!startRaw || !endRaw) {
    return NextResponse.json(
      { error: "Query parameters 'start' and 'end' (ISO date-time) are required" },
      { status: 400 }
    );
  }

  const start = new Date(startRaw);
  const end = new Date(endRaw);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return NextResponse.json({ error: "Invalid start/end date-time window" }, { status: 400 });
  }

  const roomCodes = roomCodesRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const scope = await resolveUserScope(client.actingUser);
  const rooms = await prisma.room.findMany({
    where: {
      AND: [
        scopedRoomWhere(scope),
        {
          status: { not: "INACTIVE" },
          ...(roomCodes.length > 0 ? { code: { in: roomCodes } } : {}),
        },
      ],
    },
    include: {
      building: { select: { code: true, name: true } },
      responsibleUnit: { select: { code: true, name: true } },
    },
    orderBy: { code: "asc" },
  });

  const roomIds = rooms.map((r) => r.id);
  const [bookings, maintenances] = await Promise.all([
    roomIds.length > 0
      ? prisma.reservation.findMany({
          where: {
            roomId: { in: roomIds },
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
        })
      : Promise.resolve([]),
    roomIds.length > 0
      ? prisma.maintenanceTicket.findMany({
          where: {
            roomId: { in: roomIds },
            isBlocking: true,
            status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
            scheduledStart: { lt: end },
            scheduledEnd: { gt: start },
          },
          select: {
            id: true,
            roomId: true,
            ticketNumber: true,
            scheduledStart: true,
            scheduledEnd: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const bookingMap = new Map(bookings.map((b) => [b.roomId, b]));
  const maintMap = new Map(maintenances.map((m) => [m.roomId, m]));

  const results = await Promise.all(
    rooms.map(async (r) => {
      const maint = maintMap.get(r.id);
      const booking = bookingMap.get(r.id);

      let availabilityStatus: "AVAILABLE" | "BOOKED" | "MAINTENANCE" | "CLOSED" | "UNASSIGNED" = "AVAILABLE";
      let ruleId: string | undefined;
      let reason: string | undefined;

      const openOk = await checkBuildingOpeningWindow({
        buildingId: r.buildingId,
        roomId: r.id,
        facultyId: r.facultyId,
        start,
        end,
      });

      const managerOk = await resolveEffectiveRoomManager({
        roomId: r.id,
        facultyId: r.facultyId,
        ownerScope: r.ownerScope,
        responsibleUnitId: r.responsibleUnitId,
        start,
        end,
        isApiClient: true,
        systemCode: client.systemCode,
      });

      const calOk = await checkAcademicCalendarAndRamadan({
        facultyId: r.facultyId,
        buildingId: r.buildingId,
        roomId: r.id,
        unitId: managerOk.unitId,
        start,
        end,
      });

      if (!openOk.ok) {
        availabilityStatus = "CLOSED";
        ruleId = "RG-05";
        reason = openOk.reason;
      } else if (!calOk.ok) {
        availabilityStatus = "CLOSED";
        ruleId = "RG-04";
        reason = calOk.reason;
      } else if (!managerOk.ok) {
        availabilityStatus = "UNASSIGNED";
        ruleId = managerOk.ruleId || "RG-02";
        reason = managerOk.reason;
      } else if (r.status === "MAINTENANCE" || maint) {
        availabilityStatus = "MAINTENANCE";
        ruleId = "RG-06";
        reason = maint ? `Blocking maintenance ${maint.ticketNumber}` : "Room status MAINTENANCE";
      } else if (booking) {
        availabilityStatus = "BOOKED";
        ruleId = "RG-06";
        reason = `Confirmed booking ${booking.referenceCode}`;
      }

      return {
        roomId: r.id,
        roomCode: r.code,
        roomName: r.name,
        type: r.type,
        buildingCode: r.building.code,
        responsibleUnitCode: r.responsibleUnit?.code ?? null,
        status: availabilityStatus,
        ruleId: ruleId ?? null,
        reason: reason ?? null,
        capacity: r.normalCapacity,
        maxCapacity: r.maxCapacity,
        examCapacity: r.examCapacity,
        wheelchairAccess: r.wheelchairAccess,
        facilities: r.facilities,
        details: maint
          ? { id: maint.id, scheduledStart: maint.scheduledStart, scheduledEnd: maint.scheduledEnd }
          : booking
            ? { id: booking.id, startTime: booking.startTime, endTime: booking.endTime }
            : null,
      };
    })
  );

  return NextResponse.json({
    provisional: true,
    client: client.systemCode,
    window: { start: start.toISOString(), end: end.toISOString() },
    results,
  }, { headers: PRIVATE_NO_STORE_HEADERS });
}
