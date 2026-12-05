import { OwnerScope, Prisma, RoomType, UsageType, UserRole } from "@prisma/client";
import { prisma } from "../prisma";
import { isMaintenanceRole, isUnresolvedLegacyAts, type SessionUser } from "../permissions";
import { getAlgiersDateParts } from "../services/calendar";

export interface PolicyFlags {
  allowTeacherCentralEventBooking: boolean;
  allowTeacherLabRoomAccess: boolean;
  allowR6EventCrossScope: boolean;
  smallGroupPrivacyThreshold: number;
}

export interface UserScope {
  user: SessionUser;
  role: UserRole;
  facultyId: string | null;
  hasCentralAccess: boolean;
  hasUniversityWideScope: boolean;
  activeUnitIds: string[];
  activeDeptIds: string[];
  activeLabIds: string[];
  publishedSemesterIds: string[];
  flags: PolicyFlags;
}

const DEFAULT_FLAGS: PolicyFlags = {
  allowTeacherCentralEventBooking: false,
  allowTeacherLabRoomAccess: false,
  allowR6EventCrossScope: true,
  smallGroupPrivacyThreshold: 3,
};

export function getActiveUnitIdsFromUser(user: SessionUser): string[] {
  if (
    user.role === "STUDENT" ||
    user.role === "DEVELOPER" ||
    user.role === "RECTORATE" ||
    user.unitType === "RECTORATE"
  ) {
    return [];
  }
  if (Array.isArray(user.unitIds) && user.unitIds.length > 0) {
    return user.unitIds;
  }
  return user.unitId ? [user.unitId] : [];
}

export async function resolveUserScope(user: SessionUser): Promise<UserScope> {
  const now = new Date();
  const [settings, memberships, publishedSemesters] = await Promise.all([
    prisma.systemSettings.findUnique({
      where: { id: 1 },
      select: {
        allowTeacherCentralEventBooking: true,
        allowTeacherLabRoomAccess: true,
        allowR6EventCrossScope: true,
        smallGroupPrivacyThreshold: true,
      },
    }),
    user.role === "STUDENT" || user.role === "DEVELOPER"
      ? Promise.resolve([])
      : prisma.departmentMembership.findMany({
          where: {
            userId: user.id,
            isActive: true,
            AND: [
              { OR: [{ startDate: null }, { startDate: { lte: now } }] },
              { OR: [{ endDate: null }, { endDate: { gte: now } }] },
            ],
          },
          include: { unit: { select: { id: true, type: true, facultyId: true } } },
        }),
    prisma.academicSemester.findMany({
      where: { status: "PUBLISHED" },
      orderBy: { startDate: "desc" },
      select: { id: true },
    }),
  ]);

  const isRectorate = user.role === "RECTORATE" || user.unitType === "RECTORATE";
  const unitSet = new Set<string>();
  const deptSet = new Set<string>();
  const labSet = new Set<string>();

  if (!isRectorate && user.role !== "STUDENT" && user.role !== "DEVELOPER") {
    for (const m of memberships) {
      if (m.unit.type === "RECTORATE") continue;
      unitSet.add(m.unitId);
      if (m.unit.type === "DEPARTMENT") deptSet.add(m.unitId);
      if (m.unit.type === "LAB") labSet.add(m.unitId);
    }
    if (unitSet.size === 0 && user.unitId) {
      unitSet.add(user.unitId);
      if (user.unitType === "DEPARTMENT" || !user.unitType) deptSet.add(user.unitId);
      if (user.unitType === "LAB") labSet.add(user.unitId);
    }
  }

  return {
    user,
    role: user.role,
    facultyId: isRectorate ? null : (user.facultyId ?? memberships[0]?.unit.facultyId ?? null),
    hasCentralAccess:
      isRectorate || (isMaintenanceRole(user.role) && user.unitType === "RECTORATE"),
    hasUniversityWideScope: isRectorate,
    activeUnitIds: Array.from(unitSet),
    activeDeptIds: Array.from(deptSet),
    activeLabIds: Array.from(labSet),
    publishedSemesterIds: publishedSemesters.map((s) => s.id),
    flags: settings
      ? {
          allowTeacherCentralEventBooking: settings.allowTeacherCentralEventBooking,
          allowTeacherLabRoomAccess: settings.allowTeacherLabRoomAccess,
          allowR6EventCrossScope: settings.allowR6EventCrossScope,
          smallGroupPrivacyThreshold: Math.max(2, settings.smallGroupPrivacyThreshold || 3),
        }
      : DEFAULT_FLAGS,
  };
}

