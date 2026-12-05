import type { UserScope } from "./scope";

/**
 * Field-level minimization across entities so no personal identity, private reason,
 * financial cost, contract detail, or internal staff assignment leaks beyond role/scope.
 */

export function sanitizeRoomForScope<
  T extends {
    responsibleUnitId?: string | null;
    facultyId?: string | null;
    ownerScope?: string;
    estimatedValue?: unknown;
    hourlyRateDzd?: unknown;
    notes?: unknown;
    responsibleStaff?: unknown;
    responsibleStaffId?: unknown;
    inventoryItems?: unknown[];
    plans?: unknown[];
    allocationHistories?: unknown[];
    maintenanceTickets?: unknown[];
    semesterAllocations?: Array<{ status?: string; assignedUnitId?: string | null; [k: string]: unknown }>;
    sharedSlots?: Array<{ unitId?: string | null; [k: string]: unknown }>;
    _count?: Record<string, unknown>;
    [k: string]: unknown;
  },
>(room: T, scope: UserScope) {
  const role = scope.user.role;
  const isFacultyManager =
    (role === "FACULTY" || role === "FACULTY_ROOM_MANAGER") &&
    room.ownerScope !== "RECTORATE" &&
    room.facultyId === scope.facultyId;
  const isRectorateCentral = role === "RECTORATE" && room.ownerScope === "RECTORATE";
  const isUnitManager =
    (role === "DEPT_HEAD" || role === "LAB_DIRECTOR") &&
    room.responsibleUnitId != null &&
    scope.activeUnitIds.includes(room.responsibleUnitId);
  const canSeeValuation = isFacultyManager || isRectorateCentral;
  const canSeeStaffPII = isFacultyManager || isRectorateCentral || isUnitManager;
  const canSeeInventory =
    isFacultyManager ||
    isRectorateCentral ||
    isUnitManager ||
    (role === "MAINTENANCE_MANAGER" && (room.facultyId === scope.facultyId || room.ownerScope === "RECTORATE"));

  const cloned: Record<string, unknown> = { ...room };

  if (!canSeeValuation) {
    delete cloned.estimatedValue;
    delete cloned.hourlyRateDzd;
    delete cloned.notes;
  }

  if (!canSeeStaffPII) {
    delete cloned.responsibleStaff;
    delete cloned.responsibleStaffId;
  }

  if (!canSeeInventory) {
    delete cloned.inventoryItems;
    delete cloned.plans;
    delete cloned.allocationHistories;
    if (cloned._count && typeof cloned._count === "object") {
      const nextCount = { ...(cloned._count as Record<string, unknown>) };
      delete nextCount.inventoryItems;
      cloned._count = nextCount;
    }
  }

  if (Array.isArray(room.semesterAllocations)) {
    cloned.semesterAllocations = isFacultyManager
      ? room.semesterAllocations
      : room.semesterAllocations.filter(
          (a) =>
            a.status === "PUBLISHED" &&
            (isRectorateCentral || (a.assignedUnitId && scope.activeUnitIds.includes(a.assignedUnitId)))
        );
  }

  if (Array.isArray(room.sharedSlots)) {
    cloned.sharedSlots = isFacultyManager
      ? room.sharedSlots
      : room.sharedSlots.filter((s) => s.unitId && scope.activeUnitIds.includes(s.unitId));
  }

  if (Array.isArray(room.maintenanceTickets)) {
    cloned.maintenanceTickets = room.maintenanceTickets.map((tk) =>
      minimizeMaintenanceTicket(tk as Record<string, unknown>, scope)
    );
  }

  return cloned;
}

export function canViewReservationIdentity(
  reservation: {
    requesterId: string;
    room?: { ownerScope?: string; facultyId?: string | null; responsibleUnitId?: string | null };
  },
  scope: UserScope
): boolean {
  if (reservation.requesterId === scope.user.id) return true;
  const role = scope.user.role;
  const room = reservation.room;
  if (!room) return false;
  if (role === "RECTORATE") return room.ownerScope === "RECTORATE";
  if (role === "FACULTY") return room.ownerScope !== "RECTORATE" && room.facultyId === scope.facultyId;
  if (role === "FACULTY_ROOM_MANAGER") {
    return (
      room.ownerScope !== "RECTORATE" &&
      room.facultyId === scope.facultyId &&
      room.responsibleUnitId === null
    );
  }
  if (role === "DEPT_HEAD" || role === "LAB_DIRECTOR") {
    return room.responsibleUnitId !== null && room.responsibleUnitId !== undefined && scope.activeUnitIds.includes(room.responsibleUnitId);
  }
  return false;
}

