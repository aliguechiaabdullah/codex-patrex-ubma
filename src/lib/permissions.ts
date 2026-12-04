import { ReservationStatus, UnitType, UsageType, UserRole } from "@prisma/client";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  fullNameAr: string | null;
  role: UserRole;
  unitId: string | null;
  unitCode: string | null;
  unitType: UnitType | null;
  facultyId: string | null;
  facultyCode: string | null;
  locale: string;
}

export interface RoomScopeTarget {
  facultyId: string;
  responsibleUnitId: string | null;
  responsibleStaffId?: string | null;
}

export function isStaffRole(role: UserRole): boolean {
  return (
    role === "ATS_STAFF" ||
    role === "DEPT_HEAD" ||
    role === "FACULTY" ||
    role === "RECTORATE" ||
    role === "LAB_DIRECTOR"
  );
}

/**
 * Checks whether an ATS staff member manages/works in the room's scope.
 * Faculty-level SERVICE / FACULTY_ADMIN ATS users are scoped to their own faculty only.
 * Department/unit-level ATS users are scoped to their unit or direct room assignment.
 */
export function isWithinAtsScope(user: SessionUser, room: RoomScopeTarget): boolean {
  if (user.role !== "ATS_STAFF") return false;
  if (user.facultyId && room.facultyId !== user.facultyId) return false;

  if (user.unitType === "SERVICE" || user.unitType === "FACULTY_ADMIN") {
    return user.facultyId !== null && room.facultyId === user.facultyId;
  }
  return (
    (user.unitId !== null && room.responsibleUnitId === user.unitId) ||
    room.responsibleStaffId === user.id
  );
}

/**
 * Legacy helper kept for scoped unit/faculty checks. Never returns true for RECTORATE.
 */
export function isWithinRoomScope(user: SessionUser, room: RoomScopeTarget): boolean {
  if (user.role === "RECTORATE") return false;
  if (user.role === "FACULTY") {
    return user.facultyId !== null && room.facultyId === user.facultyId;
  }
  if (user.role === "ATS_STAFF") {
    return isWithinAtsScope(user, room);
  }
  if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR") {
    return user.unitId !== null && room.responsibleUnitId === user.unitId;
  }
  return false;
}

/**
 * Allocation answers: "Which department manages this room?"
 * Only FACULTÉ / N2 can allocate/deallocate rooms, and strictly within its own faculty
 * to a DEPARTMENT unit belonging to that same faculty.
 */
export function canAllocateRoom(
  user: SessionUser,
  room: { facultyId: string },
  targetUnit?: { id: string; facultyId: string; type: UnitType } | null
): { allowed: boolean; reasonKey?: string } {
  if (user.role !== "FACULTY" || !user.facultyId || room.facultyId !== user.facultyId) {
    return { allowed: false, reasonKey: "errors.forbidden" };
  }
  if (targetUnit) {
    if (targetUnit.facultyId !== room.facultyId) {
      return { allowed: false, reasonKey: "errors.crossFacultyAllocationForbidden" };
    }
    if (targetUnit.type !== "DEPARTMENT") {
      return { allowed: false, reasonKey: "errors.allocationRequiresDepartment" };
    }
  }
  return { allowed: true };
}

export function canCreateRoomInFaculty(user: SessionUser, buildingFacultyId: string): boolean {
  return user.role === "FACULTY" && user.facultyId !== null && user.facultyId === buildingFacultyId;
}

/**
 * Department heads can manage operational room details ONLY for rooms allocated to their own department.
 * ATS staff can update maintenance status / physical condition fields within their faculty scope.
 * Faculty allocates rooms (via dedicated allocation endpoint) rather than mutating department bookings/ops.
 * Rectorate is strictly read-only analytics.
 */
export function canEditRoomDetails(user: SessionUser, room: RoomScopeTarget): boolean {
  if (user.role === "DEPT_HEAD") {
    return user.unitId !== null && room.responsibleUnitId === user.unitId;
  }
  if (user.role === "ATS_STAFF") {
    return isWithinAtsScope(user, room);
  }
  return false;
}

export function canCreateOrEditRoom(user: SessionUser, room?: RoomScopeTarget): boolean {
  if (!room) {
    return user.role === "FACULTY";
  }
  return canEditRoomDetails(user, room);
}

/**
 * Checks whether a user (or external API client) is allowed to submit a booking request
 * for a room and usage type.
 * - Unallocated rooms (responsibleUnitId === null) are NOT requestable.
 * - FACULTY, RECTORATE, and ATS_STAFF cannot create bookings.
 * - STUDENT can request ONLY FREE_USE on freeUseEligible allocated rooms.
 */
export function canRequestUsageType(
  user: SessionUser,
  usageType: UsageType,
  room: {
    freeUseEligible: boolean;
    externalRentEligible?: boolean;
    responsibleUnitId: string | null;
    facultyId?: string;
  },
  options?: { isApiClient?: boolean }
): { allowed: boolean; code?: string; reasonKey?: string } {
  if (
    !options?.isApiClient &&
    (user.role === "FACULTY" || user.role === "RECTORATE" || user.role === "ATS_STAFF")
  ) {
    return {
      allowed: false,
      code: "ROLE_CANNOT_BOOK",
      reasonKey: "errors.roleCannotBook",
    };
  }

  if (!room.responsibleUnitId) {
    return {
      allowed: false,
      code: "ROOM_UNALLOCATED",
      reasonKey: "errors.roomUnallocated",
    };
  }

  if (usageType === "EXTERNAL_RENTAL" && room.externalRentEligible === false) {
    return {
      allowed: false,
      code: "FORBIDDEN_USAGE_TYPE",
      reasonKey: "errors.roomNotExternalRentEligible",
    };
  }

  if (user.role === "STUDENT") {
    if (usageType !== "FREE_USE") {
      return {
        allowed: false,
        code: "FORBIDDEN_USAGE_TYPE",
        reasonKey: "errors.studentFreeUseOnly",
      };
    }
    if (!room.freeUseEligible) {
      return {
        allowed: false,
        code: "FORBIDDEN_USAGE_TYPE",
        reasonKey: "errors.roomNotFreeUseEligible",
      };
    }
  }

  return { allowed: true };
}