/**
 * Parameterized DB-level Room WHERE filter enforcing strict least-privilege visibility.
 * Deny-by-default for any role without explicit scope.
 */
export function scopedRoomWhere(
  scope: UserScope,
  opts?: { usageType?: UsageType; isApiClient?: boolean; systemCode?: "R2" | "R6" }
): Prisma.RoomWhereInput {
  const role = scope.role;
  if (role === "STUDENT" || role === "DEVELOPER" || isUnresolvedLegacyAts(role)) {
    return { id: "__denied__" };
  }

  if (opts?.isApiClient && opts.systemCode === "R6" && scope.flags.allowR6EventCrossScope) {
    if (!opts.usageType || opts.usageType === "EVENT") {
      return { status: "AVAILABLE", type: { in: ["AMPHITHEATER", "VIDEOCONFERENCE", "MEETING_ROOM"] } };
    }
  }

  if (role === "RECTORATE") {
    return { ownerScope: "RECTORATE" };
  }

  if (role === "FACULTY" || role === "FACULTY_ROOM_MANAGER") {
    if (!scope.facultyId) return { id: "__denied__" };
    return { ownerScope: "FACULTY", facultyId: scope.facultyId };
  }

  if (isMaintenanceRole(role)) {
    if (scope.user.unitType === "RECTORATE") {
      return { ownerScope: "RECTORATE" };
    }
    if (!scope.facultyId) return { id: "__denied__" };
    return { ownerScope: "FACULTY", facultyId: scope.facultyId };
  }

  if (role === "LAB_DIRECTOR") {
    if (scope.activeUnitIds.length === 0) return { id: "__denied__" };
    const clauses: Prisma.RoomWhereInput[] = [
      { responsibleUnitId: { in: scope.activeUnitIds } },
    ];
    if (opts?.usageType === "EVENT" && scope.facultyId) {
      clauses.push({
        ownerScope: "FACULTY",
        facultyId: scope.facultyId,
        type: { in: ["AMPHITHEATER", "VIDEOCONFERENCE", "MEETING_ROOM"] },
      });
    }
    return { OR: clauses };
  }

  if (role === "DEPT_HEAD") {
    if (scope.activeUnitIds.length === 0) return { id: "__denied__" };
    return {
      OR: [
        { responsibleUnitId: { in: scope.activeUnitIds } },
        {
          semesterAllocations: {
            some: {
              assignedUnitId: { in: scope.activeUnitIds },
              status: "PUBLISHED",
              semester: { status: "PUBLISHED" },
            },
          },
        },
        {
          sharedSlots: {
            some: {
              unitId: { in: scope.activeUnitIds },
              semester: { status: "PUBLISHED" },
            },
          },
        },
      ],
    };
  }

  // TEACHER (A2): strictly union of active department assignments + shared amphitheatre dept slots
  // plus explicitly configured central/lab exceptions ONLY.
  if (role === "TEACHER") {
    if (scope.activeDeptIds.length === 0 && scope.activeLabIds.length === 0) {
      return { id: "__denied__" };
    }
    const targetIds = scope.activeDeptIds.length > 0 ? scope.activeDeptIds : scope.activeUnitIds;
    const clauses: Prisma.RoomWhereInput[] = [
      { responsibleUnitId: { in: targetIds } },
      {
        semesterAllocations: {
          some: {
            assignedUnitId: { in: targetIds },
            status: "PUBLISHED",
            semester: { status: "PUBLISHED" },
          },
        },
      },
      {
        sharedSlots: {
          some: {
            unitId: { in: targetIds },
            semester: { status: "PUBLISHED" },
          },
        },
      },
    ];

    if (scope.flags.allowTeacherLabRoomAccess && scope.facultyId) {
      clauses.push({
        ownerScope: "FACULTY",
        facultyId: scope.facultyId,
        responsibleUnit: { type: "LAB" },
      });
    }

    if (
      scope.flags.allowTeacherCentralEventBooking &&
      (!opts?.usageType || opts.usageType === "EVENT" || opts.usageType === "DEFENSE")
    ) {
      clauses.push({
        ownerScope: "RECTORATE",
        type: { in: ["AMPHITHEATER", "VIDEOCONFERENCE", "MEETING_ROOM"] },
      });
    }

    return { OR: clauses };
  }

  return { id: "__denied__" };
}

