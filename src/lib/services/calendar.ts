import { AcademicCalendarType, OwnerScope, SemesterStatus } from "@prisma/client";
import { prisma } from "../prisma";
import { canGrantCalendarDerogation, type SessionUser } from "../permissions";
import { emitPatrexEvent } from "../events";
import { getCampusNow } from "../clock";
import { getTimetableGridConfig } from "./timetable-slots";

export const CAMPUS_TIMEZONE = "Africa/Algiers";

export interface AlgiersDateParts {
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
  minutesOfDay: number;
  dayOfWeek: number; // 0 = Sun .. 6 = Sat
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const algiersFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: CAMPUS_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  weekday: "short",
  hour12: false,
});

/**
 * Extracts calendar date, HH:MM time, minutes since midnight, and dayOfWeek in Africa/Algiers.
 */
export function getAlgiersDateParts(date: Date): AlgiersDateParts {
  const parts = algiersFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  const minute = map.minute;
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const timeStr = `${hour}:${minute}`;
  return {
    dateStr,
    timeStr,
    minutesOfDay: Number(hour) * 60 + Number(minute),
    dayOfWeek: WEEKDAY_INDEX[map.weekday] ?? 0,
  };
}

/**
 * Parses a YYYY-MM-DD date and HH:MM time in Africa/Algiers (UTC+01:00).
 */
export function parseAlgiersDateTime(dateStr: string, timeStr: string): Date {
  const normalizedTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  return new Date(`${dateStr}T${normalizedTime}+01:00`);
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00+01:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return getAlgiersDateParts(d).dateStr;
}

export interface OpeningCheckResult {
  ok: boolean;
  ruleId?: "RG-05";
  code?: string;
  reason?: string;
  openTime?: string;
  closeTime?: string;
}

/**
 * RG-05 Building & Room Opening Hours validation in Africa/Algiers.
 * Default building schedule: Sun-Thu 07:30-18:30, Fri/Sat closed.
 * Exceptions priority: Room exception > Building exception > Faculty exception > RoomOpeningSchedule > BuildingOpeningSchedule > SystemSettings.
 */
export async function checkBuildingOpeningWindow(params: {
  buildingId: string;
  roomId: string;
  facultyId: string | null;
  start: Date;
  end: Date;
}): Promise<OpeningCheckResult> {
  const settings = await prisma.systemSettings.findUnique({ where: { id: 1 } });
  if (settings && !settings.enforceOpeningHours) {
    return { ok: true };
  }

  const startParts = getAlgiersDateParts(params.start);
  const endParts = getAlgiersDateParts(params.end);

  if (startParts.dateStr !== endParts.dateStr) {
    return {
      ok: false,
      ruleId: "RG-05",
      code: "OUTSIDE_OPENING_HOURS",
      reason: "RG-05: Booking must start and end on the same campus calendar day (Africa/Algiers).",
    };
  }

  const exceptions = await prisma.roomScheduleException.findMany({
    where: {
      date: startParts.dateStr,
      OR: [
        { roomId: params.roomId },
        { buildingId: params.buildingId },
        ...(params.facultyId ? [{ facultyId: params.facultyId }] : []),
      ],
    },
  });

  const roomExc = exceptions.find((e) => e.roomId === params.roomId);
  const buildingExc = exceptions.find((e) => !e.roomId && e.buildingId === params.buildingId);
  const facultyExc = exceptions.find(
    (e) => !e.roomId && !e.buildingId && params.facultyId && e.facultyId === params.facultyId
  );
  const matchedExc = roomExc ?? buildingExc ?? facultyExc;

  if (matchedExc) {
    if (matchedExc.isClosed) {
      return {
        ok: false,
        ruleId: "RG-05",
        code: "BUILDING_CLOSED_EXCEPTION",
        reason: `RG-05: Closed on ${startParts.dateStr}${matchedExc.reason ? ` (${matchedExc.reason})` : ""}.`,
      };
    }
    if (matchedExc.openTime && matchedExc.closeTime) {
      if (
        startParts.timeStr < matchedExc.openTime ||
        endParts.timeStr > matchedExc.closeTime
      ) {
        return {
          ok: false,
          ruleId: "RG-05",
          code: "OUTSIDE_OPENING_HOURS",
          reason: `RG-05: Special opening hours on ${startParts.dateStr} are ${matchedExc.openTime}-${matchedExc.closeTime}.`,
          openTime: matchedExc.openTime,
          closeTime: matchedExc.closeTime,
        };
      }
      return { ok: true, openTime: matchedExc.openTime, closeTime: matchedExc.closeTime };
    }
  }

  const [roomSched, buildingSched] = await Promise.all([
    prisma.roomOpeningSchedule.findUnique({
      where: {
        roomId_dayOfWeek: { roomId: params.roomId, dayOfWeek: startParts.dayOfWeek },
      },
    }),
    prisma.buildingOpeningSchedule.findUnique({
      where: {
        buildingId_dayOfWeek: {
          buildingId: params.buildingId,
          dayOfWeek: startParts.dayOfWeek,
        },
      },
    }),
  ]);

  const defaultOpen = settings?.openingHour ?? "07:30";
  const defaultClose = settings?.closingHour ?? "18:30";
  const defaultClosedDays = settings?.closedDays ?? [5, 6];

  const isClosed = buildingSched
    ? buildingSched.isClosed
    : roomSched
      ? roomSched.isClosed
      : defaultClosedDays.includes(startParts.dayOfWeek);

  if (isClosed) {
    return {
      ok: false,
      ruleId: "RG-05",
      code: "BUILDING_CLOSED_DAY",
      reason: `RG-05: Building is closed on day ${startParts.dayOfWeek} (Fri/Sat weekend or configured closure).`,
    };
  }

  const effectiveOpen = roomSched?.openTime ?? buildingSched?.openTime ?? defaultOpen;
  const effectiveClose = roomSched?.closeTime ?? buildingSched?.closeTime ?? defaultClose;

  if (startParts.timeStr < effectiveOpen || endParts.timeStr > effectiveClose) {
    return {
      ok: false,
      ruleId: "RG-05",
      code: "OUTSIDE_OPENING_HOURS",
      reason: `RG-05: Requested slot ${startParts.timeStr}-${endParts.timeStr} falls outside opening hours (${effectiveOpen}-${effectiveClose}).`,
      openTime: effectiveOpen,
      closeTime: effectiveClose,
    };
  }

  return { ok: true, openTime: effectiveOpen, closeTime: effectiveClose };
}

