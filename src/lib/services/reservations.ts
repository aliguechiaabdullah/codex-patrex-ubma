import crypto from "node:crypto";
import {
  Prisma,
  ReservationStatus,
  RoomType,
  UsageDeclarationSource,
  UsageDeclarationStatus,
  UsageType,
  UserRole,
} from "@prisma/client";
import { prisma } from "../prisma";
import {
  canActAsResolvedRoomManager,
  canArbitrateReservation,
  canCancelReservation,
  canRequestUsageType,
  type SessionUser,
} from "../permissions";
import { getCampusNow } from "../clock";
import { createNotification } from "../notifications";
import { emitPatrexEvent } from "../events";
import { rankRoomsByCapacityFit } from "./rooms";
import {
  addDaysToDateStr,
  checkAcademicCalendarAndRamadan,
  checkBuildingOpeningWindow,
  getAlgiersDateParts,
  parseAlgiersDateTime,
} from "./calendar";
import { resolveEffectiveRoomManager } from "./allocations";
import { getTimetableGridConfig, validateAcademicTimetableInterval } from "./timetable-slots";
import {
  canAccessOrBookRoom,
  logSecurityAudit,
  resolveUserScope,
  scopedRoomWhere,
} from "../policy";

export const CAMPUS_TIMEZONE = "Africa/Algiers";

export interface AlternativeSlot {
  kind: "OTHER_ROOM" | "OTHER_TIME";
  roomId: string;
  roomCode: string;
  roomName: string;
  roomNameEn: string;
  roomNameAr: string;
  buildingName: string;
  normalCapacity: number;
  maxCapacity: number;
  examCapacity: number;
  wheelchairAccess: boolean;
  startTime: string;
  endTime: string;
}

export interface CreateReservationInput {
  roomId: string;
  startTime: Date;
  endTime: Date;
  purpose: string;
  usageType: UsageType;
  isEmd?: boolean;
  headcount: number;
  requiredEquipment: string[];
  wheelchairAccessRequired?: boolean;
  sourceSystem?: "WEB" | "R2" | "R6";
  idempotencyKey?: string;
}

export interface ServiceResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  ruleId?: string;
  code?: string;
  messageKey?: string;
  message?: string;
  alternatives?: AlternativeSlot[];
  conflictingReservation?: {
    id: string;
    referenceCode: string;
    usageType: UsageType;
    startTime: Date;
    endTime: Date;
  };
}

export function getTimeInZoneHHMM(date: Date, tz = CAMPUS_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const h = parts.find((p) => p.type === "hour")?.value ?? "00";
  const m = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${h === "24" ? "00" : h}:${m}`;
}

export function getDateKeyInZone(date: Date, tz = CAMPUS_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return `${y}-${m}-${d}`;
}

/**
 * RG-06 Room Type Compatibility Matrix:
 * - SPORTS_SPACE: EVENT, FREE_USE, EXTERNAL_RENTAL only (no REGULAR_CLASS, EXAM, DEFENSE, MEETING)
 * - MEETING_ROOM: MEETING, DEFENSE, EVENT, EXTERNAL_RENTAL only (no REGULAR_CLASS or EXAM)
 * - VIDEOCONFERENCE: MEETING, DEFENSE, EVENT, REGULAR_CLASS, EXTERNAL_RENTAL (no EXAM)
 * - AMPHITHEATER, TD_TP, TEACHING_LAB: full academic & institutional usage
 */
export function isRoomTypeCompatible(
  roomType: RoomType,
  usageType: UsageType
): { ok: boolean; reason?: string } {
  const disallowed: Record<RoomType, UsageType[]> = {
    SPORTS_SPACE: ["REGULAR_CLASS", "EXAM", "DEFENSE", "MEETING"],
    MEETING_ROOM: ["REGULAR_CLASS", "EXAM", "FREE_USE"],
    VIDEOCONFERENCE: ["EXAM", "FREE_USE"],
    AMPHITHEATER: [],
    TD_TP: [],
    TEACHING_LAB: [],
  };

  if (disallowed[roomType]?.includes(usageType)) {
    return {
      ok: false,
      reason: `RG-06: Room type ${roomType} is incompatible with usage type ${usageType}.`,
    };
  }
  return { ok: true };
}

export async function getSystemSettings() {
  const existing = await prisma.systemSettings.findUnique({ where: { id: 1 } });
  if (existing) return existing;

  return prisma.systemSettings.create({
    data: {
      id: 1,
      priorityOrder: ["REGULAR_CLASS", "EXAM", "DEFENSE", "EVENT", "MEETING", "EXTERNAL_RENTAL"],
      examPriorityOrder: ["EXAM", "REGULAR_CLASS", "DEFENSE", "EVENT", "MEETING", "EXTERNAL_RENTAL"],
      autoApproveUsageTypes: [],
      openingHour: "07:30",
      closingHour: "18:30",
      closedDays: [5, 6],
      enforceOpeningHours: true,
      minLeadHours: 24,
      maxLeadDays: 90,
      reminderHours: 48,
      slaUrgentHours: 24,
      slaImportantHours: 72,
      slaNormalHours: 168,
      underusedThresholdPercent: 30,
      demoClockOffsetHours: 0,
    },
  });
}

export function generateReferenceCode(prefix = "RES"): string {
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${rand}`;
}

async function notifyResolvedManagerForRequest(params: {
  manager: Awaited<ReturnType<typeof resolveEffectiveRoomManager>>;
  roomCode: string;
  referenceCode: string;
  reservationId: string;
  type: "RESERVATION_REQUESTED" | "ARBITRATION_REQUIRED";
  existingRef?: string;
  arbitrationScope?: string;
}) {
  let targetUserIds: string[] = [];

  if (params.arbitrationScope === "N2_CROSS_DEPT" && params.manager.facultyId) {
    const n2Users = await prisma.user.findMany({
      where: {
        role: "FACULTY",
        unit: { facultyId: params.manager.facultyId },
        isActive: true,
      },
      select: { id: true },
    });
    targetUserIds = n2Users.map((u) => u.id);
  } else if (params.manager.kind === "RECTORATE") {
    const rectUsers = await prisma.user.findMany({
      where: { role: "RECTORATE", isActive: true },
      select: { id: true },
    });
    targetUserIds = rectUsers.map((u) => u.id);
  } else if (params.manager.kind === "DEPT_HEAD" && params.manager.unitId) {
    const heads = await prisma.user.findMany({
      where: { role: "DEPT_HEAD", unitId: params.manager.unitId, isActive: true },
      select: { id: true },
    });
    targetUserIds = heads.map((u) => u.id);
  } else if (params.manager.facultyId) {
    const roomMgrs = await prisma.user.findMany({
      where: {
        role: "FACULTY_ROOM_MANAGER",
        unit: { facultyId: params.manager.facultyId },
        isActive: true,
      },
      select: { id: true },
    });
    targetUserIds = roomMgrs.map((u) => u.id);
  }

  await Promise.all(
    targetUserIds.map((uid) =>
      createNotification({
        userId: uid,
        type: params.type,
        titleFr:
          params.type === "ARBITRATION_REQUIRED"
            ? `Arbitrage requis — ${params.roomCode}`
            : `Nouvelle demande — ${params.roomCode} (${params.referenceCode})`,
        titleEn:
          params.type === "ARBITRATION_REQUIRED"
            ? `Arbitration required — ${params.roomCode}`
            : `New booking request — ${params.roomCode} (${params.referenceCode})`,
        titleAr:
          params.type === "ARBITRATION_REQUIRED"
            ? `مطلوب تحكيم — ${params.roomCode}`
            : `طلب حجز جديد — ${params.roomCode} (${params.referenceCode})`,
        bodyFr:
          params.type === "ARBITRATION_REQUIRED"
            ? `La demande ${params.referenceCode} entre en conflit prioritaire avec ${params.existingRef}.`
            : `Une demande de réservation pour ${params.roomCode} attend votre décision.`,
        bodyEn:
          params.type === "ARBITRATION_REQUIRED"
            ? `Request ${params.referenceCode} triggers priority arbitration against ${params.existingRef}.`
            : `A booking request for ${params.roomCode} is awaiting your decision.`,
        bodyAr:
          params.type === "ARBITRATION_REQUIRED"
            ? `الطلب ${params.referenceCode} يطلق مسار التحكيم مقابل الحجز ${params.existingRef}.`
            : `طلب حجز للقاعة ${params.roomCode} بانتظار قراركم.`,
        linkUrl: params.type === "ARBITRATION_REQUIRED" ? `/arbitration` : `/approvals`,
      })
    )
  );
}

/**
 * Finds up to 3 compatible alternative rooms/slots (respecting capacity, examCapacity,
 * PMR accessibility, room type compatibility, opening hours, holidays, and blocking maintenance).
 */
