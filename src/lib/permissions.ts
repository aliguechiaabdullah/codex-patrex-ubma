import { OwnerScope, ReservationStatus, UnitType, UsageType, UserRole } from "@prisma/client";

export interface ActiveDepartmentMembership {
  id: string;
  unitId: string;
  unitCode: string;
  unitName: string;
  unitType: UnitType;
  facultyId: string;
  facultyCode: string;
  membershipRole: string;
  isPrimary: boolean;
  startDate: string | null;
  endDate: string | null;
}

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
  unitIds?: string[];
  memberships?: ActiveDepartmentMembership[];
}

export interface RoomScopeTarget {
  ownerScope?: OwnerScope;
  facultyId: string | null;
  responsibleUnitId: string | null;
  responsibleStaffId?: string | null;
}

export function isStaffRole(role: UserRole): boolean {
  return role !== "STUDENT" && role !== "DEVELOPER";
}

export function isDeveloperRole(role: UserRole): boolean {
  return role === "DEVELOPER";
}

export function isMaintenanceRole(role: UserRole): boolean {
  return role === "MAINTENANCE_MANAGER" || role === "MAINTENANCE_AGENT";
}

export function isA3RoomManager(role: UserRole): boolean {
  return role === "FACULTY_ROOM_MANAGER";
}

export function isUnresolvedLegacyAts(role: UserRole): boolean {
  return role === "ATS_STAFF";
}

export function isSameFacultyRoom(user: SessionUser, room: RoomScopeTarget): boolean {
  return (
    room.ownerScope !== "RECTORATE" &&
    user.facultyId !== null &&
    room.facultyId !== null &&
    room.facultyId === user.facultyId
  );
}

/**
 * Scope check for maintenance roles (MAINTENANCE_MANAGER & MAINTENANCE_AGENT):
 * scoped to their faculty (or all faculties if unitType is RECTORATE).
 */
export function isWithinMaintenanceScope(user: SessionUser, room: RoomScopeTarget): boolean {
  if (!isMaintenanceRole(user.role)) return false;
  if (user.unitType === "RECTORATE") return room.ownerScope === "RECTORATE";
  return isSameFacultyRoom(user, room);
}

/**
 * M1 Space Register & Inventory management scope:
 * - FACULTY_ROOM_MANAGER & FACULTY (N2): own faculty rooms & inventory
 * - RECTORATE (N3): central (ownerScope === RECTORATE) rooms & inventory
 */
export function canManageRoomRegister(user: SessionUser, room: RoomScopeTarget): boolean {
  if (user.role === "RECTORATE") {
    return room.ownerScope === "RECTORATE";
  }
  if (user.role === "FACULTY_ROOM_MANAGER" || user.role === "FACULTY") {
    return isSameFacultyRoom(user, room);
  }
  return false;
}

export function canCreateRoomInScope(
  user: SessionUser,
  target: { ownerScope: OwnerScope; facultyId: string | null }
): boolean {
  if (user.role === "RECTORATE") {
    return target.ownerScope === "RECTORATE";
  }
  if (user.role === "FACULTY_ROOM_MANAGER" || user.role === "FACULTY") {
    return (
      target.ownerScope === "FACULTY" &&
      user.facultyId !== null &&
      target.facultyId === user.facultyId
    );
  }
  return false;
}

export function canManageBuildingSchedule(
  user: SessionUser,
  building: { ownerScope: OwnerScope; facultyId: string | null }
): boolean {
  return canCreateRoomInScope(user, building);
}

export function canManageInventory(user: SessionUser, room: RoomScopeTarget): boolean {
  return canManageRoomRegister(user, room);
}

/**
 * M2 Semester Allocations (W1):
 * - Draft preparation / copy previous semester: FACULTY_ROOM_MANAGER or FACULTY (N2) within own faculty
 * - Validate & Publish: strictly FACULTY (N2) within own faculty
 */
