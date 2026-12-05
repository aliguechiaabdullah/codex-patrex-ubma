import { ReservationStatus } from "@prisma/client";
import { prisma } from "../prisma";
import { canManageRoomRegister, type SessionUser } from "../permissions";
import {
  getTimetableEndBoundary,
  isExactTeachingSlot,
  isValidTimetableBlock,
  overlapsTimetableBreak,
  type TimetableGridSlot,
} from "../timetable-slots";
import { getAlgiersDateParts, parseAlgiersDateTime, checkBuildingOpeningWindow } from "./calendar";
import { getTimetableGridConfig, validateAcademicTimetableInterval } from "./timetable-slots";
import { logSecurityAudit, resolveUserScope } from "../policy";

function classifyMismatch(
  startTime: string,
  endTime: string,
  slots: TimetableGridSlot[]
): string | null {
  if (overlapsTimetableBreak(startTime, endTime, slots)) {
    return "OVERLAPS_BREAK_1230_1300";
  }
  const endBound = getTimetableEndBoundary(slots);
  if (startTime >= endBound || endTime > endBound) {
    return "PAST_TIMETABLE_END_1730";
  }
  return "OFF_GRID_OLD_SLOT";
}

/**
 * Non-destructive scan across existing SharedAllocationSlot and active REGULAR_CLASS Reservation rows.
 * Flags any records outside the fixed grid in `timetable_slot_migration_items` for authorized review
 * without modifying confirmed classes or deleting data.
 */
export async function scanLegacyTimetableMismatches() {
  const { slots } = await getTimetableGridConfig();

  const [sharedSlots, reservations] = await Promise.all([
    prisma.sharedAllocationSlot.findMany({
      include: {
        room: { select: { code: true, facultyId: true } },
      },
    }),
    prisma.reservation.findMany({
      where: {
        usageType: "REGULAR_CLASS",
        status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.REQUESTED] },
      },
      include: {
        room: { select: { code: true, facultyId: true, responsibleUnitId: true } },
      },
    }),
  ]);

  let flaggedShared = 0;
  let flaggedReservations = 0;

  for (const s of sharedSlots) {
    if (isValidTimetableBlock(s.startTime, s.endTime, slots)) continue;
    const reason = classifyMismatch(s.startTime, s.endTime, slots) ?? "OFF_GRID_OLD_SLOT";
    await prisma.timetableSlotMigrationItem.upsert({
      where: { entityType_entityId: { entityType: "SHARED_ALLOCATION_SLOT", entityId: s.id } },
      update: {},
      create: {
        entityType: "SHARED_ALLOCATION_SLOT",
        entityId: s.id,
        roomCode: s.room.code,
        facultyId: s.room.facultyId,
        unitId: s.unitId,
        originalDate: null,
        originalDayOfWeek: s.dayOfWeek,
        originalStartTime: s.startTime,
        originalEndTime: s.endTime,
        mismatchReason: reason,
        status: "PENDING_REVIEW",
      },
    });
    flaggedShared++;
  }

  for (const r of reservations) {
    const startParts = getAlgiersDateParts(r.startTime);
    const endParts = getAlgiersDateParts(r.endTime);
    if (
      startParts.dateStr === endParts.dateStr &&
      isExactTeachingSlot(startParts.timeStr, endParts.timeStr, slots)
    ) {
      continue;
    }
    const reason =
      classifyMismatch(startParts.timeStr, endParts.timeStr, slots) ?? "OFF_GRID_OLD_SLOT";
    await prisma.timetableSlotMigrationItem.upsert({
      where: { entityType_entityId: { entityType: "RESERVATION", entityId: r.id } },
      update: {},
      create: {
        entityType: "RESERVATION",
        entityId: r.id,
        roomCode: r.room.code,
        facultyId: r.room.facultyId,
        unitId: r.room.responsibleUnitId,
        originalDate: startParts.dateStr,
        originalDayOfWeek: startParts.dayOfWeek,
        originalStartTime: startParts.timeStr,
        originalEndTime: endParts.timeStr,
        mismatchReason: reason,
        status: "PENDING_REVIEW",
      },
    });
    flaggedReservations++;
  }

  return {
    scannedShared: sharedSlots.length,
    scannedReservations: reservations.length,
    flaggedShared,
    flaggedReservations,
  };
}

