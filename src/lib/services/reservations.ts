import crypto from "node:crypto";
import {
  Prisma,
  ReservationStatus,
  UsageType,
  UserRole,
} from "@prisma/client";
import { prisma } from "../prisma";
import {
  canApproveReservation,
  canArbitrateReservation,
  canCancelReservation,
  canRequestUsageType,
  type SessionUser,
} from "../permissions";
import { createNotification } from "../notifications";
import { emitPatrexEvent } from "../events";
import { rankRoomsByCapacityFit } from "./rooms";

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
  startTime: string;
  endTime: string;
}

export interface CreateReservationInput {
  roomId: string;
  startTime: Date;
  endTime: Date;
  purpose: string;
  usageType: UsageType;
  headcount: number;
  requiredEquipment: string[];
  sourceSystem?: "WEB" | "R2" | "R6";
  idempotencyKey?: string;
}

export interface ServiceResult<T> {
  ok: boolean;
  status: number;
  data?: T;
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

export async function getSystemSettings() {
  const existing = await prisma.systemSettings.findUnique({ where: { id: 1 } });
  if (existing) {
    // Ensure EXTERNAL_RENTAL sits below FREE_USE if priorityOrder omits it
    if (!existing.priorityOrder.includes("EXTERNAL_RENTAL")) {
      return prisma.systemSettings.update({
        where: { id: 1 },
        data: {
          priorityOrder: [...existing.priorityOrder, "EXTERNAL_RENTAL"],
        },
      });
    }
    return existing;
  }
  return prisma.systemSettings.create({
    data: {
      id: 1,
      priorityOrder: ["REGULAR_CLASS", "EXAM", "EVENT", "MEETING", "FREE_USE", "EXTERNAL_RENTAL"],
      autoApproveUsageTypes: [],
      openingHour: "07:30",
      closingHour: "21:00",
      enforceOpeningHours: true,
      underusedThresholdPercent: 30,
    },
  });
}

export function generateReferenceCode(prefix = "RES"): string {
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${rand}`;
}

export async function findCompatibleAlternatives(params: {
  tx?: Prisma.TransactionClient;
  excludedRoomId: string;
  startTime: Date;
  endTime: Date;
  headcount: number;
  requiredEquipment: string[];
  wheelchairAccess?: boolean;
  requesterRole: UserRole;
  limit?: number;
}): Promise<AlternativeSlot[]> {
  const db = params.tx ?? prisma;
  const limit = params.limit ?? 5;
  const alternatives: AlternativeSlot[] = [];

  // 1) Other rooms at the same time (must be allocated to a department to be requestable)
  const candidateRooms = await db.room.findMany({
    where: {
      id: { not: params.excludedRoomId },
      status: "AVAILABLE",
      responsibleUnitId: { not: null },
      maxCapacity: { gte: params.headcount },
      ...(params.wheelchairAccess ? { wheelchairAccess: true } : {}),
      ...(params.requesterRole === "STUDENT" ? { freeUseEligible: true } : {}),
    },
    include: {
      building: { select: { name: true } },
    },
  });

  const equipFiltered = candidateRooms.filter((r) =>
    params.requiredEquipment.every((eq) => r.facilities.includes(eq))
  );
  const matchingRooms = rankRoomsByCapacityFit(equipFiltered, params.headcount);

  for (const room of matchingRooms) {
    if (alternatives.length >= 3) break;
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
          status: { in: ["SCHEDULED", "IN_PROGRESS"] },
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
        startTime: params.startTime.toISOString(),
        endTime: params.endTime.toISOString(),
      });
    }
  }

  // 2) Other time slots in the same room (if still < limit or to give variety)
  const targetRoom = await db.room.findUnique({
    where: { id: params.excludedRoomId },
    include: { building: { select: { name: true } } },
  });

  if (targetRoom && targetRoom.status !== "INACTIVE") {
    const durationMs = params.endTime.getTime() - params.startTime.getTime();
    const dateStr = getDateKeyInZone(params.startTime);
    const candidateStarts = [
      "08:00",
      "09:30",
      "11:00",
      "12:30",
      "14:00",
      "15:30",
      "17:00",
    ];

    for (const dayOffset of [0, 1]) {
      if (alternatives.length >= limit) break;
      const baseDate = new Date(`${dateStr}T00:00:00+01:00`);
      baseDate.setUTCDate(baseDate.getUTCDate() + dayOffset);
      const dayKey = getDateKeyInZone(baseDate);

      for (const hhmm of candidateStarts) {
        if (alternatives.length >= limit) break;
        const candStart = new Date(`${dayKey}T${hhmm}:00+01:00`);
        const candEnd = new Date(candStart.getTime() + durationMs);
        if (candStart.getTime() === params.startTime.getTime()) continue;
        if (getTimeInZoneHHMM(candEnd) > "21:00" || getDateKeyInZone(candEnd) !== dayKey) {
          continue;
        }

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
              status: { in: ["SCHEDULED", "IN_PROGRESS"] },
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
            startTime: candStart.toISOString(),
            endTime: candEnd.toISOString(),
          });
        }
      }
    }
  }

  return alternatives;
}

export async function createReservation(
  user: SessionUser,
  input: CreateReservationInput,
  options?: { isApiClient?: boolean }
): Promise<ServiceResult<{ reservation: unknown; arbitrationTriggered: boolean }>> {
  // Idempotency check (used by R2/R6 API and retries)
  if (input.idempotencyKey) {
    const existingIdem = await prisma.reservation.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { room: true, requester: { select: { id: true, fullName: true, email: true } } },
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
    return { ok: false, status: 400, code: "INVALID_TIME_RANGE", messageKey: "errors.invalidTimeRange" };
  }

  const settings = await getSystemSettings();

  if (settings.enforceOpeningHours) {
    const startDay = getDateKeyInZone(input.startTime);
    const endDay = getDateKeyInZone(input.endTime);
    const startHHMM = getTimeInZoneHHMM(input.startTime);
    const endHHMM = getTimeInZoneHHMM(input.endTime);
    if (
      startDay !== endDay ||
      startHHMM < settings.openingHour ||
      endHHMM > settings.closingHour
    ) {
      return {
        ok: false,
        status: 400,
        code: "OUTSIDE_OPENING_HOURS",
        messageKey: "errors.outsideOpeningHours",
      };
    }
  }

  try {
    const txResult = await prisma.$transaction(async (tx) => {
      // Serialize booking requests/confirmations/maintenance for this room
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.roomId}))`;

      const room = await tx.room.findUnique({
        where: { id: input.roomId },
        include: { responsibleUnit: true, building: true },
      });
      if (!room) {
        return { ok: false, status: 404, code: "ROOM_NOT_FOUND", messageKey: "errors.roomNotFound" };
      }
      if (room.status === "INACTIVE") {
        return { ok: false, status: 400, code: "ROOM_INACTIVE", messageKey: "errors.roomInactive" };
      }

      const rolePerm = canRequestUsageType(user, input.usageType, room, {
        isApiClient: options?.isApiClient,
      });
      if (!rolePerm.allowed) {
        return {
          ok: false,
          status: rolePerm.code === "ROOM_UNALLOCATED" ? 409 : 403,
          code: rolePerm.code || "FORBIDDEN_USAGE_TYPE",
          messageKey: rolePerm.reasonKey || "errors.forbidden",
        };
      }

      if (input.headcount < 1 || input.headcount > room.maxCapacity) {
        return {
          ok: false,
          status: 400,
          code: "CAPACITY_EXCEEDED",
          messageKey: "errors.capacityExceeded",
        };
      }

      const missingEquip = input.requiredEquipment.filter(
        (eq) => !room.facilities.includes(eq)
      );
      if (missingEquip.length > 0) {
        return {
          ok: false,
          status: 400,
          code: "MISSING_EQUIPMENT",
          messageKey: "errors.missingEquipment",
          message: `Missing: ${missingEquip.join(", ")}`,
        };
      }

      // Check maintenance window overlap [startTime, endTime)
      const maintenanceOverlap = await tx.maintenanceTicket.findFirst({
        where: {
          roomId: room.id,
          status: { in: ["SCHEDULED", "IN_PROGRESS"] },
          scheduledStart: { lt: input.endTime },
          scheduledEnd: { gt: input.startTime },
        },
      });
      if (maintenanceOverlap) {
        const alternatives = await findCompatibleAlternatives({
          tx,
          excludedRoomId: room.id,
          startTime: input.startTime,
          endTime: input.endTime,
          headcount: input.headcount,
          requiredEquipment: input.requiredEquipment,
          requesterRole: user.role,
        });
        return {
          ok: false,
          status: 409,
          code: "MAINTENANCE_OVERLAP",
          messageKey: "errors.maintenanceOverlap",
          alternatives,
        };
      }

      // Check overlapping CONFIRMED reservations [startTime, endTime)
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
        const order = settings.priorityOrder;
        const incomingIdx = order.indexOf(input.usageType);
        const existingIdx = order.indexOf(overlappingConfirmed.usageType);
        const incomingHasHigherPriority =
          incomingIdx !== -1 && (existingIdx === -1 || incomingIdx < existingIdx);

        if (!incomingHasHigherPriority) {
          const alternatives = await findCompatibleAlternatives({
            tx,
            excludedRoomId: room.id,
            startTime: input.startTime,
            endTime: input.endTime,
            headcount: input.headcount,
            requiredEquipment: input.requiredEquipment,
            requesterRole: user.role,
          });
          return {
            ok: false,
            status: 409,
            code: "OVERLAP_CONFLICT",
            messageKey: "errors.overlapConflict",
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

        // Higher-priority booking triggers arbitration for the room's assigned department head
        // (NEVER silently cancels existing confirmed bookings or escalates to Faculty/Rectorate!)
        const arbitrationScope = "DEPARTMENT";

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
            note: `Higher priority (${input.usageType}) conflicts with ${overlappingConfirmed.referenceCode} (${overlappingConfirmed.usageType}). Flagged for assigned department head (${room.responsibleUnit?.code ?? room.responsibleUnitId}).`,
            metadata: {
              targetReservationId: overlappingConfirmed.id,
              arbitrationScope,
              responsibleUnitId: room.responsibleUnitId,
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
              responsibleUnitId: room.responsibleUnitId,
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
            responsibleUnitId: room.responsibleUnitId,
            roomCode: room.code,
            existingRef: overlappingConfirmed.referenceCode,
            arbitrationScope,
          },
        };
      }

      // New policy: ALL request creations start strictly as REQUESTED (never CONFIRMED / no auto-approval bypass)
      const initialStatus: ReservationStatus = "REQUESTED";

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
          headcount: input.headcount,
          requiredEquipment: input.requiredEquipment,
          status: initialStatus,
          qrToken: null,
          decidedAt: null,
          decisionReason: null,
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
          action: "REQUESTED",
          toStatus: initialStatus,
          note: `Submitted (${input.sourceSystem || "WEB"}) for department head review (${room.responsibleUnit?.code ?? room.responsibleUnitId})`,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "RESERVATION_REQUESTED",
          entityType: "Reservation",
          entityId: created.id,
          details: {
            roomCode: room.code,
            responsibleUnitId: room.responsibleUnitId,
            usageType: input.usageType,
            sourceSystem: input.sourceSystem || "WEB",
          },
        },
      });

      return {
        ok: true,
        status: 201,
        data: {
          reservation: created,
          arbitrationTriggered: false,
          responsibleUnitId: room.responsibleUnitId,
          roomCode: room.code,
          autoConfirmed: false,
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
      responsibleUnitId?: string | null;
      roomCode: string;
      existingRef?: string;
      arbitrationScope?: string;
      autoConfirmed?: boolean;
    };

    if (payload.arbitrationTriggered) {
      // Notify assigned department head(s) & existing booking owner ONLY
      const deptHeads = payload.responsibleUnitId
        ? await prisma.user.findMany({
            where: {
              role: "DEPT_HEAD",
              unitId: payload.responsibleUnitId,
              isActive: true,
            },
            select: { id: true },
          })
        : [];
      await Promise.all([
        ...deptHeads.map((arb) =>
          createNotification({
            userId: arb.id,
            type: "ARBITRATION_REQUIRED",
            titleFr: `Arbitrage requis — ${payload.roomCode}`,
            titleEn: `Arbitration required — ${payload.roomCode}`,
            titleAr: `مطلوب تحكيم — ${payload.roomCode}`,
            bodyFr: `La demande ${payload.reservation.referenceCode} entre en conflit avec ${payload.existingRef}.`,
            bodyEn: `Request ${payload.reservation.referenceCode} conflicts with ${payload.existingRef}.`,
            bodyAr: `الطلب ${payload.reservation.referenceCode} يتعارض مع الحجز ${payload.existingRef}.`,
            linkUrl: `/arbitration`,
          })
        ),
        payload.notifyExistingOwnerId
          ? createNotification({
              userId: payload.notifyExistingOwnerId,
              type: "BOOKING_CHALLENGED",
              titleFr: `Conflit prioritaire sur ${payload.existingRef}`,
              titleEn: `Priority conflict on ${payload.existingRef}`,
              titleAr: `تعارض أولوية على الحجز ${payload.existingRef}`,
              bodyFr: `Une demande prioritaire (${payload.reservation.referenceCode}) a déclenché un arbitrage sur la salle ${payload.roomCode}.`,
              bodyEn: `A higher-priority request (${payload.reservation.referenceCode}) triggered arbitration on room ${payload.roomCode}.`,
              bodyAr: `بدأ طلب ذو أولوية أعلى (${payload.reservation.referenceCode}) مسار التحكيم على القاعة ${payload.roomCode}.`,
              linkUrl: `/reservations/${payload.reservation.id}`,
            })
          : Promise.resolve(),
      ]);
    } else if (payload.responsibleUnitId) {
      const deptHeads = await prisma.user.findMany({
        where: {
          role: "DEPT_HEAD",
          unitId: payload.responsibleUnitId,
          isActive: true,
        },
        select: { id: true },
      });
      await Promise.all(
        deptHeads.map((head) =>
          createNotification({
            userId: head.id,
            type: "RESERVATION_REQUESTED",
            titleFr: `Nouvelle demande — ${payload.roomCode} (${payload.reservation.referenceCode})`,
            titleEn: `New booking request — ${payload.roomCode} (${payload.reservation.referenceCode})`,
            titleAr: `طلب حجز جديد — ${payload.roomCode} (${payload.reservation.referenceCode})`,
            bodyFr: `Une demande de réservation pour ${payload.roomCode} attend votre décision.`,
            bodyEn: `A booking request for ${payload.roomCode} is awaiting your approval.`,
            bodyAr: `طلب حجز للقاعة ${payload.roomCode} بانتظار قراركم.`,
            linkUrl: `/approvals`,
          })
        )
      );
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
    const txResult = await prisma.$transaction(async (tx) => {
      const existing = await tx.reservation.findUnique({
        where: { id: params.reservationId },
        include: { room: true, requester: true },
      });
      if (!existing) {
        return { ok: false, status: 404, code: "NOT_FOUND", message: "Reservation not found" };
      }

      // Lock room
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${existing.roomId}))`;

      if (params.decision === "CANCEL") {
        if (!canCancelReservation(params.actor, existing)) {
          return { ok: false, status: 403, code: "FORBIDDEN", messageKey: "errors.forbidden" };
        }
        const updated = await tx.reservation.update({
          where: { id: existing.id },
          data: {
            status: "CANCELLED",
            decisionReason: params.reason || "Cancelled",
            decidedById: params.actor.id,
            decidedAt: new Date(),
          },
        });
        await tx.reservationHistory.create({
          data: {
            reservationId: existing.id,
            actorId: params.actor.id,
            action: "CANCELLED",
            fromStatus: existing.status,
            toStatus: "CANCELLED",
            note: params.reason || "Cancelled",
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

      if (!canApproveReservation(params.actor, existing.room)) {
        return { ok: false, status: 403, code: "FORBIDDEN", messageKey: "errors.forbidden" };
      }

      if (params.decision === "REFUSE") {
        const updated = await tx.reservation.update({
          where: { id: existing.id },
          data: {
            status: "REFUSED",
            decisionReason: params.reason || "Refused by staff",
            decidedById: params.actor.id,
            decidedAt: new Date(),
          },
        });
        await tx.reservationHistory.create({
          data: {
            reservationId: existing.id,
            actorId: params.actor.id,
            action: "REFUSED",
            fromStatus: existing.status,
            toStatus: "REFUSED",
            note: params.reason || "Refused by staff",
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

      // CONFIRM: verify no overlapping maintenance or confirmed reservation
      const [maintOverlap, bookingOverlap] = await Promise.all([
        tx.maintenanceTicket.findFirst({
          where: {
            roomId: existing.roomId,
            status: { in: ["SCHEDULED", "IN_PROGRESS"] },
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
          excludedRoomId: existing.roomId,
          startTime: existing.startTime,
          endTime: existing.endTime,
          headcount: existing.headcount,
          requiredEquipment: existing.requiredEquipment,
          requesterRole: existing.requester.role,
        });
        return {
          ok: false,
          status: 409,
          code: "MAINTENANCE_OVERLAP",
          messageKey: "errors.maintenanceOverlap",
          alternatives,
        };
      }

      if (bookingOverlap) {
        const alternatives = await findCompatibleAlternatives({
          tx,
          excludedRoomId: existing.roomId,
          startTime: existing.startTime,
          endTime: existing.endTime,
          headcount: existing.headcount,
          requiredEquipment: existing.requiredEquipment,
          requesterRole: existing.requester.role,
        });
        return {
          ok: false,
          status: 409,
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
          decisionReason: params.reason || "Confirmed by staff",
          decidedById: params.actor.id,
          decidedAt: new Date(),
        },
      });
      await tx.reservationHistory.create({
        data: {
          reservationId: existing.id,
          actorId: params.actor.id,
          action: "CONFIRMED",
          fromStatus: existing.status,
          toStatus: "CONFIRMED",
          note: params.reason || "Confirmed by staff",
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
  const txResult = await prisma.$transaction(async (tx) => {
    const challenging = await tx.reservation.findUnique({
      where: { id: params.challengingReservationId },
      include: { room: true, requester: true },
    });
    if (!challenging || !challenging.arbitrationRequired || challenging.arbitrationStatus !== "PENDING") {
      return { ok: false, status: 404, code: "ARBITRATION_NOT_FOUND", message: "Pending arbitration not found" };
    }

    if (!canArbitrateReservation(params.actor, challenging.arbitrationScope, challenging.room)) {
      return { ok: false, status: 403, code: "FORBIDDEN", messageKey: "errors.forbidden" };
    }

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${challenging.roomId}))`;

    if (params.decision === "REJECT") {
      const updated = await tx.reservation.update({
        where: { id: challenging.id },
        data: {
          status: "REFUSED",
          arbitrationStatus: "RESOLVED_REJECTED",
          decidedById: params.actor.id,
          decidedAt: new Date(),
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
          details: { reason: params.reason },
        },
      });
      return { ok: true, status: 200, data: { challenging: updated, displaced: null, roomCode: challenging.room.code } };
    }

    // DISPLACE: Atomically displace overlapping confirmed reservation(s) first, then confirm challenging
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
          status: "CANCELLED",
          displacedById: challenging.id,
          decidedById: params.actor.id,
          decidedAt: new Date(),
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
          toStatus: "CANCELLED",
          note: `Displaced in favor of ${challenging.referenceCode} (${challenging.usageType})`,
          metadata: { displacedById: challenging.id },
        },
      });
      displacedList.push({ updated: updTarget, requesterId: target.requesterId, ref: target.referenceCode });
    }

    const confirmed = await tx.reservation.update({
      where: { id: challenging.id },
      data: {
        status: "CONFIRMED",
        arbitrationStatus: "RESOLVED_DISPLACED",
        qrToken: challenging.qrToken || crypto.randomUUID(),
        decidedById: params.actor.id,
        decidedAt: new Date(),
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
    challenging: { id: string; requesterId: string; referenceCode: string; roomId: string; status: ReservationStatus };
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
    type: resData.challenging.status === "CONFIRMED" ? "ARBITRATION_APPROVED" : "ARBITRATION_REJECTED",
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
  conflictReason?: string;
}

export async function previewWeeklyRecurrence(params: {
  roomId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  startTimeStr: string; // HH:MM
  endTimeStr: string;   // HH:MM
}): Promise<{ ok: boolean; error?: string; occurrences: RecurrenceOccurrenceCheck[] }> {
  const startDay = new Date(`${params.startDate}T00:00:00+01:00`);
  const endDay = new Date(`${params.endDate}T00:00:00+01:00`);
  if (Number.isNaN(startDay.getTime()) || Number.isNaN(endDay.getTime()) || endDay < startDay) {
    return { ok: false, error: "Invalid recurrence date range", occurrences: [] };
  }

  const occurrences: RecurrenceOccurrenceCheck[] = [];
  const cursor = new Date(startDay);
  let safety = 0;

  while (cursor <= endDay && safety < 30) {
    safety++;
    const dayKey = getDateKeyInZone(cursor);
    const slotStart = new Date(`${dayKey}T${params.startTimeStr}:00+01:00`);
    const slotEnd = new Date(`${dayKey}T${params.endTimeStr}:00+01:00`);

    if (slotEnd <= slotStart) {
      return { ok: false, error: "End time must be after start time", occurrences: [] };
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
          status: { in: ["SCHEDULED", "IN_PROGRESS"] },
          scheduledStart: { lt: slotEnd },
          scheduledEnd: { gt: slotStart },
        },
        select: { ticketNumber: true },
      }),
    ]);

    if (maintConflict) {
      occurrences.push({
        date: dayKey,
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
        compatible: false,
        conflictReason: `Maintenance ${maintConflict.ticketNumber}`,
      });
    } else if (bookingConflict) {
      occurrences.push({
        date: dayKey,
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
        compatible: false,
        conflictReason: `Booking ${bookingConflict.referenceCode} (${bookingConflict.usageType})`,
      });
    } else {
      occurrences.push({
        date: dayKey,
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
        compatible: true,
      });
    }

    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }

  return { ok: true, occurrences };
}

