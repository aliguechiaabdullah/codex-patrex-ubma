import { UnitType, UsageType, UserRole } from "@prisma/client";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  fullNameAr: string | null;
  role: UserRole;
  unitId: string | null;
  unitCode: string | null;
  unitType: UnitType | null;
  locale: string;
}

export interface RoomScopeTarget {
  responsibleUnitId: string;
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

export function isWithinRoomScope(user: SessionUser, room: RoomScopeTarget): boolean {
  if (user.role === "RECTORATE" || user.role === "FACULTY") return true;
  if (user.role === "ATS_STAFF") {
    if (user.unitType === "SERVICE" || user.unitType === "FACULTY_ADMIN") return true;
    return (
      (user.unitId !== null && room.responsibleUnitId === user.unitId) ||
      room.responsibleStaffId === user.id
    );
  }
  if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR") {
    return user.unitId !== null && room.responsibleUnitId === user.unitId;
  }
  return false;
}

export function canRequestUsageType(
  user: SessionUser,
  usageType: UsageType,
  room: { freeUseEligible: boolean; responsibleUnitId: string }
): { allowed: boolean; reasonKey?: string } {
  if (user.role === "STUDENT") {
    if (usageType !== "FREE_USE") {
      return { allowed: false, reasonKey: "errors.studentFreeUseOnly" };
    }
    if (!room.freeUseEligible) {
      return { allowed: false, reasonKey: "errors.roomNotFreeUseEligible" };
    }
  }
  return { allowed: true };
}

export function canCreateOrEditRoom(user: SessionUser, room?: RoomScopeTarget): boolean {
  if (user.role === "RECTORATE" || user.role === "FACULTY") return true;
  if (user.role === "ATS_STAFF") {
    if (!room) return true;
    return isWithinRoomScope(user, room);
  }
  return false;
}

export function canApproveReservation(user: SessionUser, room: RoomScopeTarget): boolean {
  if (user.role === "RECTORATE" || user.role === "FACULTY") return true;
  if (
    user.role === "ATS_STAFF" ||
    user.role === "DEPT_HEAD" ||
    user.role === "LAB_DIRECTOR"
  ) {
    return isWithinRoomScope(user, room);
  }
  return false;
}

export function canArbitrateReservation(
  user: SessionUser,
  arbitrationScope: string | null | undefined,
  room: RoomScopeTarget
): boolean {
  if (user.role === "RECTORATE" || user.role === "FACULTY") return true;
  if (user.role === "DEPT_HEAD" && arbitrationScope === "DEPARTMENT") {
    return isWithinRoomScope(user, room);
  }
  return false;
}

export function canManageMaintenance(user: SessionUser, room: RoomScopeTarget): boolean {
  if (user.role === "RECTORATE") return true;
  if (user.role === "ATS_STAFF") {
    return isWithinRoomScope(user, room);
  }
  return false;
}

export function canViewMaintenanceCosts(user: SessionUser, room?: RoomScopeTarget): boolean {
  if (user.role === "STUDENT" || user.role === "TEACHER") return false;
  if (user.role === "RECTORATE" || user.role === "FACULTY") return true;
  if (user.role === "ATS_STAFF") {
    return room ? isWithinRoomScope(user, room) : true;
  }
  if (user.role === "LAB_DIRECTOR") {
    return room ? isWithinRoomScope(user, room) : true;
  }
  return false;
}

export function canApproveR7Quote(user: SessionUser): boolean {
  return user.role === "RECTORATE" || user.role === "FACULTY" || user.role === "ATS_STAFF";
}

export function canViewReports(user: SessionUser): boolean {
  return isStaffRole(user.role);
}

export function canManageProperty(user: SessionUser): boolean {
  return user.role === "ATS_STAFF" || user.role === "FACULTY" || user.role === "RECTORATE";
}

export function canViewProperty(user: SessionUser): boolean {
  return isStaffRole(user.role);
}

export function canManageContracts(user: SessionUser): boolean {
  return user.role === "ATS_STAFF" || user.role === "RECTORATE" || user.role === "FACULTY";
}

export function canEditPrioritySettings(user: SessionUser): boolean {
  return user.role === "RECTORATE";
}

export function canAccessIntegrations(user: SessionUser): boolean {
  return (
    user.role === "ATS_STAFF" ||
    user.role === "FACULTY" ||
    user.role === "RECTORATE" ||
    user.role === "DEPT_HEAD"
  );
}