export function canPrepareSemesterDraft(user: SessionUser, facultyId: string): boolean {
  return (
    (user.role === "FACULTY_ROOM_MANAGER" || user.role === "FACULTY") &&
    user.facultyId !== null &&
    user.facultyId === facultyId
  );
}

export function canPublishSemesterAllocation(user: SessionUser, facultyId: string): boolean {
  return (
    user.role === "FACULTY" &&
    user.facultyId !== null &&
    user.facultyId === facultyId
  );
}

/**
 * Legacy helper kept for direct room assignment check (N2 own faculty to DEPARTMENT unit).
 */
export function canAllocateRoom(
  user: SessionUser,
  room: { facultyId: string | null; ownerScope?: OwnerScope },
  targetUnit?: { id: string; facultyId: string; type: UnitType } | null
): { allowed: boolean; reasonKey?: string } {
  if (
    room.ownerScope === "RECTORATE" ||
    user.role !== "FACULTY" ||
    !user.facultyId ||
    room.facultyId !== user.facultyId
  ) {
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
  return canCreateRoomInScope(user, { ownerScope: "FACULTY", facultyId: buildingFacultyId });
}

export function canEditRoomDetails(user: SessionUser, room: RoomScopeTarget): boolean {
  if (canManageRoomRegister(user, room)) return true;
  if (user.role === "DEPT_HEAD") {
    return user.unitId !== null && room.responsibleUnitId === user.unitId;
  }
  return false;
}

export function canCreateOrEditRoom(user: SessionUser, room?: RoomScopeTarget): boolean {
  if (!room) {
    return (
      user.role === "FACULTY_ROOM_MANAGER" ||
      user.role === "FACULTY" ||
      user.role === "RECTORATE"
    );
  }
  return canEditRoomDetails(user, room);
}

/**
 * RG-09 + V2.0 RBAC Booking Eligibility:
 * - A1 STUDENT: NEVER permitted to book (UI or API)
 * - MAINTENANCE_MANAGER / MAINTENANCE_AGENT / legacy ATS_STAFF: NOT permitted to book via role
 * - TEACHER, DEPT_HEAD, LAB_DIRECTOR, FACULTY_ROOM_MANAGER, FACULTY (N2), RECTORATE (N3), R2/R6 API: eligible
 */
export function canRequestUsageType(
  user: SessionUser,
  usageType: UsageType,
  room: {
    freeUseEligible?: boolean;
    externalRentEligible?: boolean;
    ownerScope?: OwnerScope;
    responsibleUnitId: string | null;
    facultyId: string | null;
  },
  options?: { isApiClient?: boolean }
): { allowed: boolean; code?: string; reasonKey?: string } {
  if (user.role === "STUDENT") {
    return {
      allowed: false,
      code: "STUDENT_CANNOT_BOOK",
      reasonKey: "errors.studentCannotBook",
    };
  }

  if (user.role === "DEVELOPER") {
    return {
      allowed: false,
      code: "ROLE_CANNOT_BOOK",
      reasonKey: "errors.roleCannotBook",
    };
  }

  if (
    !options?.isApiClient &&
    (user.role === "MAINTENANCE_MANAGER" ||
      user.role === "MAINTENANCE_AGENT" ||
      user.role === "ATS_STAFF")
  ) {
    return {
      allowed: false,
      code: "ROLE_CANNOT_BOOK",
      reasonKey: "errors.roleCannotBook",
    };
  }

  if (usageType === "EXTERNAL_RENTAL" && room.externalRentEligible === false) {
    return {
      allowed: false,
      code: "FORBIDDEN_USAGE_TYPE",
      reasonKey: "errors.roomNotExternalRentEligible",
    };
  }

  return { allowed: true };
}

/**
 * RG-03 Room Manager Resolution & Non-Self-Approval Safeguard:
 * - Central room (RECTORATE): RECTORATE validates
 * - Assigned room/slot (published unitId): DEPT_HEAD of that unit validates
 * - Unassigned faculty room/slot (FACULTY, unitId === null): FACULTY_ROOM_MANAGER of that faculty validates
 * - Safeguard: actor cannot approve their own booking request (requesterId === actor.id -> forbidden)
 */
export function hasUnitAccess(user: SessionUser, unitId: string | null | undefined): boolean {
  if (!unitId || user.role === "STUDENT" || user.role === "DEVELOPER") return false;
  if (Array.isArray(user.unitIds) && user.unitIds.length > 0) {
    return user.unitIds.includes(unitId);
  }
  return user.unitId !== null && user.unitId === unitId;
}

export function canActAsResolvedRoomManager(
  actor: SessionUser,
  managerTarget: {
    kind: "DEPT_HEAD" | "FACULTY_ROOM_MANAGER" | "RECTORATE";
    unitId: string | null;
    facultyId: string | null;
  },
  requesterId?: string
): { allowed: boolean; reasonKey?: string } {
  if (requesterId && actor.id === requesterId) {
    return { allowed: false, reasonKey: "errors.selfApprovalForbidden" };
  }

  if (managerTarget.kind === "RECTORATE") {
    return actor.role === "RECTORATE"
      ? { allowed: true }
      : { allowed: false, reasonKey: "errors.forbidden" };
  }

  if (managerTarget.kind === "DEPT_HEAD") {
    return actor.role === "DEPT_HEAD" && hasUnitAccess(actor, managerTarget.unitId)
      ? { allowed: true }
      : { allowed: false, reasonKey: "errors.forbidden" };
  }

  // FACULTY_ROOM_MANAGER validates unassigned faculty rooms/slots
  return actor.role === "FACULTY_ROOM_MANAGER" &&
    actor.facultyId !== null &&
    actor.facultyId === managerTarget.facultyId
    ? { allowed: true }
    : { allowed: false, reasonKey: "errors.forbidden" };
}

/**
 * Fallback static room approval check (used for UI affordances; server uses interval-resolved RG-03 manager).
 */
export function canApproveReservation(
  user: SessionUser,
  room: RoomScopeTarget,
  requesterId?: string
): boolean {
  if (requesterId && user.id === requesterId) return false;
  if (room.ownerScope === "RECTORATE") {
    return user.role === "RECTORATE";
  }
  if (room.responsibleUnitId) {
    return user.role === "DEPT_HEAD" && hasUnitAccess(user, room.responsibleUnitId);
  }
  return user.role === "FACULTY_ROOM_MANAGER" && isSameFacultyRoom(user, room);
}

/**
 * RG-08 Arbitration Authority:
 * - Cross-department dispute: ONLY FACULTY (N2) of that faculty
 * - Same-department / unassigned / central: resolved RG-03 manager (and N2 within own faculty)
 * - Safeguard: requester cannot arbitrate their own challenging booking
 */
export function canArbitrateReservation(
  user: SessionUser,
  arbitrationScope: string | null | undefined,
  room: RoomScopeTarget,
  requesterId?: string
): boolean {
  if (requesterId && user.id === requesterId) return false;
  if (arbitrationScope === "N2_CROSS_DEPT") {
    return user.role === "FACULTY" && isSameFacultyRoom(user, room);
  }
  if (canApproveReservation(user, room, requesterId)) return true;
  if (user.role === "FACULTY" && isSameFacultyRoom(user, room)) return true;
  return false;
}

/**
 * Reservation Read Access (RG-03 / RBAC Matrix p.3):
 * - Own requests always readable by requester
 * - DEPT_HEAD: own department rooms
 * - FACULTY_ROOM_MANAGER & FACULTY (N2): own faculty
 * - RECTORATE (N3): central rooms (or aggregate stats via reports; no private non-central requests unless central)
 * - LAB_DIRECTOR: own unit rooms
 */
export function canReadReservation(
  user: SessionUser,
  reservation: {
    requesterId: string;
    status: ReservationStatus;
    room: RoomScopeTarget;
  }
): boolean {
  if (reservation.requesterId === user.id) return true;
  if (user.role === "RECTORATE") {
    return reservation.room.ownerScope === "RECTORATE";
  }
  if (user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") {
    return isSameFacultyRoom(user, reservation.room);
  }
  if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR") {
    return hasUnitAccess(user, reservation.room.responsibleUnitId);
  }
  return false;
}