function canReviewMigration(user: SessionUser, facultyId: string | null, unitId: string | null): boolean {
  if (user.role === "RECTORATE") return true;
  if ((user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") && user.facultyId) {
    return facultyId === user.facultyId;
  }
  if (user.role === "DEPT_HEAD" && user.unitId) {
    return unitId === user.unitId;
  }
  return false;
}

export async function listLegacyTimetableMismatches(user: SessionUser) {
  const canAccess =
    user.role === "RECTORATE" ||
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "DEPT_HEAD";

  if (!canAccess) {
    return { ok: false as const, status: 403, message: "Forbidden" };
  }

  await scanLegacyTimetableMismatches();

  const where =
    user.role === "RECTORATE"
      ? {}
      : user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER"
        ? { facultyId: user.facultyId || "__none__" }
        : { unitId: user.unitId || "__none__" };

  const items = await prisma.timetableSlotMigrationItem.findMany({
    where,
    orderBy: [{ status: "asc" }, { roomCode: "asc" }, { originalDate: "asc" }],
  });

  const { slots } = await getTimetableGridConfig();
  return { ok: true as const, status: 200, items, slots };
}

/**
 * Authorized review workflow for legacy slot mismatches:
 * - REMAP: validates chosen grid slot & updates live row in a transaction (preserving original* for revert).
 * - KEEP_LEGACY: acknowledges the confirmed class without changing times.
 * - REVERT: restores exact originalStartTime / originalEndTime back onto the live record.
 */
export async function reviewLegacyTimetableMismatch(
  actor: SessionUser,
  params: {
    itemId: string;
    action: "REMAP" | "KEEP_LEGACY" | "REVERT";
    targetStartTime?: string;
    targetEndTime?: string;
    notes?: string;
  }
) {
  const item = await prisma.timetableSlotMigrationItem.findUnique({
    where: { id: params.itemId },
  });
  if (!item) {
    return { ok: false as const, status: 404, message: "Migration item not found." };
  }

  const dummyRoomTarget = {
    ownerScope: item.facultyId ? ("FACULTY" as const) : ("RECTORATE" as const),
    facultyId: item.facultyId,
    responsibleUnitId: item.unitId,
  };
  const scope = await resolveUserScope(actor);
  const inScope =
    dummyRoomTarget.ownerScope === "RECTORATE"
      ? scope.hasCentralAccess
      : Boolean(scope.facultyId && dummyRoomTarget.facultyId === scope.facultyId);
  if (!inScope) {
    await logSecurityAudit({
      actorId: actor.id,
      action: "ACCESS_DENIED",
      entityType: "TimetableMigrationReview",
      entityId: item.id,
      scopeSummary: `${actor.role}:${scope.facultyId ?? "none"}`,
      reason: "Out-of-scope timetable migration review",
    });
    return { ok: false as const, status: 404, message: "Migration item not found." };
  }

  const hasPermission =
    canManageRoomRegister(actor, dummyRoomTarget) ||
    canReviewMigration(actor, item.facultyId, item.unitId);

  if (!hasPermission) {
    return { ok: false as const, status: 403, message: "Forbidden to review this migration item." };
  }

  if (params.action === "KEEP_LEGACY") {
    const updated = await prisma.$transaction(async (tx) => {
      const res = await tx.timetableSlotMigrationItem.update({
        where: { id: item.id },
        data: {
          status: "KEPT_AS_LEGACY",
          reviewedById: actor.id,
          reviewedAt: new Date(),
          reviewNotes: params.notes ?? null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "TIMETABLE_MIGRATION_KEPT_LEGACY",
          entityType: item.entityType,
          entityId: item.entityId,
          details: { itemId: item.id, original: `${item.originalStartTime}-${item.originalEndTime}` },
        },
      });
      return res;
    });
    return { ok: true as const, status: 200, item: updated };
  }

  if (params.action === "REVERT") {
    const updated = await prisma.$transaction(async (tx) => {
      if (item.entityType === "SHARED_ALLOCATION_SLOT") {
        await tx.sharedAllocationSlot.update({
          where: { id: item.entityId },
          data: {
            startTime: item.originalStartTime,
            endTime: item.originalEndTime,
          },
        });
      } else if (item.entityType === "RESERVATION" && item.originalDate) {
        await tx.reservation.update({
          where: { id: item.entityId },
          data: {
            startTime: parseAlgiersDateTime(item.originalDate, item.originalStartTime),
            endTime: parseAlgiersDateTime(item.originalDate, item.originalEndTime),
          },
        });
      }

      const res = await tx.timetableSlotMigrationItem.update({
        where: { id: item.id },
        data: {
          status: "REVERTED",
          reviewedById: actor.id,
          reviewedAt: new Date(),
          reviewNotes: params.notes ?? "Reverted to original times",
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "TIMETABLE_MIGRATION_REVERTED",
          entityType: item.entityType,
          entityId: item.entityId,
          details: {
            restoredStart: item.originalStartTime,
            restoredEnd: item.originalEndTime,
          },
        },
      });
      return res;
    });
    return { ok: true as const, status: 200, item: updated };
  }

  // REMAP
  if (!params.targetStartTime || !params.targetEndTime) {
    return { ok: false as const, status: 400, message: "targetStartTime and targetEndTime are required." };
  }

  const mode = item.entityType === "SHARED_ALLOCATION_SLOT" ? "SHARED_BLOCK" : "SINGLE_CLASS";
  const check = await validateAcademicTimetableInterval({
    startTime: params.targetStartTime,
    endTime: params.targetEndTime,
    mode,
  });
  if (!check.ok) {
    return { ok: false as const, status: 400, ruleId: check.ruleId, message: check.reason };
  }

  if (item.entityType === "RESERVATION" && item.originalDate) {
    const resRow = await prisma.reservation.findUnique({
      where: { id: item.entityId },
      include: { room: true },
    });
    if (!resRow) return { ok: false as const, status: 404, message: "Reservation not found." };

    const newStart = parseAlgiersDateTime(item.originalDate, params.targetStartTime);
    const newEnd = parseAlgiersDateTime(item.originalDate, params.targetEndTime);
    const openOk = await checkBuildingOpeningWindow({
      buildingId: resRow.room.buildingId,
      roomId: resRow.roomId,
      facultyId: resRow.room.facultyId,
      start: newStart,
      end: newEnd,
    });
    if (!openOk.ok) {
      return { ok: false as const, status: 400, ruleId: openOk.ruleId, message: openOk.reason };
    }

    const overlap = await prisma.reservation.findFirst({
      where: {
        id: { not: resRow.id },
        roomId: resRow.roomId,
        status: ReservationStatus.CONFIRMED,
        startTime: { lt: newEnd },
        endTime: { gt: newStart },
      },
    });
    if (overlap) {
      return {
        ok: false as const,
        status: 409,
        ruleId: "RG-08",
        message: `RG-08: Target slot conflicts with confirmed booking ${overlap.referenceCode}.`,
      };
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.reservation.update({
        where: { id: resRow.id },
        data: { startTime: newStart, endTime: newEnd },
      });
      const rec = await tx.timetableSlotMigrationItem.update({
        where: { id: item.id },
        data: {
          status: "REMAPPED",
          proposedStartTime: params.targetStartTime,
          proposedEndTime: params.targetEndTime,
          reviewedById: actor.id,
          reviewedAt: new Date(),
          reviewNotes: params.notes ?? null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "TIMETABLE_MIGRATION_REMAPPED",
          entityType: "RESERVATION",
          entityId: resRow.id,
          details: {
            from: `${item.originalStartTime}-${item.originalEndTime}`,
            to: `${params.targetStartTime}-${params.targetEndTime}`,
          },
        },
      });
      return rec;
    });
    return { ok: true as const, status: 200, item: updated };
  }

  if (item.entityType === "SHARED_ALLOCATION_SLOT") {
    const slotRow = await prisma.sharedAllocationSlot.findUnique({
      where: { id: item.entityId },
    });
    if (!slotRow) return { ok: false as const, status: 404, message: "Shared slot not found." };

    const overlap = await prisma.sharedAllocationSlot.findFirst({
      where: {
        id: { not: slotRow.id },
        allocationId: slotRow.allocationId,
        dayOfWeek: slotRow.dayOfWeek,
        startTime: { lt: params.targetEndTime },
        endTime: { gt: params.targetStartTime },
      },
    });
    if (overlap) {
      return {
        ok: false as const,
        status: 409,
        ruleId: "RG-02",
        message: `RG-02: Target window overlaps existing shared slot ${overlap.startTime}-${overlap.endTime}.`,
      };
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.sharedAllocationSlot.update({
        where: { id: slotRow.id },
        data: { startTime: params.targetStartTime!, endTime: params.targetEndTime! },
      });
      const rec = await tx.timetableSlotMigrationItem.update({
        where: { id: item.id },
        data: {
          status: "REMAPPED",
          proposedStartTime: params.targetStartTime,
          proposedEndTime: params.targetEndTime,
          reviewedById: actor.id,
          reviewedAt: new Date(),
          reviewNotes: params.notes ?? null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "TIMETABLE_MIGRATION_REMAPPED",
          entityType: "SHARED_ALLOCATION_SLOT",
          entityId: slotRow.id,
          details: {
            from: `${item.originalStartTime}-${item.originalEndTime}`,
            to: `${params.targetStartTime}-${params.targetEndTime}`,
          },
        },
      });
      return rec;
    });
    return { ok: true as const, status: 200, item: updated };
  }

  return { ok: false as const, status: 400, message: "Unsupported migration entityType." };
}