export async function createWeeklyRecurrence(
  user: SessionUser,
  params: {
    roomId: string;
    startDate: string;
    endDate: string;
    startTimeStr: string;
    endTimeStr: string;
    usageType: UsageType;
    purpose: string;
    headcount: number;
    requiredEquipment: string[];
  }
) {
  const room = await prisma.room.findUnique({ where: { id: params.roomId } });
  if (!room) {
    return { ok: false, status: 404, messageKey: "errors.roomNotFound" };
  }
  const rolePerm = canRequestUsageType(user, params.usageType, room);
  if (!rolePerm.allowed) {
    return { ok: false, status: 403, messageKey: rolePerm.reasonKey };
  }
  if (params.headcount < 1 || params.headcount > room.maxCapacity) {
    return { ok: false, status: 400, messageKey: "errors.capacityExceeded" };
  }
  if (!params.requiredEquipment.every((eq) => room.facilities.includes(eq))) {
    return { ok: false, status: 400, messageKey: "errors.missingEquipment" };
  }

  const preview = await previewWeeklyRecurrence(params);
  if (!preview.ok) {
    return { ok: false, status: 400, message: preview.error };
  }

  // New policy: all occurrences start strictly as REQUESTED for department head review
  const autoApprove = false;

  const bookedReservations: Array<{ id: string; referenceCode: string; date: string; status: string }> = [];
  const conflicts: RecurrenceOccurrenceCheck[] = [];

  const series = await prisma.recurrenceSeries.create({
    data: {
      roomId: room.id,
      requesterId: user.id,
      usageType: params.usageType,
      purpose: params.purpose,
      headcount: params.headcount,
      requiredEquipment: params.requiredEquipment,
      startDate: new Date(`${params.startDate}T00:00:00+01:00`),
      endDate: new Date(`${params.endDate}T00:00:00+01:00`),
      startTimeStr: params.startTimeStr,
      endTimeStr: params.endTimeStr,
      totalOccurrences: preview.occurrences.length,
      bookedCount: 0,
      conflictCount: 0,
      conflictsJson: [],
    },
  });

  for (const occ of preview.occurrences) {
    if (!occ.compatible) {
      conflicts.push(occ);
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
              status: { in: ["SCHEDULED", "IN_PROGRESS"] },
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
            referenceCode: generateReferenceCode("SEM"),
            roomId: room.id,
            requesterId: user.id,
            startTime,
            endTime,
            purpose: params.purpose,
            usageType: params.usageType,
            headcount: params.headcount,
            requiredEquipment: params.requiredEquipment,
            status,
            qrToken: autoApprove ? crypto.randomUUID() : null,
            recurrenceSeriesId: series.id,
            decidedAt: autoApprove ? new Date() : null,
            decisionReason: autoApprove ? "Auto-approved semester recurrence" : null,
          },
        });
        await tx.reservationHistory.create({
          data: {
            reservationId: res.id,
            actorId: user.id,
            action: autoApprove ? "RECURRENCE_AUTO_CONFIRMED" : "RECURRENCE_REQUESTED",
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
      conflictsJson: conflicts as unknown as Prisma.InputJsonValue,
    },
  });

  emitPatrexEvent({ type: "reservation.created", roomId: room.id });

  return {
    ok: true,
    status: 201,
    data: {
      series: updatedSeries,
      booked: bookedReservations,
      conflicts,
    },
  };
}