export function canCancelReservation(
  user: SessionUser,
  reservation: { requesterId: string; room: RoomScopeTarget }
): boolean {
  if (user.role === "STUDENT" || isMaintenanceRole(user.role) || isUnresolvedLegacyAts(user.role)) {
    return false;
  }
  if (reservation.requesterId === user.id) return true;
  return canApproveReservation(user, reservation.room);
}

/**
 * Maintenance Permissions (M5 + RBAC Matrix p.3):
 * - Declaration: ALL authenticated profiles (including STUDENT A1)
 * - Qualification & Scheduling (MA-02): MAINTENANCE_MANAGER within scope (and N2 / central N3)
 * - Execution / Progress / Acceptance / Closure (MA-03): MAINTENANCE_AGENT (and MAINTENANCE_MANAGER)
 */
export function canReportFault(user: SessionUser): boolean {
  return !isUnresolvedLegacyAts(user.role);
}

export function canScheduleMaintenance(user: SessionUser, room: RoomScopeTarget): boolean {
  if (user.role === "MAINTENANCE_MANAGER") {
    return isWithinMaintenanceScope(user, room);
  }
  if (user.role === "RECTORATE" && room.ownerScope === "RECTORATE") return true;
  return false;
}

export function canExecuteMaintenance(user: SessionUser, room: RoomScopeTarget): boolean {
  if (user.role === "MAINTENANCE_AGENT" || user.role === "MAINTENANCE_MANAGER") {
    return isWithinMaintenanceScope(user, room);
  }
  return false;
}