export interface AcademicCalendarCheckResult {
  ok: boolean;
  ruleId?: "RG-04";
  code?: string;
  reason?: string;
  isExamPeriod: boolean;
  isRamadan: boolean;
  holidayEntry?: { id: string; title: string; type: AcademicCalendarType };
  derogationId?: string;
}

/**
 * RG-04 University Academic Calendar, Holidays, Vacations, Derogations, Exam Periods & Ramadan EDT.
 */
export async function checkAcademicCalendarAndRamadan(params: {
  facultyId: string | null;
  buildingId: string;
  roomId: string;
  unitId: string | null;
  start: Date;
  end: Date;
}): Promise<AcademicCalendarCheckResult> {
  const startParts = getAlgiersDateParts(params.start);
  const endParts = getAlgiersDateParts(params.end);
  const dateStr = startParts.dateStr;

  const entries = await prisma.academicCalendarEntry.findMany({
    where: {
      startDate: { lte: endParts.dateStr },
      endDate: { gte: startParts.dateStr },
      OR: [
        { facultyId: null },
        ...(params.facultyId ? [{ facultyId: params.facultyId }] : []),
      ],
    },
    orderBy: { startDate: "asc" },
  });

  const isExamPeriod = entries.some((e) => e.type === "EXAM_PERIOD");
  const isRamadan = entries.some((e) => e.type === "RAMADAN");
  const blockingEntry = entries.find(
    (e) => e.type === "HOLIDAY" || e.type === "VACATION"
  );

  let derogationId: string | undefined;

  if (blockingEntry) {
    if (params.facultyId) {
      const derogation = await prisma.calendarDerogation.findFirst({
        where: {
          date: dateStr,
          facultyId: params.facultyId,
          AND: [
            { OR: [{ roomId: null }, { roomId: params.roomId }] },
            { OR: [{ buildingId: null }, { buildingId: params.buildingId }] },
          ],
        },
        orderBy: { createdAt: "desc" },
      });
      if (!derogation) {
        return {
          ok: false,
          ruleId: "RG-04",
          code: "ACADEMIC_HOLIDAY_BLOCKED",
          reason: `RG-04: ${blockingEntry.title} (${blockingEntry.type}) blocks reservations on ${dateStr} without N2 faculty derogation.`,
          isExamPeriod,
          isRamadan,
          holidayEntry: {
            id: blockingEntry.id,
            title: blockingEntry.title,
            type: blockingEntry.type,
          },
        };
      }
      derogationId = derogation.id;
    } else {
      // Central Rectorate rooms can still be unlocked on a specific date via a RoomScheduleException(isClosed: false)
      const centralException = await prisma.roomScheduleException.findFirst({
        where: {
          date: dateStr,
          isClosed: false,
          OR: [{ roomId: params.roomId }, { buildingId: params.buildingId }],
        },
      });
      if (!centralException) {
        return {
          ok: false,
          ruleId: "RG-04",
          code: "ACADEMIC_HOLIDAY_BLOCKED",
          reason: `RG-04: ${blockingEntry.title} (${blockingEntry.type}) blocks reservations on ${dateStr}.`,
          isExamPeriod,
          isRamadan,
          holidayEntry: {
            id: blockingEntry.id,
            title: blockingEntry.title,
            type: blockingEntry.type,
          },
        };
      }
    }
  }

  if (isRamadan) {
    const unitSlots = params.unitId
      ? await prisma.ramadanTimetableSlot.findMany({ where: { unitId: params.unitId } })
      : [];
    const globalSlots =
      unitSlots.length > 0
        ? unitSlots
        : await prisma.ramadanTimetableSlot.findMany({ where: { unitId: null } });

    if (globalSlots.length > 0) {
      const sortedStarts = globalSlots.map((s) => s.ramadanStart).sort();
      const sortedEnds = globalSlots.map((s) => s.ramadanEnd).sort();
      const minStart = sortedStarts[0];
      const maxEnd = sortedEnds[sortedEnds.length - 1];

      if (startParts.timeStr < minStart || endParts.timeStr > maxEnd) {
        return {
          ok: false,
          ruleId: "RG-04",
          code: "RAMADAN_HOURS_EXCEEDED",
          reason: `RG-04: Ramadan timetable bounds (${minStart}-${maxEnd}) disallow ${startParts.timeStr}-${endParts.timeStr}.`,
          isExamPeriod,
          isRamadan,
          derogationId,
        };
      }
    }
  }

  return {
    ok: true,
    isExamPeriod,
    isRamadan,
    derogationId,
  };
}