export function minimizeReservationForScope<
  T extends {
    id: string;
    referenceCode?: string;
    requesterId: string;
    purpose?: string | null;
    decisionReason?: string | null;
    requester?: unknown;
    decidedBy?: unknown;
    room?: { ownerScope?: string; facultyId?: string | null; responsibleUnitId?: string | null };
    [k: string]: unknown;
  },
>(res: T, scope: UserScope) {
  const fullAccess = canViewReservationIdentity(res, scope);
  if (fullAccess) return res;

  return {
    ...res,
    referenceCode: undefined,
    purpose: "Occupied / Occupé",
    decisionReason: null,
    requester: undefined,
    decidedBy: undefined,
    anonymized: true,
  };
}

export function minimizeMaintenanceTicket<T extends Record<string, unknown>>(
  ticket: T,
  scope: UserScope
) {
  const role = scope.user.role;
  const canSeeCosts = role === "MAINTENANCE_MANAGER" || role === "FACULTY" || (role === "RECTORATE" && (ticket.room as { ownerScope?: string } | undefined)?.ownerScope === "RECTORATE");
  const canSeeStaffAndContracts = role === "MAINTENANCE_MANAGER" || role === "FACULTY" || role === "RECTORATE";
  const isStudent = role === "STUDENT";
  const isAgent = role === "MAINTENANCE_AGENT" || role === "ATS_STAFF";

  const out: Record<string, unknown> = { ...ticket };

  if (!canSeeCosts) {
    delete out.quoteAmount;
    delete out.quoteCurrency;
    delete out.actualCost;
    delete out.r7Decision;
    delete out.r7DecisionNote;
    delete out.r7DecidedById;
    delete out.r7DecidedBy;
    delete out.r7DecidedAt;
    delete out.providerName;
    delete out.providerType;
  }

  if (isStudent || isAgent) {
    // Agents & student reporters never receive private affected-reservation purposes or requester PII
    delete out.affectedReservations;
  }

  if (isStudent) {
    delete out.reporter;
    delete out.assignedAgent;
    delete out.acceptedBy;
    delete out.closedBy;
    if (Array.isArray(out.timelines)) {
      out.timelines = (out.timelines as Array<Record<string, unknown>>).map((tl) => ({
        id: tl.id,
        status: tl.status,
        progressPercent: tl.progressPercent,
        createdAt: tl.createdAt,
        note: "Status update",
      }));
    }
  } else if (!canSeeStaffAndContracts && out.reporter && typeof out.reporter === "object") {
    const rep = out.reporter as Record<string, unknown>;
    out.reporter = { id: rep.id, role: rep.role };
  }

  return out;
}

export function minimizeInventoryItemForScope<T extends Record<string, unknown>>(
  item: T,
  scope: UserScope
) {
  const role = scope.user.role;
  const canSeeFinancialAndHistory =
    role === "FACULTY" || role === "FACULTY_ROOM_MANAGER" || role === "RECTORATE" || role === "MAINTENANCE_MANAGER";
  const out: Record<string, unknown> = { ...item };
  if (!canSeeFinancialAndHistory) {
    delete out.acquisitionCost;
    delete out.estimatedValue;
    if (Array.isArray(out.movements)) {
      out.movements = (out.movements as Array<Record<string, unknown>>).map((m) => ({
        id: m.id,
        fromRoomId: m.fromRoomId,
        toRoomId: m.toRoomId,
        movedAt: m.movedAt,
      }));
    }
  }
  return out;
}

/**
 * Small-group privacy threshold (default n < 3): suppresses counts/metrics that would
 * identify a single room or person in aggregate tables (e.g., 1-room faculties).
 */
export function applySmallGroupSuppression<
  T extends { roomsCount?: number; totalReservations?: number; [k: string]: unknown },
>(rows: T[], threshold: number): Array<T & { suppressedForPrivacy?: boolean }> {
  const minThreshold = Math.max(2, threshold || 3);
  return rows.map((row) => {
    const count = Number(row.roomsCount ?? 0);
    if (count > 0 && count < minThreshold) {
      return {
        ...row,
        suppressedForPrivacy: true,
        bookedHours: null,
        usedHours: null,
        occupancyRate: null,
        actualOccupancyRate: null,
        underusedCount: null,
        utilizationEfficiency: null,
        totalReservations: null,
      };
    }
    return { ...row, suppressedForPrivacy: false };
  });
}