export async function findCompatibleAlternatives(params: {
  tx?: Prisma.TransactionClient;
  user?: SessionUser;
  excludedRoomId: string;
  startTime: Date;
  endTime: Date;
  headcount: number;
  requiredEquipment: string[];
  usageType?: UsageType;
  isEmd?: boolean;
  wheelchairAccess?: boolean;
  requesterRole: UserRole;
  limit?: number;
}): Promise<AlternativeSlot[]> {
  const db = params.tx ?? prisma;
  const limit = Math.min(params.limit ?? 3, 5);
  const alternatives: AlternativeSlot[] = [];
  const isExam = params.isEmd || params.usageType === "EXAM";
  const scope = params.user ? await resolveUserScope(params.user) : null;
  const scopeWhere = scope ? scopedRoomWhere(scope, { usageType: params.usageType }) : {};

  const candidateRooms = await db.room.findMany({
    where: {
      AND: [
        scopeWhere,
        {
          id: { not: params.excludedRoomId },
          status: "AVAILABLE",
          ...(isExam
            ? { examCapacity: { gte: params.headcount } }
            : { maxCapacity: { gte: params.headcount } }),
          ...(params.wheelchairAccess ? { wheelchairAccess: true } : {}),
        },
      ],
    },
    include: {
      building: { select: { name: true } },
    },
  });

  const compatFiltered: typeof candidateRooms = [];
  for (const r of candidateRooms) {
    if (params.usageType && !isRoomTypeCompatible(r.type, params.usageType).ok) {
      continue;
    }
    if (!params.requiredEquipment.every((eq) => r.facilities.includes(eq))) {
      continue;
    }
    if (scope) {
      const check = await canAccessOrBookRoom(scope, r, {
        usageType: params.usageType,
        startTime: params.startTime,
        endTime: params.endTime,
      });
      if (!check.allowed) continue;
    }
    compatFiltered.push(r);
  }

  const matchingRooms = rankRoomsByCapacityFit(compatFiltered, params.headcount);

  for (const room of matchingRooms) {
    if (alternatives.length >= limit) break;

    const openingOk = await checkBuildingOpeningWindow({
      buildingId: room.buildingId,
      roomId: room.id,
      facultyId: room.facultyId,
      start: params.startTime,
      end: params.endTime,
    });
    if (!openingOk.ok) continue;

    const [busyBooking, busyMaint] = await Promise.all([
      db.reservation.findFirst({
        where: {
          roomId: room.id,
          status: "CONFIRMED",
          startTime: { lt: params.endTime },
          endTime: { gt: params.startTime },
        },
        select: { id: true },
      }),
      db.maintenanceTicket.findFirst({
        where: {
          roomId: room.id,
          isBlocking: true,
          status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
          scheduledStart: { lt: params.endTime },
          scheduledEnd: { gt: params.startTime },
        },
        select: { id: true },
      }),
    ]);

    if (!busyBooking && !busyMaint) {
      alternatives.push({
        kind: "OTHER_ROOM",
        roomId: room.id,
        roomCode: room.code,
        roomName: room.name,
        roomNameEn: room.nameEn,
        roomNameAr: room.nameAr,
        buildingName: room.building.name,
        normalCapacity: room.normalCapacity,
        maxCapacity: room.maxCapacity,
        examCapacity: room.examCapacity,
        wheelchairAccess: room.wheelchairAccess,
        startTime: params.startTime.toISOString(),
        endTime: params.endTime.toISOString(),
      });
    }
  }

  if (alternatives.length < limit) {
    const targetRoom = await db.room.findUnique({
      where: { id: params.excludedRoomId },
      include: { building: { select: { name: true } } },
    });

    if (
      targetRoom &&
      targetRoom.status === "AVAILABLE" &&
      (!params.wheelchairAccess || targetRoom.wheelchairAccess)
    ) {
      const durationMs = params.endTime.getTime() - params.startTime.getTime();
      const baseDateStr = getAlgiersDateParts(params.startTime).dateStr;
      const { teachingSlots } = await getTimetableGridConfig();
      const candidateStarts = teachingSlots.map((s) => s.startTime);

      for (const dayOffset of [0, 1]) {
        if (alternatives.length >= limit) break;
        const dayKey = addDaysToDateStr(baseDateStr, dayOffset);

        for (const hhmm of candidateStarts) {
          if (alternatives.length >= limit) break;
          const candStart = parseAlgiersDateTime(dayKey, hhmm);
          const candEnd = new Date(candStart.getTime() + durationMs);
          if (candStart.getTime() === params.startTime.getTime()) continue;

          const openingOk = await checkBuildingOpeningWindow({
            buildingId: targetRoom.buildingId,
            roomId: targetRoom.id,
            facultyId: targetRoom.facultyId,
            start: candStart,
            end: candEnd,
          });
          if (!openingOk.ok) continue;

          const calOk = await checkAcademicCalendarAndRamadan({
            facultyId: targetRoom.facultyId,
            buildingId: targetRoom.buildingId,
            roomId: targetRoom.id,
            unitId: targetRoom.responsibleUnitId,
            start: candStart,
            end: candEnd,
          });
          if (!calOk.ok) continue;

          const [busyBooking, busyMaint] = await Promise.all([
            db.reservation.findFirst({
              where: {
                roomId: targetRoom.id,
                status: "CONFIRMED",
                startTime: { lt: candEnd },
                endTime: { gt: candStart },
              },
              select: { id: true },
            }),
            db.maintenanceTicket.findFirst({
              where: {
                roomId: targetRoom.id,
                isBlocking: true,
                status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
                scheduledStart: { lt: candEnd },
                scheduledEnd: { gt: candStart },
              },
              select: { id: true },
            }),
          ]);

          if (!busyBooking && !busyMaint) {
            alternatives.push({
              kind: "OTHER_TIME",
              roomId: targetRoom.id,
              roomCode: targetRoom.code,
              roomName: targetRoom.name,
              roomNameEn: targetRoom.nameEn,
              roomNameAr: targetRoom.nameAr,
              buildingName: targetRoom.building.name,
              normalCapacity: targetRoom.normalCapacity,
              maxCapacity: targetRoom.maxCapacity,
              examCapacity: targetRoom.examCapacity,
              wheelchairAccess: targetRoom.wheelchairAccess,
              startTime: candStart.toISOString(),
              endTime: candEnd.toISOString(),
            });
          }
        }
      }
    }
  }

  return alternatives.slice(0, limit);
}

/**
 * Unified Booking Engine implementing RG-02 through RG-10.
 */
