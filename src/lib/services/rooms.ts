import { prisma } from "../prisma";
import { canAllocateRoom, type SessionUser } from "../permissions";
import { emitPatrexEvent } from "../events";
import { logSecurityAudit, resolveUserScope } from "../policy";

/**
 * Exam capacity rule (M1): defaults to 50% of nominal capacity rounded down via Math.floor.
 */
export function computeExamCapacity(normalCapacity: number): number {
  return Math.max(1, Math.floor(Math.max(1, normalCapacity) * 0.5));
}

/**
 * Capacity-fit ranking for room search (SA-03) and alternative room proposals (RE-03):
 * 1. Rooms that fit within normalCapacity are preferred over rooms that only fit under maxCapacity.
 * 2. Among normalCapacity fits, prefer the fewest spare seats (normalCapacity - headcount).
 * 3. Among overflow fits (normalCapacity < headcount <= maxCapacity), prefer smallest overflow.
 */
export function rankRoomsByCapacityFit<
  T extends { normalCapacity: number; maxCapacity: number; code: string }
>(rooms: T[], headcount: number): T[] {
  const hc = Math.max(1, headcount);
  return [...rooms]
    .filter((r) => r.maxCapacity >= hc)
    .sort((a, b) => {
      const aNormalFit = a.normalCapacity >= hc;
      const bNormalFit = b.normalCapacity >= hc;
      if (aNormalFit !== bNormalFit) return aNormalFit ? -1 : 1;

      if (aNormalFit && bNormalFit) {
        const spareA = a.normalCapacity - hc;
        const spareB = b.normalCapacity - hc;
        if (spareA !== spareB) return spareA - spareB;
      } else {
        const overflowA = hc - a.normalCapacity;
        const overflowB = hc - b.normalCapacity;
        if (overflowA !== overflowB) return overflowA - overflowB;
        const maxSpareA = a.maxCapacity - hc;
        const maxSpareB = b.maxCapacity - hc;
        if (maxSpareA !== maxSpareB) return maxSpareA - maxSpareB;
      }

      return a.code.localeCompare(b.code);
    });
}

export interface AllocateRoomResult {
  ok: boolean;
  status: number;
  code?: string;
  messageKey?: string;
  message?: string;
  details?: {
    pendingCount?: number;
    futureConfirmedCount?: number;
  };
  room?: unknown;
}

/**
 * Assigns or unassigns a room to a department within the same faculty.
 * Blocks reassignment/deallocation if the room has pending requests or future confirmed bookings.
 */
export async function allocateRoom(params: {
  actor: SessionUser;
  roomId: string;
  targetUnitId: string | null;
  reason?: string;
}): Promise<AllocateRoomResult> {
  const txResult = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${params.roomId}))`;

    const room = await tx.room.findUnique({
      where: { id: params.roomId },
      include: {
        faculty: true,
        responsibleUnit: true,
      },
    });
    if (!room) {
      return { ok: false, status: 404, code: "ROOM_NOT_FOUND", messageKey: "errors.roomNotFound" };
    }

    const scope = await resolveUserScope(params.actor);
    const inActorRoomScope =
      scope.hasCentralAccess && room.ownerScope === "RECTORATE"
        ? true
        : Boolean(scope.facultyId && room.facultyId === scope.facultyId);
    if (!inActorRoomScope) {
      await logSecurityAudit({
        actorId: params.actor.id,
        action: "ACCESS_DENIED",
        entityType: "RoomAllocation",
        entityId: room.id,
        scopeSummary: `${params.actor.role}:${scope.facultyId ?? "none"}`,
        reason: "Out-of-scope room allocation target",
      });
      return { ok: false, status: 404, code: "ROOM_NOT_FOUND", messageKey: "errors.roomNotFound" };
    }

    const targetUnit = params.targetUnitId
      ? await tx.organizationalUnit.findUnique({
          where: { id: params.targetUnitId },
          include: { faculty: true },
        })
      : null;

    if (params.targetUnitId && !targetUnit) {
      return { ok: false, status: 404, code: "UNIT_NOT_FOUND", message: "Target department not found" };
    }

    const perm = canAllocateRoom(params.actor, room, targetUnit);
    if (!perm.allowed) {
      return {
        ok: false,
        status: 403,
        code:
          perm.reasonKey === "errors.crossFacultyAllocationForbidden"
            ? "CROSS_FACULTY_ALLOCATION"
            : perm.reasonKey === "errors.allocationRequiresDepartment"
              ? "ALLOCATION_REQUIRES_DEPARTMENT"
              : "FORBIDDEN",
        messageKey: perm.reasonKey || "errors.forbidden",
        message:
          perm.reasonKey === "errors.crossFacultyAllocationForbidden"
            ? "Cannot allocate a room to a department outside its faculty"
            : perm.reasonKey === "errors.allocationRequiresDepartment"
              ? "Rooms can only be allocated to a department unit"
              : "Forbidden",
      };
    }

    const normalizedTargetId = params.targetUnitId || null;
    if (room.responsibleUnitId === normalizedTargetId) {
      return { ok: true, status: 200, room };
    }

    // Do not silently delete, cancel, or transfer existing reservations:
    // Block reassignment or deallocation while pending requests or future confirmed bookings exist.
    const now = new Date();
    const [pendingCount, futureConfirmedCount] = await Promise.all([
      tx.reservation.count({
        where: { roomId: room.id, status: "REQUESTED" },
      }),
      tx.reservation.count({
        where: {
          roomId: room.id,
          status: "CONFIRMED",
          endTime: { gt: now },
        },
      }),
    ]);

    if (pendingCount > 0 || futureConfirmedCount > 0) {
      return {
        ok: false,
        status: 409,
        code: "ROOM_ALLOCATION_BLOCKED_ACTIVE_BOOKINGS",
        messageKey: "errors.allocationBlockedActiveBookings",
        message: `Cannot change room allocation while ${pendingCount} pending request(s) and ${futureConfirmedCount} future confirmed booking(s) exist.`,
        details: { pendingCount, futureConfirmedCount },
      };
    }

    const updated = await tx.room.update({
      where: { id: room.id },
      data: {
        responsibleUnitId: normalizedTargetId,
      },
      include: {
        faculty: true,
        responsibleUnit: true,
      },
    });

    await tx.roomAllocationHistory.create({
      data: {
        roomId: room.id,
        fromUnitId: room.responsibleUnitId,
        toUnitId: normalizedTargetId,
        actorId: params.actor.id,
        reason:
          params.reason?.trim() ||
          (normalizedTargetId
            ? `Allocated to ${targetUnit?.code}`
            : "Deallocated (returned to faculty pool)"),
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: params.actor.id,
        action: normalizedTargetId ? "ROOM_ALLOCATED" : "ROOM_DEALLOCATED",
        entityType: "Room",
        entityId: room.id,
        details: {
          roomCode: room.code,
          fromUnitId: room.responsibleUnitId,
          toUnitId: normalizedTargetId,
          toUnitCode: targetUnit?.code ?? null,
          reason: params.reason ?? null,
        },
      },
    });

    return { ok: true, status: 200, room: updated };
  });

  if (txResult.ok) {
    emitPatrexEvent({ type: "room.allocationUpdated", roomId: params.roomId });
  }

  return txResult;
}