export async function canAccessOrBookRoom(
  scope: UserScope,
  room: {
    id: string;
    ownerScope: OwnerScope;
    facultyId: string | null;
    responsibleUnitId: string | null;
    type?: RoomType;
  },
  opts?: {
    usageType?: UsageType;
    startTime?: Date;
    endTime?: Date;
    isApiClient?: boolean;
    systemCode?: "R2" | "R6";
  }
): Promise<{ allowed: boolean; reason?: string }> {
  const role = scope.role;
  if (role === "STUDENT" || role === "DEVELOPER" || isUnresolvedLegacyAts(role)) {
    return { allowed: false, reason: "Role does not have private room access" };
  }

  if (opts?.isApiClient && opts.systemCode === "R6" && scope.flags.allowR6EventCrossScope) {
    if (!opts.usageType || opts.usageType === "EVENT") {
      return { allowed: true };
    }
  }

  if (role === "RECTORATE") {
    return room.ownerScope === "RECTORATE"
      ? { allowed: true }
      : { allowed: false, reason: "Rectorate room scope is limited to central rooms" };
  }

  if (role === "FACULTY" || role === "FACULTY_ROOM_MANAGER") {
    return room.ownerScope === "FACULTY" && scope.facultyId !== null && room.facultyId === scope.facultyId
      ? { allowed: true }
      : { allowed: false, reason: "Outside faculty room scope" };
  }

  if (isMaintenanceRole(role)) {
    if (scope.user.unitType === "RECTORATE") {
      return room.ownerScope === "RECTORATE" ? { allowed: true } : { allowed: false };
    }
    return room.ownerScope === "FACULTY" && scope.facultyId !== null && room.facultyId === scope.facultyId
      ? { allowed: true }
      : { allowed: false };
  }

  if (role === "LAB_DIRECTOR") {
    if (room.responsibleUnitId && scope.activeUnitIds.includes(room.responsibleUnitId)) {
      return { allowed: true };
    }
    if (
      opts?.usageType === "EVENT" &&
      room.ownerScope === "FACULTY" &&
      scope.facultyId !== null &&
      room.facultyId === scope.facultyId
    ) {
      return { allowed: true };
    }
    return { allowed: false, reason: "Outside assigned lab/event scope" };
  }

  // TEACHER & DEPT_HEAD: strictly department-scoped (+ shared slots + explicit policy flags)
  if (room.ownerScope === "RECTORATE") {
    if (
      role === "TEACHER" &&
      scope.flags.allowTeacherCentralEventBooking &&
      (!opts?.usageType || opts.usageType === "EVENT" || opts.usageType === "DEFENSE")
    ) {
      return { allowed: true };
    }
    return { allowed: false, reason: "Central Rectorate rooms require central policy authorization" };
  }

  if (scope.activeUnitIds.length === 0) {
    return { allowed: false, reason: "No active department membership" };
  }

  if (role === "TEACHER" && scope.flags.allowTeacherLabRoomAccess && room.responsibleUnitId) {
    const unit = await prisma.organizationalUnit.findUnique({
      where: { id: room.responsibleUnitId },
      select: { type: true, facultyId: true },
    });
    if (unit?.type === "LAB" && unit.facultyId === scope.facultyId) {
      return { allowed: true };
    }
  }

  // Direct unit assignment or published semester allocation for user's active department(s)
  const publishedAlloc = await prisma.semesterRoomAllocation.findFirst({
    where: {
      roomId: room.id,
      status: "PUBLISHED",
      semester: { status: "PUBLISHED" },
    },
    include: {
      sharedSlots: true,
    },
  });

  if (publishedAlloc) {
    // Shared amphitheatre / multi-dept shared slots
    if (publishedAlloc.sharedSlots.length > 0) {
      const userSlots = publishedAlloc.sharedSlots.filter((s) =>
        scope.activeUnitIds.includes(s.unitId)
      );
      if (userSlots.length === 0) {
        return { allowed: false, reason: "Shared room has no slot assigned to user's department" };
      }
      if (opts?.startTime && opts?.endTime) {
        const startParts = getAlgiersDateParts(opts.startTime);
        const endParts = getAlgiersDateParts(opts.endTime);
        if (startParts.dateStr !== endParts.dateStr) {
          return { allowed: false, reason: "Multi-day booking cannot span shared weekly slots" };
        }
        const matched = userSlots.some(
          (s) =>
            s.dayOfWeek === startParts.dayOfWeek &&
            startParts.timeStr >= s.startTime &&
            endParts.timeStr <= s.endTime
        );
        if (!matched) {
          return { allowed: false, reason: "Time slot is not allocated to user's department on this shared room" };
        }
      }
      return { allowed: true };
    }

    if (publishedAlloc.assignedUnitId && scope.activeUnitIds.includes(publishedAlloc.assignedUnitId)) {
      return { allowed: true };
    }
    return { allowed: false, reason: "Room belongs to another department in the published semester" };
  }

  if (room.responsibleUnitId && scope.activeUnitIds.includes(room.responsibleUnitId)) {
    return { allowed: true };
  }

  return { allowed: false, reason: "Room is outside user's active department scope" };
}