export async function createReservation(
  user: SessionUser,
  input: CreateReservationInput,
  options?: { isApiClient?: boolean; autoConfirmR2?: boolean }
): Promise<ServiceResult<{ reservation: unknown; arbitrationTriggered: boolean }>> {
  // Idempotency replay cache (AP-03) — strictly scoped to requesterId
  if (input.idempotencyKey) {
    const existingIdem = await prisma.reservation.findFirst({
      where: {
        idempotencyKey: input.idempotencyKey,
        requesterId: user.id,
      },
      include: {
        room: true,
        requester: { select: { id: true, fullName: true, email: true } },
      },
    });
    if (existingIdem) {
      return {
        ok: true,
        status: 200,
        data: {
          reservation: existingIdem,
          arbitrationTriggered: existingIdem.arbitrationRequired,
        },
      };
    }
  }

  if (
    !(input.startTime instanceof Date) ||
    !(input.endTime instanceof Date) ||
    Number.isNaN(input.startTime.getTime()) ||
    Number.isNaN(input.endTime.getTime()) ||
    input.endTime <= input.startTime
  ) {
    return {
      ok: false,
      status: 400,
      ruleId: "RG-05",
      code: "INVALID_TIME_RANGE",
      messageKey: "errors.invalidTimeRange",
      message: "Invalid time range: endTime must be after startTime.",
    };
  }

  const [settings, campusNow] = await Promise.all([getSystemSettings(), getCampusNow()]);

  // RG-10: Manual/non-API bookings must honor 24h..90d lead time (only trusted R2/R6 API clients exempt)
  if (!options?.isApiClient) {
    const minLeadMs = (settings.minLeadHours ?? 24) * 3600 * 1000;
    const maxLeadMs = (settings.maxLeadDays ?? 90) * 86400 * 1000;
    const leadMs = input.startTime.getTime() - campusNow.getTime();
    if (leadMs < minLeadMs) {
      return {
        ok: false,
        status: 400,
        ruleId: "RG-10",
        code: "LEAD_TIME_TOO_SHORT",
        messageKey: "errors.leadTimeTooShort",
        message: `RG-10: Reservations must be submitted at least ${settings.minLeadHours}h in advance.`,
      };
    }
    if (leadMs > maxLeadMs) {
      return {
        ok: false,
        status: 400,
        ruleId: "RG-10",
        code: "LEAD_TIME_TOO_FAR",
        messageKey: "errors.leadTimeTooFar",
        message: `RG-10: Reservations cannot exceed ${settings.maxLeadDays} days ahead.`,
      };
    }
  }

  try {
    const txResult = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.roomId}))`;

      const room = await tx.room.findUnique({
        where: { id: input.roomId },
        include: { responsibleUnit: true, building: true },
      });
      if (!room) {
        return { ok: false, status: 404, code: "ROOM_NOT_FOUND", messageKey: "errors.roomNotFound" };
      }
      if (room.status === "INACTIVE") {
        return {
          ok: false,
          status: 400,
          ruleId: "RG-06",
          code: "ROOM_INACTIVE",
          messageKey: "errors.roomInactive",
        };
      }

      // RG-09: Role eligibility (STUDENT A1 always blocked; maintenance roles blocked)
      const rolePerm = canRequestUsageType(user, input.usageType, room, {
        isApiClient: options?.isApiClient,
      });
      if (!rolePerm.allowed) {
        return {
          ok: false,
          status: 403,
          ruleId: "RG-09",
          code: rolePerm.code || "FORBIDDEN_USAGE_TYPE",
          messageKey: rolePerm.reasonKey || "errors.forbidden",
          message: `RG-09: Role ${user.role} is not allowed to place this booking.`,
        };
      }

      // Central Least-Privilege Scope Check (Teacher dept / shared slot / configurable exceptions)
      const scope = await resolveUserScope(user);
      const roomScopeCheck = await canAccessOrBookRoom(scope, room, {
        usageType: input.usageType,
        startTime: input.startTime,
        endTime: input.endTime,
        isApiClient: options?.isApiClient,
        systemCode:
          input.sourceSystem === "R6" ? "R6" : input.sourceSystem === "R2" ? "R2" : undefined,
      });
      if (!roomScopeCheck.allowed) {
        return {
          ok: false,
          status: 404,
          code: "ROOM_NOT_FOUND",
          messageKey: "errors.roomNotFound",
          message: "Room not found.",
        };
      }

      // RG-05: Building & room opening schedule (Sun-Thu 07:30-18:30 default, Fri/Sat closed)
      const openingCheck = await checkBuildingOpeningWindow({
        buildingId: room.buildingId,
        roomId: room.id,
        facultyId: room.facultyId,
        start: input.startTime,
        end: input.endTime,
      });
      if (!openingCheck.ok) {
        return {
          ok: false,
          status: 400,
          ruleId: "RG-05",
          code: openingCheck.code || "OUTSIDE_OPENING_HOURS",
          messageKey: "errors.outsideOpeningHours",
          message: openingCheck.reason,
        };
      }

      // RG-02 + RG-03: Published semester assignment & shared amphi slot boundary validation
      const resolvedManager = await resolveEffectiveRoomManager({
        roomId: room.id,
        facultyId: room.facultyId,
        ownerScope: room.ownerScope,
        responsibleUnitId: room.responsibleUnitId,
        start: input.startTime,
        end: input.endTime,
        isApiClient: options?.isApiClient,
        systemCode:
          input.sourceSystem === "R6" ? "R6" : input.sourceSystem === "R2" ? "R2" : undefined,
      });
      if (!resolvedManager.ok) {
        return {
          ok: false,
          status: 409,
          ruleId: resolvedManager.ruleId || "RG-02",
          code: resolvedManager.code || "ALLOCATION_RULE_VIOLATION",
          message: resolvedManager.reason,
        };
      }

      // RG-04: Holidays, vacations, N2 derogations, exam period flag & Ramadan EDT
      const calendarCheck = await checkAcademicCalendarAndRamadan({
        facultyId: room.facultyId,
        buildingId: room.buildingId,
        roomId: room.id,
        unitId: resolvedManager.unitId,
        start: input.startTime,
        end: input.endTime,
      });
      if (!calendarCheck.ok) {
        return {
          ok: false,
          status: 400,
          ruleId: "RG-04",
          code: calendarCheck.code || "ACADEMIC_CALENDAR_BLOCKED",
          message: calendarCheck.reason,
        };
      }

      // RG-06: Room type compatibility
      const typeCompat = isRoomTypeCompatible(room.type, input.usageType);
      if (!typeCompat.ok) {
        return {
          ok: false,
          status: 400,
          ruleId: "RG-06",
          code: "INCOMPATIBLE_ROOM_TYPE",
          message: typeCompat.reason,
        };
      }

      // RG-TIMETABLE-BREAK & RG-TIMETABLE-GRID: Academic timetable sessions (REGULAR_CLASS only)
      if (input.usageType === "REGULAR_CLASS") {
        const slotStartParts = getAlgiersDateParts(input.startTime);
        const slotEndParts = getAlgiersDateParts(input.endTime);
        const gridCheck = await validateAcademicTimetableInterval({
          startTime: slotStartParts.timeStr,
          endTime: slotEndParts.timeStr,
          mode: "SINGLE_CLASS",
        });
        if (!gridCheck.ok) {
          return {
            ok: false,
            status: 400,
            ruleId: gridCheck.ruleId,
            code: gridCheck.code,
            message: gridCheck.reason,
          };
        }
      }

      // RG-06 / RG-07: Headcount & Exam / EMD capacity check
      const isExamBooking = Boolean(input.isEmd || input.usageType === "EXAM");
      if (isExamBooking) {
        if (input.headcount < 1 || input.headcount > room.examCapacity) {
          return {
            ok: false,
            status: 400,
            ruleId: "RG-07",
            code: "EXAM_CAPACITY_EXCEEDED",
            messageKey: "errors.examCapacityExceeded",
            message: `RG-07: Exam/EMD headcount (${input.headcount}) exceeds exam capacity (${room.examCapacity}) for ${room.code}.`,
          };
        }
      } else if (input.headcount < 1 || input.headcount > room.maxCapacity) {
        return {
          ok: false,
          status: 400,
          ruleId: "RG-06",
          code: "CAPACITY_EXCEEDED",
          messageKey: "errors.capacityExceeded",
          message: `RG-06: Headcount (${input.headcount}) exceeds max capacity (${room.maxCapacity}).`,
        };
      }

      if (input.wheelchairAccessRequired && !room.wheelchairAccess) {
        return {
          ok: false,
          status: 400,
          ruleId: "RG-06",
          code: "PMR_ACCESS_REQUIRED",
          message: `RG-06: Room ${room.code} does not have wheelchair accessibility.`,
        };
      }

      // RG-06: Required equipment check
      const missingEquip = input.requiredEquipment.filter(
        (eq) => !room.facilities.includes(eq)
      );
      if (missingEquip.length > 0) {
        return {
          ok: false,
          status: 400,
          ruleId: "RG-06",
          code: "MISSING_EQUIPMENT",
          messageKey: "errors.missingEquipment",
          message: `RG-06: Missing equipment: ${missingEquip.join(", ")}`,
        };
      }

      // RG-06 + RG-14: Blocking maintenance check
      const maintenanceOverlap = await tx.maintenanceTicket.findFirst({
        where: {
          roomId: room.id,
          isBlocking: true,
          status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
          scheduledStart: { lt: input.endTime },
          scheduledEnd: { gt: input.startTime },
        },
      });
      if (maintenanceOverlap) {
        const alternatives = await findCompatibleAlternatives({
          tx,
          user,
          excludedRoomId: room.id,
          startTime: input.startTime,
          endTime: input.endTime,
          headcount: input.headcount,
          requiredEquipment: input.requiredEquipment,
          usageType: input.usageType,
          isEmd: isExamBooking,
          wheelchairAccess: input.wheelchairAccessRequired,
          requesterRole: user.role,
          limit: 3,
        });
        return {
          ok: false,
          status: 409,
          ruleId: "RG-06",
          code: "MAINTENANCE_OVERLAP",
          messageKey: "errors.maintenanceOverlap",
          message: `RG-06/RG-14: Blocking maintenance ${maintenanceOverlap.ticketNumber} covers this slot.`,
          alternatives,
        };
      }

      // RG-06 + RG-08: Overlapping confirmed reservation check & dynamic priority arbitration
      const overlappingConfirmed = await tx.reservation.findFirst({
        where: {
          roomId: room.id,
          status: "CONFIRMED",
          startTime: { lt: input.endTime },
          endTime: { gt: input.startTime },
        },
        include: {
          requester: { select: { id: true, unitId: true, fullName: true, email: true } },
        },
      });

      if (overlappingConfirmed) {
        const order = calendarCheck.isExamPeriod
          ? settings.examPriorityOrder
          : settings.priorityOrder;
        const incomingIdx = order.indexOf(input.usageType);
        const existingIdx = order.indexOf(overlappingConfirmed.usageType);
        const incomingHasHigherPriority =
          incomingIdx !== -1 && (existingIdx === -1 || incomingIdx < existingIdx);

        if (!incomingHasHigherPriority) {
          const alternatives = await findCompatibleAlternatives({
            tx,
            user,
            excludedRoomId: room.id,
            startTime: input.startTime,
            endTime: input.endTime,
            headcount: input.headcount,
            requiredEquipment: input.requiredEquipment,
            usageType: input.usageType,
            isEmd: isExamBooking,
            wheelchairAccess: input.wheelchairAccessRequired,
            requesterRole: user.role,
            limit: 3,
          });
          return {
            ok: false,
            status: 409,
            ruleId: "RG-06",
            code: "OVERLAP_CONFLICT",
            messageKey: "errors.overlapConflict",
            message: `RG-06/RG-08: Slot overlaps confirmed reservation ${overlappingConfirmed.referenceCode}.`,
            alternatives,
            conflictingReservation: {
              id: overlappingConfirmed.id,
              referenceCode: overlappingConfirmed.referenceCode,
              usageType: overlappingConfirmed.usageType,
              startTime: overlappingConfirmed.startTime,
              endTime: overlappingConfirmed.endTime,
            },
          };
        }

        // Cross-department conflict -> N2_CROSS_DEPT (Faculty N2 arbitration)
        const isCrossDept =
          room.ownerScope === "FACULTY" &&
          Boolean(overlappingConfirmed.requester.unitId) &&
          Boolean(user.unitId) &&
          overlappingConfirmed.requester.unitId !== user.unitId;

        const arbitrationScope = isCrossDept
          ? "N2_CROSS_DEPT"
          : resolvedManager.kind === "RECTORATE"
            ? "RECTORATE"
            : resolvedManager.kind === "DEPT_HEAD"
              ? "DEPARTMENT"
              : "FACULTY_ROOM_MANAGER";

        const created = await tx.reservation.create({
          data: {
            referenceCode: generateReferenceCode(
              input.sourceSystem && input.sourceSystem !== "WEB" ? input.sourceSystem : "RES"
            ),
            roomId: room.id,
            requesterId: user.id,
            startTime: input.startTime,
            endTime: input.endTime,
            purpose: input.purpose,
            usageType: input.usageType,
            isEmd: isExamBooking,
            headcount: input.headcount,
            requiredEquipment: input.requiredEquipment,
            status: "REQUESTED",
            arbitrationRequired: true,
            arbitrationStatus: "PENDING",
            arbitrationScope,
            arbitrationTargetId: overlappingConfirmed.id,
            sourceSystem: input.sourceSystem || "WEB",
            idempotencyKey: input.idempotencyKey || null,
          },
          include: {
            room: true,
            requester: { select: { id: true, fullName: true, email: true } },
          },
        });

        await tx.reservationHistory.create({
          data: {
            reservationId: created.id,
            actorId: user.id,
            action: "ARBITRATION_REQUESTED",
            toStatus: "REQUESTED",
            note: `RG-08: Higher priority (${input.usageType}${calendarCheck.isExamPeriod ? " / Exam Period" : ""}) conflicts with ${overlappingConfirmed.referenceCode} (${overlappingConfirmed.usageType}). Scope: ${arbitrationScope}.`,
            metadata: {
              targetReservationId: overlappingConfirmed.id,
              arbitrationScope,
              resolvedManagerKind: resolvedManager.kind,
              resolvedUnitId: resolvedManager.unitId,
            },
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            action: "RESERVATION_ARBITRATION_STARTED",
            entityType: "Reservation",
            entityId: created.id,
            details: {
              roomCode: room.code,
              targetReservationId: overlappingConfirmed.id,
              arbitrationScope,
              isExamPeriod: calendarCheck.isExamPeriod,
            },
          },
        });

        return {
          ok: true,
          status: 201,
          data: {
            reservation: created,
            arbitrationTriggered: true,
            notifyExistingOwnerId: overlappingConfirmed.requesterId,
            resolvedManager,
            roomCode: room.code,
            existingRef: overlappingConfirmed.referenceCode,
            arbitrationScope,
          },
        };
      }

      // W4 / AP-03: R2 trusted EDT bookings on published assigned rooms/slots auto-confirm; all manual requests start REQUESTED
      const autoConfirm =
        Boolean(options?.isApiClient && input.sourceSystem === "R2" && resolvedManager.isPublishedAssigned) &&
        options?.autoConfirmR2 !== false;

      const initialStatus: ReservationStatus = autoConfirm ? "CONFIRMED" : "REQUESTED";

      const created = await tx.reservation.create({
        data: {
          referenceCode: generateReferenceCode(
            input.sourceSystem && input.sourceSystem !== "WEB" ? input.sourceSystem : "RES"
          ),
          roomId: room.id,
          requesterId: user.id,
          startTime: input.startTime,
          endTime: input.endTime,
          purpose: input.purpose,
          usageType: input.usageType,
          isEmd: isExamBooking,
          headcount: input.headcount,
          requiredEquipment: input.requiredEquipment,
          status: initialStatus,
          qrToken: autoConfirm ? crypto.randomUUID() : null,
          decidedAt: autoConfirm ? campusNow : null,
          decisionReason: autoConfirm ? "R2 verified EDT published-slot auto-confirmation" : null,
          sourceSystem: input.sourceSystem || "WEB",
          idempotencyKey: input.idempotencyKey || null,
        },
        include: {
          room: true,
          requester: { select: { id: true, fullName: true, email: true } },
        },
      });

      await tx.reservationHistory.create({
        data: {
          reservationId: created.id,
          actorId: user.id,
          action: autoConfirm ? "R2_AUTO_CONFIRMED" : "REQUESTED",
          toStatus: initialStatus,
          note: autoConfirm
            ? `R2 EDT booking auto-confirmed under published assignment (${resolvedManager.unitId})`
            : `Submitted (${input.sourceSystem || "WEB"}) routed to ${resolvedManager.kind}`,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: autoConfirm ? "RESERVATION_CONFIRMED" : "RESERVATION_REQUESTED",
          entityType: "Reservation",
          entityId: created.id,
          details: {
            roomCode: room.code,
            resolvedManagerKind: resolvedManager.kind,
            resolvedUnitId: resolvedManager.unitId,
            usageType: input.usageType,
            isEmd: isExamBooking,
            sourceSystem: input.sourceSystem || "WEB",
          },
        },
      });

      if (input.idempotencyKey) {
        await tx.reservation.update({
          where: { id: created.id },
          data: {
            idempotencyResponse: {
              id: created.id,
              referenceCode: created.referenceCode,
              status: created.status,
            } as Prisma.InputJsonValue,
          },
        });
      }

      return {
        ok: true,
        status: 201,
        data: {
          reservation: created,
          arbitrationTriggered: false,
          resolvedManager,
          roomCode: room.code,
          autoConfirmed: autoConfirm,
        },
      };
    });

    if (!txResult.ok) {
      return txResult as ServiceResult<{ reservation: unknown; arbitrationTriggered: boolean }>;
    }

    const payload = txResult.data as {
      reservation: { id: string; referenceCode: string; roomId: string };
      arbitrationTriggered: boolean;
      notifyExistingOwnerId?: string;
      resolvedManager: Awaited<ReturnType<typeof resolveEffectiveRoomManager>>;
      roomCode: string;
      existingRef?: string;
      arbitrationScope?: string;
      autoConfirmed?: boolean;
    };

    if (payload.arbitrationTriggered) {
      await Promise.all([
        notifyResolvedManagerForRequest({
          manager: payload.resolvedManager,
          roomCode: payload.roomCode,
          referenceCode: payload.reservation.referenceCode,
          reservationId: payload.reservation.id,
          type: "ARBITRATION_REQUIRED",
          existingRef: payload.existingRef,
          arbitrationScope: payload.arbitrationScope,
        }),
        payload.notifyExistingOwnerId
          ? createNotification({
              userId: payload.notifyExistingOwnerId,
              type: "BOOKING_CHALLENGED",
              titleFr: `Conflit prioritaire sur ${payload.existingRef}`,
              titleEn: `Priority conflict on ${payload.existingRef}`,
              titleAr: `تعارض أولوية على الحجز ${payload.existingRef}`,
              bodyFr: `Une demande prioritaire a déclenché un arbitrage sur votre créneau en salle ${payload.roomCode}.`,
              bodyEn: `A higher-priority request triggered arbitration for your slot in room ${payload.roomCode}.`,
              bodyAr: `بدأ طلب ذو أولوية أعلى مسار التحكيم على القاعة ${payload.roomCode}.`,
              linkUrl: "/reservations",
            })
          : Promise.resolve(),
      ]);
    } else if (!payload.autoConfirmed) {
      await notifyResolvedManagerForRequest({
        manager: payload.resolvedManager,
        roomCode: payload.roomCode,
        referenceCode: payload.reservation.referenceCode,
        reservationId: payload.reservation.id,
        type: "RESERVATION_REQUESTED",
      });
    }

    emitPatrexEvent({
      type: "reservation.created",
      roomId: payload.reservation.roomId,
      reservationId: payload.reservation.id,
    });

    return {
      ok: true,
      status: 201,
      data: {
        reservation: payload.reservation,
        arbitrationTriggered: payload.arbitrationTriggered,
      },
    };
  } catch (err) {
    const msg = (err as Error).message || "";
    if (msg.includes("23P01") || msg.includes("reservations_no_overlap_confirmed")) {
      return {
        ok: false,
        status: 409,
        ruleId: "RG-06",
        code: "CONCURRENT_CONFLICT",
        messageKey: "errors.concurrentConflict",
      };
    }
    throw err;
  }
}

export async function decideReservation(params: {
  actor: SessionUser;
  reservationId: string;
  decision: "CONFIRM" | "REFUSE" | "CANCEL";
  reason?: string;
}): Promise<ServiceResult<unknown>> {
  try {
    const campusNow = await getCampusNow();
    const actorScope = await resolveUserScope(params.actor);
    const txResult = await prisma.$transaction(async (tx) => {
      const existing = await tx.reservation.findUnique({
        where: { id: params.reservationId },
        include: { room: true, requester: true },
      });
      if (!existing) {
        return { ok: false, status: 404, code: "NOT_FOUND", message: "Reservation not found" };
      }
      if (
        !actorScope.hasUniversityWideScope &&
        existing.room.ownerScope === "FACULTY" &&
        actorScope.facultyId &&
        existing.room.facultyId !== actorScope.facultyId
      ) {
        await logSecurityAudit({
          actorId: params.actor.id,
          action: "ACCESS_DENIED",
          entityType: "ReservationDecision",
          entityId: existing.id,
          scopeSummary: `${params.actor.role}:${actorScope.facultyId ?? "none"}`,
          reason: "Cross-faculty reservation decision attempt",
        });
        return { ok: false, status: 404, code: "NOT_FOUND", message: "Reservation not found" };
      }

      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${existing.roomId}))`;

      if (params.decision === "CANCEL") {
        if (!canCancelReservation(params.actor, existing)) {
          return { ok: false, status: 403, ruleId: "RG-09", code: "FORBIDDEN", messageKey: "errors.forbidden" };
        }
        const updated = await tx.reservation.update({
          where: { id: existing.id },
          data: {
            status: "CANCELLED",
            decisionReason: params.reason || "Cancelled",
            decidedById: params.actor.id,
            decidedAt: campusNow,
          },
        });
        await tx.reservationHistory.create({
          data: {
            reservationId: existing.id,
            actorId: params.actor.id,
            action: "CANCELLED",
            fromStatus: existing.status,
            toStatus: "CANCELLED",
            note: params.reason || "Cancelled (slot released immediately)",
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: params.actor.id,
            action: "RESERVATION_CANCELLED",
            entityType: "Reservation",
            entityId: existing.id,
            details: { reason: params.reason },
          },
        });
        return { ok: true, status: 200, data: { updated, existing } };
      }

      // RG-03 + RG-09: Resolve effective room manager on this interval and enforce non-self-approval
      const resolvedManager = await resolveEffectiveRoomManager({
        roomId: existing.roomId,
        facultyId: existing.room.facultyId,
        ownerScope: existing.room.ownerScope,
        responsibleUnitId: existing.room.responsibleUnitId,
        start: existing.startTime,
        end: existing.endTime,
      });

      const perm = canActAsResolvedRoomManager(
        params.actor,
        {
          kind: resolvedManager.kind,
          unitId: resolvedManager.unitId,
          facultyId: resolvedManager.facultyId,
        },
        existing.requesterId
      );

      if (!perm.allowed) {
        return {
          ok: false,
          status: 403,
          ruleId: perm.reasonKey === "errors.selfApprovalForbidden" ? "RG-09" : "RG-03",
          code: "FORBIDDEN",
          messageKey: perm.reasonKey || "errors.forbidden",
          message:
            perm.reasonKey === "errors.selfApprovalForbidden"
              ? "RG-09: Self-approval is strictly forbidden."
              : "RG-03: Only the resolved room manager may decide this reservation.",
        };
      }

      if (params.decision === "REFUSE") {
        const updated = await tx.reservation.update({
          where: { id: existing.id },
          data: {
            status: "REFUSED",
            decisionReason: params.reason || "Refused by manager",
            decidedById: params.actor.id,
            decidedAt: campusNow,
          },
        });
        await tx.reservationHistory.create({
          data: {
            reservationId: existing.id,
            actorId: params.actor.id,
            action: "REFUSED",
            fromStatus: existing.status,
            toStatus: "REFUSED",
            note: params.reason || "Refused by manager",
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: params.actor.id,
            action: "RESERVATION_REFUSED",
            entityType: "Reservation",
            entityId: existing.id,
            details: { reason: params.reason },
          },
        });
        return { ok: true, status: 200, data: { updated, existing } };
      }

      // CONFIRM: verify no overlapping blocking maintenance or confirmed booking
      const [maintOverlap, bookingOverlap] = await Promise.all([
        tx.maintenanceTicket.findFirst({
          where: {
            roomId: existing.roomId,
            isBlocking: true,
            status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
            scheduledStart: { lt: existing.endTime },
            scheduledEnd: { gt: existing.startTime },
          },
        }),
        tx.reservation.findFirst({
          where: {
            roomId: existing.roomId,
            id: { not: existing.id },
            status: "CONFIRMED",
            startTime: { lt: existing.endTime },
            endTime: { gt: existing.startTime },
          },
        }),
      ]);

      if (maintOverlap) {
        const alternatives = await findCompatibleAlternatives({
          tx,
          user: params.actor,
          excludedRoomId: existing.roomId,
          startTime: existing.startTime,
          endTime: existing.endTime,
          headcount: existing.headcount,
          requiredEquipment: existing.requiredEquipment,
          usageType: existing.usageType,
          isEmd: existing.isEmd,
          requesterRole: existing.requester.role,
          limit: 3,
        });
        return {
          ok: false,
          status: 409,
          ruleId: "RG-06",
          code: "MAINTENANCE_OVERLAP",
          messageKey: "errors.maintenanceOverlap",
          alternatives,
        };
      }

      if (bookingOverlap) {
        const alternatives = await findCompatibleAlternatives({
          tx,
          user: params.actor,
          excludedRoomId: existing.roomId,
          startTime: existing.startTime,
          endTime: existing.endTime,
          headcount: existing.headcount,
          requiredEquipment: existing.requiredEquipment,
          usageType: existing.usageType,
          isEmd: existing.isEmd,
          requesterRole: existing.requester.role,
          limit: 3,
        });
        return {
          ok: false,
          status: 409,
          ruleId: "RG-06",
          code: "OVERLAP_CONFLICT",
          messageKey: "errors.overlapConflict",
          alternatives,
        };
      }

      const updated = await tx.reservation.update({
        where: { id: existing.id },
        data: {
          status: "CONFIRMED",
          qrToken: existing.qrToken || crypto.randomUUID(),
          decisionReason: params.reason || "Confirmed by manager",
          decidedById: params.actor.id,
          decidedAt: campusNow,
        },
      });
      await tx.reservationHistory.create({
        data: {
          reservationId: existing.id,
          actorId: params.actor.id,
          action: "CONFIRMED",
          fromStatus: existing.status,
          toStatus: "CONFIRMED",
          note: params.reason || "Confirmed by manager",
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: params.actor.id,
          action: "RESERVATION_CONFIRMED",
          entityType: "Reservation",
          entityId: existing.id,
          details: { roomCode: existing.room.code, reason: params.reason },
        },
      });

      return { ok: true, status: 200, data: { updated, existing } };
    });

    if (!txResult.ok) return txResult;
    const { updated, existing } = txResult.data as {
      updated: { id: string; status: ReservationStatus; roomId: string; referenceCode: string };
      existing: { requesterId: string; room: { code: string } };
    };

    const statusLabelFr =
      updated.status === "CONFIRMED"
        ? "confirmée"
        : updated.status === "REFUSED"
          ? "refusée"
          : "annulée";
    const statusLabelEn = updated.status.toLowerCase();
    const statusLabelAr =
      updated.status === "CONFIRMED"
        ? "مؤكد"
        : updated.status === "REFUSED"
          ? "مرفوض"
          : "ملغى";

    await createNotification({
      userId: existing.requesterId,
      type: `RESERVATION_${updated.status}`,
      titleFr: `Réservation ${updated.referenceCode} ${statusLabelFr}`,
      titleEn: `Reservation ${updated.referenceCode} ${statusLabelEn}`,
      titleAr: `الحجز ${updated.referenceCode} ${statusLabelAr}`,
      bodyFr: `Votre réservation pour ${existing.room.code} est maintenant : ${statusLabelFr}.${params.reason ? ` Motif : ${params.reason}` : ""}`,
      bodyEn: `Your booking for ${existing.room.code} is now ${statusLabelEn}.${params.reason ? ` Reason: ${params.reason}` : ""}`,
      bodyAr: `أصبحت حالة حجزك للقاعة ${existing.room.code}: ${statusLabelAr}.${params.reason ? ` السبب: ${params.reason}` : ""}`,
      linkUrl: `/reservations/${updated.id}`,
    });

    emitPatrexEvent({
      type: "reservation.updated",
      roomId: updated.roomId,
      reservationId: updated.id,
    });

    return { ok: true, status: 200, data: updated };
  } catch (err) {
    const msg = (err as Error).message || "";
    if (msg.includes("23P01") || msg.includes("reservations_no_overlap_confirmed")) {
      return {
        ok: false,
        status: 409,
        ruleId: "RG-06",
        code: "CONCURRENT_CONFLICT",
        messageKey: "errors.concurrentConflict",
      };
    }
    throw err;
  }
}