export function canManageMaintenance(user: SessionUser, room: RoomScopeTarget): boolean {
  return canScheduleMaintenance(user, room) || canExecuteMaintenance(user, room);
}

export function canReadMaintenanceTicket(
  user: SessionUser,
  ticket: { reporterId: string; assignedAgentId?: string | null; room: RoomScopeTarget }
): boolean {
  if (user.role === "DEVELOPER" || isUnresolvedLegacyAts(user.role)) return false;
  if (user.role === "STUDENT" || user.role === "TEACHER") {
    return ticket.reporterId === user.id;
  }
  if (user.role === "MAINTENANCE_AGENT") {
    if (!isWithinMaintenanceScope(user, ticket.room)) return false;
    return ticket.assignedAgentId === user.id || ticket.reporterId === user.id;
  }
  if (user.role === "MAINTENANCE_MANAGER") {
    return isWithinMaintenanceScope(user, ticket.room);
  }
  if (user.role === "RECTORATE") {
    return ticket.reporterId === user.id || ticket.room.ownerScope === "RECTORATE";
  }
  if (user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") {
    return isSameFacultyRoom(user, ticket.room);
  }
  if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR") {
    return ticket.reporterId === user.id || hasUnitAccess(user, ticket.room.responsibleUnitId);
  }
  return false;
}

export function canViewMaintenanceCosts(user: SessionUser, room?: RoomScopeTarget): boolean {
  if (user.role === "MAINTENANCE_MANAGER") {
    return room ? isWithinMaintenanceScope(user, room) : true;
  }
  if (user.role === "FACULTY") {
    return room ? isSameFacultyRoom(user, room) : true;
  }
  if (user.role === "RECTORATE") {
    return room ? room.ownerScope === "RECTORATE" : true;
  }
  return false;
}

export function canApproveR7Quote(user: SessionUser, room?: RoomScopeTarget): boolean {
  if (user.role !== "MAINTENANCE_MANAGER") return false;
  return room ? isWithinMaintenanceScope(user, room) : true;
}

export function canViewReports(user: SessionUser): boolean {
  return (
    user.role === "RECTORATE" ||
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "DEPT_HEAD"
  );
}