/**
 * Booking approval / refusal:
 * ONLY CHEF DE DÉPARTEMENT / N1 of the room's currently assigned department.
 * Faculty, Rectorate, ATS, Teachers, Students, and other department heads CANNOT approve/refuse.
 */
export function canApproveReservation(user: SessionUser, room: RoomScopeTarget): boolean {
  return (
    user.role === "DEPT_HEAD" &&
    user.unitId !== null &&
    room.responsibleUnitId !== null &&
    room.responsibleUnitId === user.unitId
  );
}

/**
 * Higher-priority conflict arbitration:
 * Flagged for the assigned department head's review ONLY.
 * Never escalated to Faculty or Rectorate.
 */
export function canArbitrateReservation(
  user: SessionUser,
  _arbitrationScope: string | null | undefined,
  room: RoomScopeTarget
): boolean {
  return canApproveReservation(user, room);
}

/**
 * Reservation read-access control:
 * - RECTORATE: NEVER reads individual bookings or requester identities.
 * - FACULTY: Read-only within own faculty.
 * - DEPT_HEAD: Own department's allocated rooms OR own submitted requests.
 * - TEACHER / STUDENT / LAB_DIRECTOR / ATS_STAFF: Only own submitted requests (or own unit for LAB_DIRECTOR).
 */
export function canReadReservation(
  user: SessionUser,
  reservation: {
    requesterId: string;
    status: ReservationStatus;
    room: RoomScopeTarget;
  }
): boolean {
  if (user.role === "RECTORATE") return false;
  if (user.role === "FACULTY") {
    return user.facultyId !== null && reservation.room.facultyId === user.facultyId;
  }
  if (user.role === "DEPT_HEAD") {
    return (
      (user.unitId !== null && reservation.room.responsibleUnitId === user.unitId) ||
      reservation.requesterId === user.id
    );
  }
  if (user.role === "LAB_DIRECTOR") {
    return (
      (user.unitId !== null && reservation.room.responsibleUnitId === user.unitId) ||
      reservation.requesterId === user.id
    );
  }
  return reservation.requesterId === user.id;
}

export function canCancelReservation(
  user: SessionUser,
  reservation: { requesterId: string; room: RoomScopeTarget }
): boolean {
  if (user.role === "RECTORATE" || user.role === "FACULTY" || user.role === "ATS_STAFF") {
    return false;
  }
  if (reservation.requesterId === user.id) return true;
  return canApproveReservation(user, reservation.room);
}

export function canReportFault(user: SessionUser): boolean {
  return user.role !== "RECTORATE";
}

export function canManageMaintenance(user: SessionUser, room: RoomScopeTarget): boolean {
  return isWithinAtsScope(user, room);
}

export function canReadMaintenanceTicket(
  user: SessionUser,
  ticket: { reporterId: string; room: RoomScopeTarget }
): boolean {
  if (user.role === "RECTORATE") return false;
  if (user.role === "ATS_STAFF") return isWithinAtsScope(user, ticket.room);
  if (user.role === "FACULTY") {
    return user.facultyId !== null && ticket.room.facultyId === user.facultyId;
  }
  if (user.role === "DEPT_HEAD") {
    return (
      ticket.reporterId === user.id ||
      (user.unitId !== null && ticket.room.responsibleUnitId === user.unitId)
    );
  }
  if (user.role === "LAB_DIRECTOR") {
    return (
      ticket.reporterId === user.id ||
      (user.unitId !== null && ticket.room.responsibleUnitId === user.unitId)
    );
  }
  return ticket.reporterId === user.id;
}

export function canViewMaintenanceCosts(user: SessionUser, room?: RoomScopeTarget): boolean {
  if (user.role === "ATS_STAFF") {
    return room ? isWithinAtsScope(user, room) : true;
  }
  if (user.role === "LAB_DIRECTOR") {
    return room ? user.unitId !== null && room.responsibleUnitId === user.unitId : true;
  }
  return false;
}

export function canApproveR7Quote(user: SessionUser, room?: RoomScopeTarget): boolean {
  if (user.role !== "ATS_STAFF") return false;
  return room ? isWithinAtsScope(user, room) : true;
}

export function canViewReports(user: SessionUser): boolean {
  return (
    user.role === "RECTORATE" ||
    user.role === "FACULTY" ||
    user.role === "DEPT_HEAD" ||
    user.role === "ATS_STAFF"
  );
}

export function canManageProperty(user: SessionUser): boolean {
  return user.role === "ATS_STAFF";
}

export function canViewProperty(user: SessionUser): boolean {
  return user.role === "ATS_STAFF" || user.role === "FACULTY";
}

export function canManageContracts(user: SessionUser): boolean {
  return user.role === "ATS_STAFF";
}

export function canEditPrioritySettings(_user: SessionUser): boolean {
  return false;
}

export function canAccessIntegrations(user: SessionUser): boolean {
  return user.role === "ATS_STAFF" || user.role === "DEPT_HEAD";
}