export async function resolveArbitration(params: {
  actor: SessionUser;
  challengingReservationId: string;
  decision: "DISPLACE" | "REJECT";
  reason?: string;
}): Promise<ServiceResult<unknown>> {
  const campusNow = await getCampusNow();
  const actorScope = await resolveUserScope(params.actor);
  const txResult = await prisma.$transaction(async (tx) => {
    const challenging = await tx.reservation.findUnique({
      where: { id: params.challengingReservationId },
      include: { room: true, requester: true },
    });
    if (!challenging || !challenging.arbitrationRequired || challenging.arbitrationStatus !== "PENDING") {
      return { ok: false, status: 404, code: "ARBITRATION_NOT_FOUND", message: "Pending arbitration not found" };
    }
    if (
      !actorScope.hasUniversityWideScope &&
      challenging.room.ownerScope === "FACULTY" &&
      actorScope.facultyId &&
      challenging.room.facultyId !== actorScope.facultyId
    ) {
      await logSecurityAudit({
        actorId: params.actor.id,
        action: "ACCESS_DENIED",
        entityType: "ReservationArbitration",
        entityId: challenging.id,
        scopeSummary: `${params.actor.role}:${actorScope.facultyId ?? "none"}`,
        reason: "Cross-faculty arbitration access attempt",
      });
      return { ok: false, status: 404, code: "ARBITRATION_NOT_FOUND", message: "Pending arbitration not found" };
    }

    if (
      !canArbitrateReservation(
        params.actor,
        challenging.arbitrationScope,
        challenging.room,
        challenging.requesterId
      )
    ) {
      return { ok: false, status: 403, ruleId: "RG-08", code: "FORBIDDEN", messageKey: "errors.forbidden" };
    }

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${challenging.roomId}))`;

    if (params.decision === "REJECT") {
      const updated = await tx.reservation.update({
        where: { id: challenging.id },
        data: {
          status: "REFUSED",
          arbitrationStatus: "RESOLVED_REJECTED",
          decidedById: params.actor.id,
          decidedAt: campusNow,
          decisionReason: params.reason || "Existing reservation maintained by arbitration",
        },
      });
      await tx.reservationHistory.create({
        data: {
          reservationId: challenging.id,
          actorId: params.actor.id,
          action: "ARBITRATION_REJECTED",
          fromStatus: challenging.status,
          toStatus: "REFUSED",
          note: params.reason || "Existing booking preserved",
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: params.actor.id,
          action: "ARBITRATION_RESOLVED_REJECTED",
          entityType: "Reservation",
          entityId: challenging.id,
          details: { reason: params.reason, scope: challenging.arbitrationScope },
        },
      });
      return {
        ok: true,
        status: 200,
        data: { challenging: updated, displaced: null, roomCode: challenging.room.code },
      };
    }

    const overlappingConfirmed = await tx.reservation.findMany({
      where: {
        roomId: challenging.roomId,
        id: { not: challenging.id },
        status: "CONFIRMED",
        startTime: { lt: challenging.endTime },
        endTime: { gt: challenging.startTime },
      },
      include: { requester: true },
    });

    const displacedList = [];
    for (const target of overlappingConfirmed) {
      const updTarget = await tx.reservation.update({
        where: { id: target.id },
        data: {
          status: "DISPLACED",
          displacedById: challenging.id,
          decidedById: params.actor.id,
          decidedAt: campusNow,
          decisionReason:
            params.reason || `Displaced by priority arbitration (${challenging.referenceCode})`,
        },
      });
      await tx.reservationHistory.create({
        data: {
          reservationId: target.id,
          actorId: params.actor.id,
          action: "DISPLACED_BY_ARBITRATION",
          fromStatus: "CONFIRMED",
          toStatus: "DISPLACED",
          note: `Displaced in favor of ${challenging.referenceCode} (${challenging.usageType})`,
          metadata: { displacedById: challenging.id },
        },
      });
      displacedList.push({
        updated: updTarget,
        requesterId: target.requesterId,
        ref: target.referenceCode,
      });
    }

    const confirmed = await tx.reservation.update({
      where: { id: challenging.id },
      data: {
        status: "CONFIRMED",
        arbitrationStatus: "RESOLVED_DISPLACED",
        qrToken: challenging.qrToken || crypto.randomUUID(),
        decidedById: params.actor.id,
        decidedAt: campusNow,
        decisionReason: params.reason || "Approved via priority arbitration",
      },
    });

    await tx.reservationHistory.create({
      data: {
        reservationId: challenging.id,
        actorId: params.actor.id,
        action: "ARBITRATION_DISPLACEMENT_APPROVED",
        fromStatus: challenging.status,
        toStatus: "CONFIRMED",
        note: params.reason || "Priority displacement approved",
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: params.actor.id,
        action: "ARBITRATION_RESOLVED_DISPLACED",
        entityType: "Reservation",
        entityId: challenging.id,
        details: {
          displacedIds: displacedList.map((d) => d.updated.id),
          reason: params.reason,
          scope: challenging.arbitrationScope,
        },
      },
    });

    return {
      ok: true,
      status: 200,
      data: {
        challenging: confirmed,
        displaced: displacedList,
        roomCode: challenging.room.code,
      },
    };
  });

  if (!txResult.ok) return txResult;

  const resData = txResult.data as {
    challenging: {
      id: string;
      requesterId: string;
      referenceCode: string;
      roomId: string;
      status: ReservationStatus;
    };
    displaced: Array<{ updated: { id: string }; requesterId: string; ref: string }> | null;
    roomCode: string;
  };

  if (resData.displaced) {
    for (const d of resData.displaced) {
      await createNotification({
        userId: d.requesterId,
        type: "RESERVATION_DISPLACED",
        titleFr: `Réservation ${d.ref} déplacée par arbitrage`,
        titleEn: `Reservation ${d.ref} displaced by arbitration`,
        titleAr: `تم إحلال الحجز ${d.ref} بقرار تحكيمي`,
        bodyFr: `Votre réservation en salle ${resData.roomCode} a été déplacée suite à une demande prioritaire (${resData.challenging.referenceCode}). Veuillez choisir un autre créneau ou salle.`,
        bodyEn: `Your booking in room ${resData.roomCode} was displaced by a higher-priority request (${resData.challenging.referenceCode}). Please book an alternative slot.`,
        bodyAr: `تم إحلال حجزك في القاعة ${resData.roomCode} لصالح طلب ذي أولوية أعلى (${resData.challenging.referenceCode}).`,
        linkUrl: `/reservations/${d.updated.id}`,
      });
    }
  }

  await createNotification({
    userId: resData.challenging.requesterId,
    type:
      resData.challenging.status === "CONFIRMED" ? "ARBITRATION_APPROVED" : "ARBITRATION_REJECTED",
    titleFr: `Décision d'arbitrage — ${resData.challenging.referenceCode}`,
    titleEn: `Arbitration decision — ${resData.challenging.referenceCode}`,
    titleAr: `قرار التحكيم — ${resData.challenging.referenceCode}`,
    bodyFr:
      resData.challenging.status === "CONFIRMED"
        ? `L'arbitrage a validé votre réservation pour ${resData.roomCode}.`
        : `Votre demande d'arbitrage pour ${resData.roomCode} a été refusée.`,
    bodyEn:
      resData.challenging.status === "CONFIRMED"
        ? `Arbitration confirmed your reservation for ${resData.roomCode}.`
        : `Your arbitration request for ${resData.roomCode} was rejected.`,
    bodyAr:
      resData.challenging.status === "CONFIRMED"
        ? `وافق التحكيم على تأكيد حجزك للقاعة ${resData.roomCode}.`
        : `تم رفض طلب التحكيم الخاص بالقاعة ${resData.roomCode}.`,
    linkUrl: `/reservations/${resData.challenging.id}`,
  });

  emitPatrexEvent({
    type: "reservation.updated",
    roomId: resData.challenging.roomId,
    reservationId: resData.challenging.id,
  });

  return { ok: true, status: 200, data: resData.challenging };
}

