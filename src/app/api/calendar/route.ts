import { NextRequest, NextResponse } from "next/server";
import { OwnerScope, SemesterStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getPublicOccupancyCalendar, getAlgiersDateParts } from "@/lib/services/calendar";
import { getTimetableGridConfig } from "@/lib/services/timetable-slots";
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
  const semesterId = sp.get("semesterId") || undefined;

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
      semesterId,
    });
    return NextResponse.json({
      anonymous: true,
      campusNow: campusNow.toISOString(),
      timetableSlots: pub.timetableSlots,
      semesters: pub.semesters,
      activeSemester: pub.activeSemester,
      openingDefaults: pub.openingDefaults,
      buildingSchedules: pub.buildingSchedules,
      scheduleExceptions: pub.scheduleExceptions,
      derogations: pub.derogations,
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

  const {
    canViewReservationIdentity,
    PRIVATE_NO_STORE_HEADERS,
    resolveUserScope,
    scopedRoomWhere,
    scopedTicketWhere,
  } = await import("@/lib/policy");
  const scope = await resolveUserScope(user);

  const rooms = await prisma.room.findMany({
    where: {
      AND: [
        scopedRoomWhere(scope),
        {
          status: { not: "INACTIVE" },
          ...(facultyId ? { facultyId } : {}),
          ...(buildingId ? { buildingId } : {}),
          ...(roomId ? { id: roomId } : {}),
          ...(ownerScope ? { ownerScope } : {}),
        },
      ],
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
  const buildingIds = [...new Set(rooms.map((r) => r.buildingId))];
  const fromStrKey = getAlgiersDateParts(from).dateStr;
  const toStrKey = getAlgiersDateParts(to).dateStr;

  const [
    reservations,
    maintenanceTickets,
    academicCalendar,
    timetableGrid,
    allSemesters,
    sysSettings,
    buildingSchedules,
    scheduleExceptions,
    derogations,
  ] = await Promise.all([
    roomIds.length > 0 && user.role !== "MAINTENANCE_AGENT" && user.role !== "MAINTENANCE_MANAGER"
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
            AND: [
              scopedTicketWhere(scope),
              {
                roomId: { in: roomIds },
                status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
                scheduledStart: { lt: to },
                scheduledEnd: { gt: from },
              },
            ],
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
        startDate: { lte: toStrKey },
        endDate: { gte: fromStrKey },
      },
      orderBy: { startDate: "asc" },
    }),
    getTimetableGridConfig(),
    prisma.academicSemester.findMany({
      where: { status: { in: [SemesterStatus.PUBLISHED, SemesterStatus.ARCHIVED] } },
      orderBy: [{ startDate: "desc" }],
    }),
    prisma.systemSettings.findUnique({ where: { id: 1 } }),
    buildingIds.length > 0
      ? prisma.buildingOpeningSchedule.findMany({ where: { buildingId: { in: buildingIds } } })
      : Promise.resolve([]),
    prisma.roomScheduleException.findMany({
      where: { date: { gte: fromStrKey, lte: toStrKey } },
    }),
    prisma.calendarDerogation.findMany({
      where: { date: { gte: fromStrKey, lte: toStrKey } },
    }),
  ]);

  const nowStr = getAlgiersDateParts(campusNow).dateStr;
  const semesters = allSemesters.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    nameEn: s.nameEn,
    nameAr: s.nameAr,
    startDate: getAlgiersDateParts(s.startDate).dateStr,
    endDate: getAlgiersDateParts(s.endDate).dateStr,
    status: s.status,
  }));
  const activeSemester =
    (semesterId ? semesters.find((s) => s.id === semesterId) : undefined) ??
    semesters.find(
      (s) => s.status === "PUBLISHED" && s.startDate <= nowStr && s.endDate >= nowStr
    ) ??
    semesters.find((s) => s.status === "PUBLISHED") ??
    semesters[0] ??
    null;

  const sanitizedReservations = reservations
    .filter((r) => {
      if (r.usageType !== "REGULAR_CLASS" || !activeSemester) return true;
      const dk = getAlgiersDateParts(r.startTime).dateStr;
      return dk >= activeSemester.startDate && dk <= activeSemester.endDate;
    })
    .map((r) => {
      const isOwn = r.requesterId === user.id;
      const hasFullDetailAccess = canViewReservationIdentity(r, scope);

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
        referenceCode: null,
        roomId: r.roomId,
        startTime: r.startTime,
        endTime: r.endTime,
        purpose: null,
        usageType: null,
        isEmd: false,
        status: r.status,
        usageStatus: "UNKNOWN" as const,
        usageSource: "NONE" as const,
        sourceSystem: null,
        requesterName: null,
        isOwn: false,
        anonymized: true,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return NextResponse.json(
    {
      anonymous: false,
      campusNow: campusNow.toISOString(),
      timetableSlots: timetableGrid.slots,
      semesters,
      activeSemester,
      openingDefaults: {
        openingHour: sysSettings?.openingHour ?? "07:30",
        closingHour: sysSettings?.closingHour ?? "18:30",
        closedDays: sysSettings?.closedDays ?? [5, 6],
      },
      buildingSchedules,
      scheduleExceptions,
      derogations:
        user.role === "FACULTY" || user.role === "RECTORATE"
          ? derogations
          : derogations.map((d) => ({ ...d, grantedBy: undefined })),
      rooms,
      events: sanitizedReservations,
      maintenance: maintenanceTickets.map((m) => ({
        ...m,
        description: user.role === "TEACHER" ? "Maintenance" : m.description,
        kind: "MAINTENANCE" as const,
      })),
      academicCalendar,
    },
    { headers: PRIVATE_NO_STORE_HEADERS }
  );
}