export function scopedReservationWhere(scope: UserScope): Prisma.ReservationWhereInput {
  const role = scope.role;
  if (role === "STUDENT" || role === "DEVELOPER" || isMaintenanceRole(role) || isUnresolvedLegacyAts(role)) {
    return { id: "__denied__" };
  }
  if (role === "TEACHER") {
    return { requesterId: scope.user.id };
  }
  if (role === "RECTORATE") {
    return { OR: [{ requesterId: scope.user.id }, { room: { ownerScope: "RECTORATE" } }] };
  }
  if (role === "FACULTY") {
    if (!scope.facultyId) return { requesterId: scope.user.id };
    return {
      OR: [
        { requesterId: scope.user.id },
        { room: { ownerScope: "FACULTY", facultyId: scope.facultyId } },
      ],
    };
  }
  if (role === "FACULTY_ROOM_MANAGER") {
    if (!scope.facultyId) return { requesterId: scope.user.id };
    return {
      OR: [
        { requesterId: scope.user.id },
        { room: { ownerScope: "FACULTY", facultyId: scope.facultyId, responsibleUnitId: null } },
      ],
    };
  }
  if (role === "DEPT_HEAD" || role === "LAB_DIRECTOR") {
    if (scope.activeUnitIds.length === 0) return { requesterId: scope.user.id };
    return {
      OR: [
        { requesterId: scope.user.id },
        { room: { responsibleUnitId: { in: scope.activeUnitIds } } },
        {
          room: {
            sharedSlots: {
              some: {
                unitId: { in: scope.activeUnitIds },
                semester: { status: "PUBLISHED" },
              },
            },
          },
        },
      ],
    };
  }
  return { id: "__denied__" };
}

export function scopedTicketWhere(scope: UserScope): Prisma.MaintenanceTicketWhereInput {
  const role = scope.role;
  if (role === "DEVELOPER" || isUnresolvedLegacyAts(role)) {
    return { id: "__denied__" };
  }
  if (role === "STUDENT" || role === "TEACHER") {
    return { reporterId: scope.user.id };
  }
  if (role === "MAINTENANCE_AGENT") {
    const roomFilter: Prisma.RoomWhereInput =
      scope.user.unitType === "RECTORATE"
        ? { ownerScope: "RECTORATE" }
        : scope.facultyId
          ? { ownerScope: "FACULTY", facultyId: scope.facultyId }
          : { id: "__denied__" };
    return {
      assignedAgentId: scope.user.id,
      room: roomFilter,
    };
  }
  if (role === "MAINTENANCE_MANAGER") {
    if (scope.user.unitType === "RECTORATE") {
      return { room: { ownerScope: "RECTORATE" } };
    }
    if (!scope.facultyId) return { id: "__denied__" };
    return { room: { ownerScope: "FACULTY", facultyId: scope.facultyId } };
  }
  if (role === "RECTORATE") {
    return { OR: [{ reporterId: scope.user.id }, { room: { ownerScope: "RECTORATE" } }] };
  }
  if (role === "FACULTY" || role === "FACULTY_ROOM_MANAGER") {
    if (!scope.facultyId) return { reporterId: scope.user.id };
    return { room: { ownerScope: "FACULTY", facultyId: scope.facultyId } };
  }
  if (role === "DEPT_HEAD" || role === "LAB_DIRECTOR") {
    if (scope.activeUnitIds.length === 0) return { reporterId: scope.user.id };
    return {
      OR: [
        { reporterId: scope.user.id },
        { room: { responsibleUnitId: { in: scope.activeUnitIds } } },
      ],
    };
  }
  return { id: "__denied__" };
}