export interface RecurrenceOccurrenceCheck {
  date: string;
  startTime: string;
  endTime: string;
  compatible: boolean;
  skippedHoliday?: boolean;
  ruleId?: string;
  conflictReason?: string;
}

export async function previewWeeklyRecurrence(params: {
  user?: SessionUser;
  roomId: string;
  startDate: string;
  endDate: string;
  startTimeStr: string;
  endTimeStr: string;
  usageType?: UsageType;
  isApiClient?: boolean;
  systemCode?: "R2" | "R6";
}): Promise<{ ok: boolean; status?: number; ruleId?: string; error?: string; occurrences: RecurrenceOccurrenceCheck[] }> {
  const room = await prisma.room.findUnique({ where: { id: params.roomId } });
  if (!room) return { ok: false, status: 404, error: "Room not found", occurrences: [] };

  if (params.user) {
    const rolePerm = canRequestUsageType(params.user, params.usageType || "REGULAR_CLASS", room, {
      isApiClient: params.isApiClient,
    });
    if (!rolePerm.allowed) {
      return { ok: false, status: 403, ruleId: "RG-09", error: "Role cannot book", occurrences: [] };
    }
    const scope = await resolveUserScope(params.user);
    const firstStart = parseAlgiersDateTime(params.startDate, params.startTimeStr);
    const firstEnd = parseAlgiersDateTime(params.startDate, params.endTimeStr);
    const scopeCheck = await canAccessOrBookRoom(scope, room, {
      usageType: params.usageType || "REGULAR_CLASS",
      startTime: Number.isNaN(firstStart.getTime()) ? undefined : firstStart,
      endTime: Number.isNaN(firstEnd.getTime()) ? undefined : firstEnd,
      isApiClient: params.isApiClient,
      systemCode: params.systemCode,
    });
    if (!scopeCheck.allowed) {
      await logSecurityAudit({
        actorId: params.user.id,
        action: "ACCESS_DENIED",
        entityType: "RoomRecurrencePreview",
        entityId: room.id,
        scopeSummary: `${params.user.role}:${scope.facultyId ?? "none"}`,
        reason: scopeCheck.reason,
      });
      return { ok: false, status: 404, error: "Room not found", occurrences: [] };
    }
  }

  const startDay = parseAlgiersDateTime(params.startDate, "00:00");
  const endDay = parseAlgiersDateTime(params.endDate, "00:00");
  if (Number.isNaN(startDay.getTime()) || Number.isNaN(endDay.getTime()) || endDay < startDay) {
    return { ok: false, error: "Invalid recurrence date range", occurrences: [] };
  }

  if (!params.usageType || params.usageType === "REGULAR_CLASS") {
    const gridCheck = await validateAcademicTimetableInterval({
      startTime: params.startTimeStr,
      endTime: params.endTimeStr,
      mode: "SINGLE_CLASS",
    });
    if (!gridCheck.ok) {
      return { ok: false, ruleId: gridCheck.ruleId, error: gridCheck.reason, occurrences: [] };
    }
  }

  const occurrences: RecurrenceOccurrenceCheck[] = [];
  let currentDateStr = params.startDate;
  let safety = 0;

  while (currentDateStr <= params.endDate && safety < 35) {
    safety++;
    const slotStart = parseAlgiersDateTime(currentDateStr, params.startTimeStr);
    const slotEnd = parseAlgiersDateTime(currentDateStr, params.endTimeStr);

    if (slotEnd <= slotStart) {
      return { ok: false, error: "End time must be after start time", occurrences: [] };
    }

    const openingOk = await checkBuildingOpeningWindow({
      buildingId: room.buildingId,
      roomId: room.id,
      facultyId: room.facultyId,
      start: slotStart,
      end: slotEnd,
    });
    if (!openingOk.ok) {
      occurrences.push({
        date: currentDateStr,
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
        compatible: false,
        ruleId: "RG-05",
        conflictReason: openingOk.reason,
      });
      currentDateStr = addDaysToDateStr(currentDateStr, 7);
      continue;
    }

    const managerCheck = await resolveEffectiveRoomManager({
      roomId: room.id,
      facultyId: room.facultyId,
      ownerScope: room.ownerScope,
      responsibleUnitId: room.responsibleUnitId,
      start: slotStart,
      end: slotEnd,
      isApiClient: params.isApiClient,
      systemCode: params.systemCode,
    });
    if (!managerCheck.ok) {
      occurrences.push({
        date: currentDateStr,
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
        compatible: false,
        ruleId: managerCheck.ruleId || "RG-02",
        conflictReason: managerCheck.reason,
      });
      currentDateStr = addDaysToDateStr(currentDateStr, 7);
      continue;
    }

    const calCheck = await checkAcademicCalendarAndRamadan({
      facultyId: room.facultyId,
      buildingId: room.buildingId,
      roomId: room.id,
      unitId: managerCheck.unitId,
      start: slotStart,
      end: slotEnd,
    });
    if (!calCheck.ok) {
      occurrences.push({
        date: currentDateStr,
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
        compatible: false,
        skippedHoliday: calCheck.code === "ACADEMIC_HOLIDAY_BLOCKED",
        ruleId: "RG-04",
        conflictReason: calCheck.reason,
      });
      currentDateStr = addDaysToDateStr(currentDateStr, 7);
      continue;
    }

    const [bookingConflict, maintConflict] = await Promise.all([
      prisma.reservation.findFirst({
        where: {
          roomId: params.roomId,
          status: "CONFIRMED",
          startTime: { lt: slotEnd },
          endTime: { gt: slotStart },
        },
        select: { referenceCode: true, usageType: true },
      }),
      prisma.maintenanceTicket.findFirst({
        where: {
          roomId: params.roomId,
          isBlocking: true,
          status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
          scheduledStart: { lt: slotEnd },
          scheduledEnd: { gt: slotStart },
        },
        select: { ticketNumber: true },
      }),
    ]);

    if (maintConflict) {
      occurrences.push({
        date: currentDateStr,
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
        compatible: false,
        ruleId: "RG-06",
        conflictReason: `Maintenance ${maintConflict.ticketNumber}`,
      });
    } else if (bookingConflict) {
      occurrences.push({
        date: currentDateStr,
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
        compatible: false,
        ruleId: "RG-06",
        conflictReason: `Booking ${bookingConflict.referenceCode} (${bookingConflict.usageType})`,
      });
    } else {
      occurrences.push({
        date: currentDateStr,
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
        compatible: true,
      });
    }

    currentDateStr = addDaysToDateStr(currentDateStr, 7);
  }

  return { ok: true, occurrences };
}