export function canViewMaintenanceAnalytics(user: SessionUser): boolean {
  return (
    user.role === "MAINTENANCE_MANAGER" ||
    user.role === "FACULTY" ||
    user.role === "RECTORATE"
  );
}

export function canManageProperty(user: SessionUser): boolean {
  return (
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "FACULTY" ||
    user.role === "RECTORATE"
  );
}

export function canViewProperty(user: SessionUser): boolean {
  return (
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "FACULTY" ||
    user.role === "RECTORATE" ||
    user.role === "MAINTENANCE_MANAGER"
  );
}

export function canManageContracts(user: SessionUser): boolean {
  return user.role === "MAINTENANCE_MANAGER";
}

/**
 * N3 Rectorate configures system rules (opening hours, SLAs, lead time, priorities, underused threshold, webhooks).
 */
export function canEditSystemSettings(user: SessionUser): boolean {
  return user.role === "RECTORATE";
}

export function canEditPrioritySettings(user: SessionUser): boolean {
  return canEditSystemSettings(user);
}

export function canGrantCalendarDerogation(user: SessionUser, facultyId: string): boolean {
  return user.role === "FACULTY" && user.facultyId !== null && user.facultyId === facultyId;
}

export function canAccessIntegrations(user: SessionUser): boolean {
  return (
    user.role === "RECTORATE" ||
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "DEPT_HEAD"
  );
}

export function isWithinRoomScope(user: SessionUser, room: RoomScopeTarget): boolean {
  if (user.role === "RECTORATE") return room.ownerScope === "RECTORATE";
  if (user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") {
    return isSameFacultyRoom(user, room);
  }
  if (isMaintenanceRole(user.role)) return isWithinMaintenanceScope(user, room);
  if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR") {
    return hasUnitAccess(user, room.responsibleUnitId);
  }
  return false;
}

export function isWithinAtsScope(user: SessionUser, room: RoomScopeTarget): boolean {
  return isWithinMaintenanceScope(user, room);
}

/**
 * Hierarchical Rooms Navigation permissions (Rooms -> Departments -> Building -> Rooms).
 * Applied identically across RSC pages, direct URLs, server services, and API routes.
 */
export function canBrowseDepartmentRooms(
  user: SessionUser,
  department: { id: string; facultyId: string; type: UnitType }
): boolean {
  if (user.role === "STUDENT" || user.role === "RECTORATE" || user.role === "DEVELOPER") return false;
  if (isMaintenanceRole(user.role) || isUnresolvedLegacyAts(user.role)) {
    if (user.unitType === "RECTORATE") return false;
    return (
      department.type === "DEPARTMENT" &&
      user.facultyId !== null &&
      user.facultyId === department.facultyId
    );
  }
  if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR" || user.role === "TEACHER") {
    return hasUnitAccess(user, department.id);
  }
  if (user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") {
    return (
      department.type === "DEPARTMENT" &&
      user.facultyId !== null &&
      user.facultyId === department.facultyId
    );
  }
  return false;
}

export function canViewUnassignedRoomsNav(user: SessionUser): boolean {
  if (user.role === "STUDENT" || user.role === "RECTORATE" || user.role === "DEVELOPER") return false;
  if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR" || user.role === "TEACHER") return false;
  if (isMaintenanceRole(user.role) || isUnresolvedLegacyAts(user.role)) {
    return user.unitType !== "RECTORATE" && user.facultyId !== null;
  }
  if (user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") {
    return user.facultyId !== null;
  }
  return false;
}

export function canViewCentralRoomsNav(user: SessionUser): boolean {
  if (user.role === "RECTORATE") return true;
  if (isMaintenanceRole(user.role) || isUnresolvedLegacyAts(user.role)) {
    return user.unitType === "RECTORATE";
  }
  return false;
}

export function canBookInRoomsNav(user: SessionUser): boolean {
  return (
    user.role !== "STUDENT" &&
    !isMaintenanceRole(user.role) &&
    !isUnresolvedLegacyAts(user.role)
  );
}