export function scopedInventoryWhere(scope: UserScope): Prisma.InventoryItemWhereInput {
  const role = scope.role;
  if (
    role === "STUDENT" ||
    role === "TEACHER" ||
    role === "MAINTENANCE_AGENT" ||
    role === "DEVELOPER" ||
    isUnresolvedLegacyAts(role)
  ) {
    return { id: "__denied__" };
  }
  if (role === "RECTORATE") {
    return { currentRoom: { ownerScope: "RECTORATE" } };
  }
  if (role === "MAINTENANCE_MANAGER") {
    if (scope.user.unitType === "RECTORATE") {
      return { currentRoom: { ownerScope: "RECTORATE" } };
    }
    return scope.facultyId ? { currentRoom: { ownerScope: "FACULTY", facultyId: scope.facultyId } } : { id: "__denied__" };
  }
  if (role === "FACULTY" || role === "FACULTY_ROOM_MANAGER") {
    return scope.facultyId ? { currentRoom: { ownerScope: "FACULTY", facultyId: scope.facultyId } } : { id: "__denied__" };
  }
  if (role === "DEPT_HEAD" || role === "LAB_DIRECTOR") {
    return scope.activeUnitIds.length > 0
      ? { currentRoom: { responsibleUnitId: { in: scope.activeUnitIds } } }
      : { id: "__denied__" };
  }
  return { id: "__denied__" };
}

export async function getMissingMembershipReport(actor: SessionUser) {
  if (actor.role !== "FACULTY" && actor.role !== "RECTORATE") {
    return { allowed: false as const };
  }

  const now = new Date();
  const scopeFilter: Prisma.UserWhereInput =
    actor.role === "FACULTY" && actor.facultyId
      ? { OR: [{ unit: { facultyId: actor.facultyId } }, { unitId: null }] }
      : {};

  const staffAndTeachers = await prisma.user.findMany({
    where: {
      role: { notIn: ["STUDENT", "DEVELOPER", "RECTORATE"] },
      isActive: true,
      ...scopeFilter,
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      unitId: true,
      unit: { select: { code: true, name: true, facultyId: true } },
      memberships: {
        where: {
          isActive: true,
          AND: [
            { OR: [{ startDate: null }, { startDate: { lte: now } }] },
            { OR: [{ endDate: null }, { endDate: { gte: now } }] },
          ],
        },
        include: { unit: { select: { id: true, code: true, name: true } } },
      },
    },
    orderBy: [{ role: "asc" }, { email: "asc" }],
  });

  const missingActiveMembership = staffAndTeachers.filter((u) => u.memberships.length === 0);
  const multiDepartmentUsers = staffAndTeachers.filter((u) => u.memberships.length > 1);

  return {
    allowed: true as const,
    totalReviewed: staffAndTeachers.length,
    missingActiveMembershipCount: missingActiveMembership.length,
    multiDepartmentCount: multiDepartmentUsers.length,
    missingActiveMembership: missingActiveMembership.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      legacyUnitId: u.unitId,
      legacyUnitCode: u.unit?.code ?? null,
    })),
    multiDepartmentUsers: multiDepartmentUsers.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      units: u.memberships.map((m) => ({
        membershipId: m.id,
        unitId: m.unitId,
        unitCode: m.unit.code,
        unitName: m.unit.name,
        membershipRole: m.membershipRole,
        startDate: m.startDate,
        endDate: m.endDate,
      })),
    })),
  };
}