/**
 * Manual UI weekly recurrence (creates REQUESTED reservations) or W4 R2 EDT series (auto-confirms free published occurrences, skips holidays, returns per-occurrence conflicts without rollback).
 */
export async function createWeeklyRecurrence(
  user: SessionUser,
  params: {
    roomId: string;
    startDate: string;
    endDate: string;
    startTimeStr: string;
    endTimeStr: string;
    usageType: UsageType;
    isEmd?: boolean;
    purpose: string;
    headcount: number;
    requiredEquipment: string[];
    idempotencyKey?: string;
  },
  options?: { isApiClient?: boolean; sourceSystem?: "WEB" | "R2" | "R6" }
) {
  if (params.idempotencyKey) {
    const cached = await prisma.auditLog.findFirst({
      where: {
        action: "SERIES_IDEMPOTENCY_SNAPSHOT",
        entityId: params.idempotencyKey,
        actorId: user.id,
      },
    });
    if (cached?.details) {
      return {
        ok: true,
        status: 200,
        data: cached.details as {
          series: unknown;
          booked: unknown[];
          skippedHolidays: unknown[];
          conflicts: unknown[];
        },
      };
    }
  }

  const room = await prisma.room.findUnique({ where: { id: params.roomId } });
  if (!room) {
    return { ok: false, status: 404, messageKey: "errors.roomNotFound" };
  }

  const rolePerm = canRequestUsageType(user, params.usageType, room, {
    isApiClient: options?.isApiClient,
  });
  if (!rolePerm.allowed) {
    return { ok: false, status: 403, ruleId: "RG-09", messageKey: rolePerm.reasonKey };
  }

  const scope = await resolveUserScope(user);
  const firstStart = parseAlgiersDateTime(params.startDate, params.startTimeStr);
  const firstEnd = parseAlgiersDateTime(params.startDate, params.endTimeStr);
  const scopeCheck = await canAccessOrBookRoom(scope, room, {
    usageType: params.usageType,
    startTime: Number.isNaN(firstStart.getTime()) ? undefined : firstStart,
    endTime: Number.isNaN(firstEnd.getTime()) ? undefined : firstEnd,
    isApiClient: options?.isApiClient,
    systemCode:
      options?.sourceSystem === "R6" ? "R6" : options?.sourceSystem === "R2" ? "R2" : undefined,
  });
  if (!scopeCheck.allowed) {
    await logSecurityAudit({
      actorId: user.id,
      action: "ACCESS_DENIED",
      entityType: "RoomRecurrence",
      entityId: room.id,
      scopeSummary: `${user.role}:${scope.facultyId ?? "none"}`,
      reason: scopeCheck.reason,
    });
    return { ok: false, status: 404, messageKey: "errors.roomNotFound" };
  }

  const typeCompat = isRoomTypeCompatible(room.type, params.usageType);
  if (!typeCompat.ok) {
    return { ok: false, status: 400, ruleId: "RG-06", message: typeCompat.reason };
  }

  const isExam = Boolean(params.isEmd || params.usageType === "EXAM");
  if (isExam && (params.headcount < 1 || params.headcount > room.examCapacity)) {
    return {
      ok: false,
      status: 400,
      ruleId: "RG-07",
      code: "EXAM_CAPACITY_EXCEEDED",
      message: `RG-07: Headcount (${params.headcount}) exceeds exam capacity (${room.examCapacity}).`,
    };
  }
  if (!isExam && (params.headcount < 1 || params.headcount > room.maxCapacity)) {
    return { ok: false, status: 400, ruleId: "RG-06", messageKey: "errors.capacityExceeded" };
  }
  if (!params.requiredEquipment.every((eq) => room.facilities.includes(eq))) {
    return { ok: false, status: 400, ruleId: "RG-06", messageKey: "errors.missingEquipment" };
  }

  const systemCode =
    options?.sourceSystem === "R2" ? "R2" : options?.sourceSystem === "R6" ? "R6" : undefined;

  const preview = await previewWeeklyRecurrence({
    ...params,
    isApiClient: options?.isApiClient,
    systemCode,
  });
  if (!preview.ok) {
    return { ok: false, status: 400, ruleId: preview.ruleId, message: preview.error };
  }

  // W4 R2 EDT auto-confirms compatible occurrences inside published slots
  const autoApprove = Boolean(options?.isApiClient && options?.sourceSystem === "R2");

  const bookedReservations: Array<{ id: string; referenceCode: string; date: string; status: string }> =
    [];
  const skippedHolidays: RecurrenceOccurrenceCheck[] = [];
  const conflicts: RecurrenceOccurrenceCheck[] = [];

  const series = await prisma.recurrenceSeries.create({
    data: {
      roomId: room.id,
      requesterId: user.id,
      usageType: params.usageType,
      purpose: params.purpose,
      headcount: params.headcount,
      requiredEquipment: params.requiredEquipment,
      startDate: parseAlgiersDateTime(params.startDate, "00:00"),
      endDate: parseAlgiersDateTime(params.endDate, "00:00"),
      startTimeStr: params.startTimeStr,
      endTimeStr: params.endTimeStr,
      totalOccurrences: preview.occurrences.length,
      bookedCount: 0,
      conflictCount: 0,
      conflictsJson: [],
    },
  });

  const campusNow = await getCampusNow();

  for (const occ of preview.occurrences) {
    if (!occ.compatible) {
      if (occ.skippedHoliday) {
        skippedHolidays.push(occ);
      } else {
        conflicts.push(occ);
      }
      continue;
    }

    const startTime = new Date(occ.startTime);
    const endTime = new Date(occ.endTime);

    try {
      const created = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${room.id}))`;
        const [bConflict, mConflict] = await Promise.all([
          tx.reservation.findFirst({
            where: {
              roomId: room.id,
              status: "CONFIRMED",
              startTime: { lt: endTime },
              endTime: { gt: startTime },
            },
            select: { referenceCode: true },
          }),
          tx.maintenanceTicket.findFirst({
            where: {
              roomId: room.id,
              isBlocking: true,
              status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
              scheduledStart: { lt: endTime },
              scheduledEnd: { gt: startTime },
            },
            select: { ticketNumber: true },
          }),
        ]);

        if (bConflict || mConflict) {
          return { conflict: bConflict?.referenceCode || mConflict?.ticketNumber || "Conflict" };
        }

        const status: ReservationStatus = autoApprove ? "CONFIRMED" : "REQUESTED";
        const res = await tx.reservation.create({
          data: {
            referenceCode: generateReferenceCode(autoApprove ? "R2S" : "SEM"),
            roomId: room.id,
            requesterId: user.id,
            startTime,
            endTime,
            purpose: params.purpose,
            usageType: params.usageType,
            isEmd: isExam,
            headcount: params.headcount,
            requiredEquipment: params.requiredEquipment,
            status,
            qrToken: autoApprove ? crypto.randomUUID() : null,
            recurrenceSeriesId: series.id,
            sourceSystem: options?.sourceSystem || "WEB",
            decidedAt: autoApprove ? campusNow : null,
            decisionReason: autoApprove ? "W4 R2 EDT auto-confirmed published weekly occurrence" : null,
          },
        });
        await tx.reservationHistory.create({
          data: {
            reservationId: res.id,
            actorId: user.id,
            action: autoApprove ? "R2_SERIES_AUTO_CONFIRMED" : "RECURRENCE_REQUESTED",
            toStatus: status,
            note: `Semester series ${series.id}`,
          },
        });
        return { res };
      });

      if ("conflict" in created) {
        conflicts.push({ ...occ, compatible: false, conflictReason: String(created.conflict) });
      } else {
        bookedReservations.push({
          id: created.res.id,
          referenceCode: created.res.referenceCode,
          date: occ.date,
          status: created.res.status,
        });
      }
    } catch {
      conflicts.push({ ...occ, compatible: false, conflictReason: "Concurrent overlap" });
    }
  }

  const updatedSeries = await prisma.recurrenceSeries.update({
    where: { id: series.id },
    data: {
      bookedCount: bookedReservations.length,
      conflictCount: conflicts.length,
      conflictsJson: [...conflicts, ...skippedHolidays] as unknown as Prisma.InputJsonValue,
    },
  });

  const responsePayload = {
    series: updatedSeries,
    booked: bookedReservations,
    skippedHolidays,
    conflicts,
  };

  if (params.idempotencyKey) {
    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "SERIES_IDEMPOTENCY_SNAPSHOT",
        entityType: "RecurrenceSeries",
        entityId: params.idempotencyKey,
        details: responsePayload as unknown as Prisma.InputJsonValue,
      },
    });
  }

  emitPatrexEvent({ type: "reservation.created", roomId: room.id });

  return {
    ok: true,
    status: 201,
    data: responsePayload,
  };
}

/**
 * RG-11 / CA-04: Imports R2 attendance open/closed signals to compute actual room usage vs reserved hours.
 */
export async function importR2Attendance(
  actor: SessionUser,
  records: Array<{
    reservationId?: string;
    referenceCode?: string;
    attendanceOpened: boolean;
    recordedAt?: Date;
  }>
) {
  const now = await getCampusNow();
  const scope = await resolveUserScope(actor);
  let updatedCount = 0;
  const skipped: string[] = [];

  for (const rec of records) {
    const where = rec.reservationId
      ? { id: rec.reservationId }
      : rec.referenceCode
        ? { referenceCode: rec.referenceCode }
        : null;
    if (!where) {
      skipped.push("Missing reservationId or referenceCode");
      continue;
    }

    const res = await prisma.reservation.findUnique({
      where,
      include: { room: { select: { ownerScope: true, facultyId: true, responsibleUnitId: true } } },
    });
    if (!res) {
      skipped.push(rec.referenceCode || rec.reservationId || "Unknown");
      continue;
    }

    if (!scope.hasUniversityWideScope) {
      const inFacultyScope =
        res.room.ownerScope === "RECTORATE"
          ? scope.hasCentralAccess
          : Boolean(scope.facultyId && res.room.facultyId === scope.facultyId);
      const inUnitScope =
        actor.role !== "DEPT_HEAD" ||
        (res.room.responsibleUnitId !== null &&
          scope.activeUnitIds.includes(res.room.responsibleUnitId));
      if (!inFacultyScope || !inUnitScope) {
        await logSecurityAudit({
          actorId: actor.id,
          action: "ACCESS_DENIED",
          entityType: "R2AttendanceImport",
          entityId: res.id,
          scopeSummary: `${actor.role}:${scope.facultyId ?? "none"}`,
          reason: "Out-of-scope R2 attendance import record",
        });
        skipped.push(rec.referenceCode || rec.reservationId || "Unknown");
        continue;
      }
    }

    const nextStatus: UsageDeclarationStatus = rec.attendanceOpened ? "USED" : "NOT_USED";
    await prisma.$transaction(async (tx) => {
      await tx.reservation.update({
        where: { id: res.id },
        data: {
          attendanceOpened: rec.attendanceOpened,
          usageStatus: nextStatus,
          usageSource: UsageDeclarationSource.R2_ATTENDANCE_IMPORT,
          usageDeclaredAt: rec.recordedAt ?? now,
          usageDeclaredById: actor.id,
        },
      });
      await tx.reservationHistory.create({
        data: {
          reservationId: res.id,
          actorId: actor.id,
          action: "R2_ATTENDANCE_IMPORTED",
          note: `R2 attendance opened=${rec.attendanceOpened} -> usageStatus=${nextStatus}`,
        },
      });
    });
    updatedCount++;
  }

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: "R2_ATTENDANCE_BATCH_IMPORTED",
      entityType: "Reservation",
      entityId: "BATCH",
      details: { totalSubmitted: records.length, updatedCount, skippedCount: skipped.length },
    },
  });

  emitPatrexEvent({ type: "reservation.updated" });
  return { ok: true as const, status: 200, updatedCount, skipped };
}

/**
 * RG-11 / CA-04: Post-session self-declaration for completed non-R2/off-EDT confirmed bookings.
 */
export async function declareBookingUsage(
  actor: SessionUser,
  reservationId: string,
  usageStatus: Exclude<UsageDeclarationStatus, "UNKNOWN">,
  note?: string
) {
  const now = await getCampusNow();
  const res = await prisma.reservation.findUnique({ where: { id: reservationId } });
  if (!res) return { ok: false as const, status: 404, message: "Reservation not found." };

  if (res.requesterId !== actor.id) {
    return {
      ok: false as const,
      status: 403,
      message: "RG-11: Only the original requester can declare post-session actual usage.",
    };
  }
  if (res.status !== "CONFIRMED") {
    return { ok: false as const, status: 400, message: "Only confirmed reservations can be declared." };
  }
  if (res.endTime > now) {
    return {
      ok: false as const,
      status: 400,
      message: "Actual usage can only be declared after the booked session ends.",
    };
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.reservation.update({
      where: { id: res.id },
      data: {
        usageStatus,
        usageSource: UsageDeclarationSource.REQUESTER_SELF_DECLARATION,
        usageDeclaredAt: now,
        usageDeclaredById: actor.id,
      },
    });
    await tx.reservationHistory.create({
      data: {
        reservationId: res.id,
        actorId: actor.id,
        action: "USAGE_DECLARED",
        note: `Requester declared actual usage: ${usageStatus}${note ? ` (${note})` : ""}`,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "RESERVATION_USAGE_DECLARED",
        entityType: "Reservation",
        entityId: res.id,
        details: { usageStatus, note: note ?? null },
      },
    });
    return row;
  });

  emitPatrexEvent({ type: "reservation.updated", roomId: res.roomId, reservationId: res.id });
  return { ok: true as const, status: 200, reservation: updated };
}