/**
 * Grants an audited N2 Faculty calendar derogation allowing bookings on a holiday/vacation date.
 */
export async function grantCalendarDerogation(
  actor: SessionUser,
  input: {
    date: string;
    facultyId: string;
    buildingId?: string | null;
    roomId?: string | null;
    calendarEntryId?: string | null;
    reason: string;
  }
) {
  if (!canGrantCalendarDerogation(actor, input.facultyId)) {
    return { ok: false as const, status: 403, message: "Only the Faculty N2 of this faculty can grant derogations." };
  }

  const trimmedReason = input.reason.trim();
  if (!trimmedReason) {
    return { ok: false as const, status: 400, message: "Derogation reason is required." };
  }

  const created = await prisma.$transaction(async (tx) => {
    const derogation = await tx.calendarDerogation.create({
      data: {
        date: input.date,
        facultyId: input.facultyId,
        buildingId: input.buildingId ?? null,
        roomId: input.roomId ?? null,
        calendarEntryId: input.calendarEntryId ?? null,
        grantedById: actor.id,
        reason: trimmedReason,
      },
      include: {
        faculty: { select: { id: true, code: true, name: true } },
        building: { select: { id: true, code: true, name: true } },
        room: { select: { id: true, code: true, name: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "CALENDAR_DEROGATION_GRANTED",
        entityType: "CalendarDerogation",
        entityId: derogation.id,
        details: {
          date: input.date,
          facultyId: input.facultyId,
          buildingId: input.buildingId ?? null,
          roomId: input.roomId ?? null,
          reason: trimmedReason,
        },
      },
    });

    return derogation;
  });

  emitPatrexEvent({ type: "calendar.updated", roomId: input.roomId ?? undefined });
  return { ok: true as const, status: 201, derogation: created };
}

/**
 * M4 / CA-01 / RG-11 Public anonymous occupancy view for Student A1 and unauthenticated visitors.
 * Contains zero PII (no requester names, emails, IDs, or private descriptions).
 */
export async function getPublicOccupancyCalendar(params: {
  from: Date;
  to: Date;
  facultyId?: string;
  buildingId?: string;
  roomId?: string;
  ownerScope?: OwnerScope;
  semesterId?: string;
}) {
  const roomWhere = {
    status: { not: "INACTIVE" as const },
    ...(params.facultyId ? { facultyId: params.facultyId } : {}),
    ...(params.buildingId ? { buildingId: params.buildingId } : {}),
    ...(params.roomId ? { id: params.roomId } : {}),
    ...(params.ownerScope ? { ownerScope: params.ownerScope } : {}),
  };

  const fromStr = getAlgiersDateParts(params.from).dateStr;
  const toStr = getAlgiersDateParts(params.to).dateStr;

  const [rooms, timetableGrid, allSemesters, sysSettings] = await Promise.all([
    prisma.room.findMany({
      where: roomWhere,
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
        faculty: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
        building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
        normalCapacity: true,
        examCapacity: true,
        wheelchairAccess: true,
        status: true,
      },
      orderBy: [{ code: "asc" }],
    }),
    getTimetableGridConfig(),
    prisma.academicSemester.findMany({
      where: { status: { in: [SemesterStatus.PUBLISHED, SemesterStatus.ARCHIVED] } },
      orderBy: [{ startDate: "desc" }],
    }),
    prisma.systemSettings.findUnique({ where: { id: 1 } }),
  ]);

  const nowStr = getAlgiersDateParts(await getCampusNow()).dateStr;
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
    (params.semesterId ? semesters.find((s) => s.id === params.semesterId) : undefined) ??
    semesters.find(
      (s) => s.status === "PUBLISHED" && s.startDate <= nowStr && s.endDate >= nowStr
    ) ??
    semesters.find((s) => s.status === "PUBLISHED") ??
    semesters[0] ??
    null;

  const roomIds = rooms.map((r) => r.id);
  const buildingIds = [...new Set(rooms.map((r) => r.buildingId))];

  const [bookings, maintenanceBlocks, holidays, buildingSchedules, scheduleExceptions, derogations] =
    await Promise.all([
      roomIds.length > 0
        ? prisma.reservation.findMany({
            where: {
              roomId: { in: roomIds },
              status: "CONFIRMED",
              startTime: { lt: params.to },
              endTime: { gt: params.from },
            },
            select: {
              id: true,
              roomId: true,
              startTime: true,
              endTime: true,
              usageType: true,
              isEmd: true,
              sourceSystem: true,
              usageStatus: true,
            },
            orderBy: { startTime: "asc" },
          })
        : Promise.resolve([]),
      roomIds.length > 0
        ? prisma.maintenanceTicket.findMany({
            where: {
              roomId: { in: roomIds },
              isBlocking: true,
              status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
              scheduledStart: { lt: params.to },
              scheduledEnd: { gt: params.from },
            },
            select: {
              id: true,
              roomId: true,
              scheduledStart: true,
              scheduledEnd: true,
              urgency: true,
              status: true,
            },
          })
        : Promise.resolve([]),
      prisma.academicCalendarEntry.findMany({
        where: {
          startDate: { lte: toStr },
          endDate: { gte: fromStr },
        },
        select: {
          id: true,
          title: true,
          titleEn: true,
          titleAr: true,
          type: true,
          startDate: true,
          endDate: true,
          facultyId: true,
        },
        orderBy: { startDate: "asc" },
      }),
      buildingIds.length > 0
        ? prisma.buildingOpeningSchedule.findMany({
            where: { buildingId: { in: buildingIds } },
          })
        : Promise.resolve([]),
      prisma.roomScheduleException.findMany({
        where: { date: { gte: fromStr, lte: toStr } },
      }),
      prisma.calendarDerogation.findMany({
        where: { date: { gte: fromStr, lte: toStr } },
      }),
    ]);

  // Filter academic timetable sessions (REGULAR_CLASS) strictly within activeSemester dates
  const semesterFilteredBookings = bookings.filter((b) => {
    if (b.usageType !== "REGULAR_CLASS" || !activeSemester) return true;
    const dk = getAlgiersDateParts(b.startTime).dateStr;
    return dk >= activeSemester.startDate && dk <= activeSemester.endDate;
  });

  return {
    timezone: CAMPUS_TIMEZONE,
    anonymous: true,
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
    derogations,
    rooms,
    events: semesterFilteredBookings.map((b) => ({
      id: b.id,
      kind: "OCCUPIED_SLOT" as const,
      roomId: b.roomId,
      startTime: b.startTime,
      endTime: b.endTime,
      usageType: b.usageType,
      isEmd: b.isEmd,
      sourceSystem: b.sourceSystem,
      usageStatus: b.usageStatus,
    })),
    maintenanceBlocks: maintenanceBlocks.map((m) => ({
      id: m.id,
      kind: "MAINTENANCE_BLOCK" as const,
      roomId: m.roomId,
      startTime: m.scheduledStart,
      endTime: m.scheduledEnd,
      urgency: m.urgency,
      status: m.status,
    })),
    academicCalendar: holidays,
  };
}
