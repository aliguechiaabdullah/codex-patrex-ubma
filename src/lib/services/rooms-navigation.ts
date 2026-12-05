import {
  AllocationStatus,
  OwnerScope,
  ReservationStatus,
  RoomStatus,
  RoomType,
  SemesterStatus,
  UnitType,
  UsageType,
} from "@prisma/client";
import { prisma } from "../prisma";
import {
  canBrowseDepartmentRooms,
  canBookInRoomsNav,
  canCreateRoomInScope,
  canManageRoomRegister,
  canRequestUsageType,
  canViewCentralRoomsNav,
  canViewUnassignedRoomsNav,
  isMaintenanceRole,
  isUnresolvedLegacyAts,
  type SessionUser,
} from "../permissions";
import { getCampusNow } from "../clock";
import { resolveUserScope } from "../policy";
import { getAlgiersDateParts, parseAlgiersDateTime } from "./calendar";
import { isRoomTypeCompatible, getSystemSettings } from "./reservations";
import { getTimetableGridConfig } from "./timetable-slots";

const TEACHER_CHECK_USAGES: UsageType[] = [
  "REGULAR_CLASS",
  "EXAM",
  "DEFENSE",
  "EVENT",
  "MEETING",
];

export type RoomNavAvailabilityStatus =
  | "AVAILABLE"
  | "BOOKED"
  | "MAINTENANCE"
  | "CLOSED"
  | "HOLIDAY"
  | "OUTSIDE_DEPT_SLOT"
  | "INACTIVE"
  | "INVALID_TIME";

export interface RoomNavAvailability {
  available: boolean;
  status: RoomNavAvailabilityStatus;
  ruleId?: string;
  code?: string;
  reason?: string;
  detail?: string;
}

export interface SharedSlotInfo {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface NavRoomCard {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  type: RoomType;
  ownerScope: OwnerScope;
  facultyId: string | null;
  normalCapacity: number;
  maxCapacity: number;
  examCapacity: number;
  facilities: string[];
  wheelchairAccess: boolean;
  freeUseEligible: boolean;
  status: RoomStatus;
  floor: { id: string; label: string; levelNumber: number };
  block: { id: string; code: string; name: string };
  building: { id: string; code: string; name: string; nameEn: string; nameAr: string };
  faculty: { id: string; code: string; name: string; nameEn: string; nameAr: string } | null;
  responsibleUnit: {
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
  } | null;
  isSharedForDept: boolean;
  deptSharedSlots: SharedSlotInfo[];
  availability: RoomNavAvailability;
  canBookThisRoom: boolean;
  canManageRegister: boolean;
}

export interface SelectableSemester {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  startDate: string;
  endDate: string;
  status: SemesterStatus;
}

export interface DepartmentNavCard {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  facultyId: string;
  faculty: {
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
  };
  roomCount: number;
  sharedRoomCount: number;
  buildingCount: number;
}

export interface BuildingNavCard {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  ownerScope: OwnerScope;
  facultyId: string | null;
  faculty: {
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
  } | null;
  roomCount: number;
  sharedRoomCount: number;
}

export interface NavResult<T> {
  ok: boolean;
  status: number;
  code?: string;
  message?: string;
  data?: T;
}

export function isTeacherRoleFilter(user: SessionUser): boolean {
  return user.role === "TEACHER";
}

function canUserRequestRoomUnderRules(
  user: SessionUser,
  room: {
    type: RoomType;
    status: RoomStatus;
    freeUseEligible: boolean;
    externalRentEligible: boolean;
    ownerScope: OwnerScope;
    responsibleUnitId: string | null;
    facultyId: string | null;
  }
): boolean {
  if (room.status === "INACTIVE") return false;
  if (!canBookInRoomsNav(user)) return false;
  return TEACHER_CHECK_USAGES.some(
    (usage) =>
      canRequestUsageType(user, usage, room).allowed &&
      isRoomTypeCompatible(room.type, usage).ok
  );
}

/**
 * Resolves selectable non-draft semesters and blocks direct requests targeting DRAFT semesters.
 */
export async function resolvePublishedSemester(requestedSemesterId?: string): Promise<{
  ok: boolean;
  status: number;
  code?: string;
  message?: string;
  semesters: SelectableSemester[];
  selectedSemester: SelectableSemester | null;
}> {
  const allSemesters = await prisma.academicSemester.findMany({
    where: { status: { in: [SemesterStatus.PUBLISHED, SemesterStatus.ARCHIVED] } },
    orderBy: [{ startDate: "desc" }],
  });

  const now = await getCampusNow();
  const todayStr = getAlgiersDateParts(now).dateStr;

  const formatted: SelectableSemester[] = allSemesters.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    nameEn: s.nameEn,
    nameAr: s.nameAr,
    startDate: getAlgiersDateParts(s.startDate).dateStr,
    endDate: getAlgiersDateParts(s.endDate).dateStr,
    status: s.status,
  }));

  const currentPublished =
    formatted.find(
      (s) => s.status === "PUBLISHED" && s.startDate <= todayStr && s.endDate >= todayStr
    ) ??
    formatted.find((s) => s.status === "PUBLISHED") ??
    formatted[0] ??
    null;

  if (requestedSemesterId) {
    const matched = formatted.find((s) => s.id === requestedSemesterId);
    if (!matched) {
      const existingAny = await prisma.academicSemester.findUnique({
        where: { id: requestedSemesterId },
        select: { id: true, status: true },
      });
      if (existingAny?.status === SemesterStatus.DRAFT) {
        return {
          ok: false,
          status: 404,
          code: "SEMESTER_NOT_FOUND",
          message: "Semester not found.",
          semesters: formatted,
          selectedSemester: currentPublished,
        };
      }
      return {
        ok: false,
        status: 404,
        code: "SEMESTER_NOT_FOUND",
        message: "Semester not found.",
        semesters: formatted,
        selectedSemester: currentPublished,
      };
    }
    return {
      ok: true,
      status: 200,
      semesters: formatted,
      selectedSemester: matched,
    };
  }

  return {
    ok: true,
    status: 200,
    semesters: formatted,
    selectedSemester: currentPublished,
  };
}

export async function normalizeDateAndTimeFilters(params: {
  date?: string;
  startTime?: string;
  endTime?: string;
}): Promise<{
  date: string;
  startTime: string;
  endTime: string;
  validRange: boolean;
}> {
  const defaultDate = getAlgiersDateParts(await getCampusNow()).dateStr;
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  const timeRegex = /^\d{2}:\d{2}$/;

  const date = params.date && dateRegex.test(params.date) ? params.date : defaultDate;
  const { teachingSlots } = await getTimetableGridConfig();
  const firstSlot = teachingSlots[0];
  const startTime =
    params.startTime && timeRegex.test(params.startTime)
      ? params.startTime
      : firstSlot?.startTime ?? "08:00";
  const endTime =
    params.endTime && timeRegex.test(params.endTime)
      ? params.endTime
      : firstSlot?.endTime ?? "09:30";

  return {
    date,
    startTime,
    endTime,
    validRange: startTime < endTime,
  };
}

/**
 * Computes batched server-side room slot availability using the exact Patrex booking rules:
 * RG-05 opening hours & exceptions, RG-04 holidays/vacations/derogations & Ramadan,
 * RG-02 shared department slot containment, RG-14 blocking maintenance, RG-08 conflicts.
 */
async function evaluateRoomsAvailability(params: {
  user: SessionUser;
  rooms: Array<{
    id: string;
    code: string;
    type: RoomType;
    status: RoomStatus;
    ownerScope: OwnerScope;
    facultyId: string | null;
    buildingId: string;
    responsibleUnitId: string | null;
    freeUseEligible: boolean;
    externalRentEligible: boolean;
    isSharedForDept?: boolean;
    deptSharedSlots?: SharedSlotInfo[];
  }>;
  date: string;
  startTime: string;
  endTime: string;
  deptContextId?: string;
}): Promise<Map<string, RoomNavAvailability>> {
  const result = new Map<string, RoomNavAvailability>();
  if (params.rooms.length === 0) return result;

  if (params.startTime >= params.endTime) {
    for (const r of params.rooms) {
      result.set(r.id, {
        available: false,
        status: "INVALID_TIME",
        code: "INVALID_TIME_RANGE",
        reason: "Start time must precede end time.",
      });
    }
    return result;
  }

  const slotStart = parseAlgiersDateTime(params.date, params.startTime);
  const slotEnd = parseAlgiersDateTime(params.date, params.endTime);
  const startParts = getAlgiersDateParts(slotStart);
  const dayOfWeek = startParts.dayOfWeek;

  const roomIds = params.rooms.map((r) => r.id);
  const buildingIds = [...new Set(params.rooms.map((r) => r.buildingId))];
  const facultyIds = [
    ...new Set(params.rooms.map((r) => r.facultyId).filter((id): id is string => Boolean(id))),
  ];

  const [
    settings,
    roomSchedules,
    buildingSchedules,
    exceptions,
    calendarEntries,
    derogations,
    ramadanSlots,
    confirmedOverlaps,
    maintOverlaps,
  ] = await Promise.all([
    getSystemSettings(),
    prisma.roomOpeningSchedule.findMany({
      where: { roomId: { in: roomIds }, dayOfWeek },
    }),
    prisma.buildingOpeningSchedule.findMany({
      where: { buildingId: { in: buildingIds }, dayOfWeek },
    }),
    prisma.roomScheduleException.findMany({
      where: {
        date: params.date,
        OR: [
          { roomId: { in: roomIds } },
          { buildingId: { in: buildingIds } },
          ...(facultyIds.length > 0 ? [{ facultyId: { in: facultyIds } }] : []),
        ],
      },
    }),
    prisma.academicCalendarEntry.findMany({
      where: {
        startDate: { lte: params.date },
        endDate: { gte: params.date },
        OR: [
          { facultyId: null },
          ...(facultyIds.length > 0 ? [{ facultyId: { in: facultyIds } }] : []),
        ],
      },
    }),
    facultyIds.length > 0
      ? prisma.calendarDerogation.findMany({
          where: { date: params.date, facultyId: { in: facultyIds } },
        })
      : Promise.resolve([]),
    prisma.ramadanTimetableSlot.findMany(),
    prisma.reservation.findMany({
      where: {
        roomId: { in: roomIds },
        status: ReservationStatus.CONFIRMED,
        startTime: { lt: slotEnd },
        endTime: { gt: slotStart },
      },
      select: { roomId: true, startTime: true, endTime: true, referenceCode: true },
    }),
    prisma.maintenanceTicket.findMany({
      where: {
        roomId: { in: roomIds },
        isBlocking: true,
        status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
        scheduledStart: { lt: slotEnd },
        scheduledEnd: { gt: slotStart },
      },
      select: { roomId: true, ticketNumber: true },
    }),
  ]);

  const roomSchedMap = new Map(roomSchedules.map((s) => [s.roomId, s]));
  const bldSchedMap = new Map(buildingSchedules.map((s) => [s.buildingId, s]));
  const busyMap = new Map<string, { startTime: Date; endTime: Date }>();
  for (const ov of confirmedOverlaps) {
    if (!busyMap.has(ov.roomId)) busyMap.set(ov.roomId, ov);
  }
  const maintSet = new Set(maintOverlaps.map((m) => m.roomId));

  const defaultOpen = settings?.openingHour ?? "07:30";
  const defaultClose = settings?.closingHour ?? "18:30";
  const defaultClosedDays = settings?.closedDays ?? [5, 6];
  const enforceHours = settings?.enforceOpeningHours ?? true;

  for (const r of params.rooms) {
    if (r.status === "INACTIVE") {
      result.set(r.id, {
        available: false,
        status: "INACTIVE",
        ruleId: "RG-06",
        code: "ROOM_INACTIVE",
        reason: "Room is currently inactive.",
      });
      continue;
    }

    // 1. RG-05 Opening Hours & Exceptions
    if (enforceHours) {
      const roomExc = exceptions.find((e) => e.roomId === r.id);
      const bldExc = exceptions.find((e) => !e.roomId && e.buildingId === r.buildingId);
      const facExc = exceptions.find(
        (e) => !e.roomId && !e.buildingId && r.facultyId && e.facultyId === r.facultyId
      );
      const matchedExc = roomExc ?? bldExc ?? facExc;

      if (matchedExc) {
        if (matchedExc.isClosed) {
          result.set(r.id, {
            available: false,
            status: "CLOSED",
            ruleId: "RG-05",
            code: "BUILDING_CLOSED_EXCEPTION",
            reason: matchedExc.reason || "Closed exception",
          });
          continue;
        }
        if (
          matchedExc.openTime &&
          matchedExc.closeTime &&
          (params.startTime < matchedExc.openTime || params.endTime > matchedExc.closeTime)
        ) {
          result.set(r.id, {
            available: false,
            status: "CLOSED",
            ruleId: "RG-05",
            code: "OUTSIDE_OPENING_HOURS",
            detail: `${matchedExc.openTime}-${matchedExc.closeTime}`,
          });
          continue;
        }
      } else {
        const rSched = roomSchedMap.get(r.id);
        const bSched = bldSchedMap.get(r.buildingId);
        const isClosed = bSched
          ? bSched.isClosed
          : rSched
            ? rSched.isClosed
            : defaultClosedDays.includes(dayOfWeek);

        if (isClosed) {
          result.set(r.id, {
            available: false,
            status: "CLOSED",
            ruleId: "RG-05",
            code: "BUILDING_CLOSED_DAY",
          });
          continue;
        }

        const effectiveOpen = rSched?.openTime ?? bSched?.openTime ?? defaultOpen;
        const effectiveClose = rSched?.closeTime ?? bSched?.closeTime ?? defaultClose;
        if (params.startTime < effectiveOpen || params.endTime > effectiveClose) {
          result.set(r.id, {
            available: false,
            status: "CLOSED",
            ruleId: "RG-05",
            code: "OUTSIDE_OPENING_HOURS",
            detail: `${effectiveOpen}-${effectiveClose}`,
          });
          continue;
        }
      }
    }

    // 2. RG-04 Academic Holidays / Vacations / Ramadan
    const matchingCal = calendarEntries.filter(
      (e) => e.facultyId === null || (r.facultyId && e.facultyId === r.facultyId)
    );
    const blockingHoliday = matchingCal.find(
      (e) => e.type === "HOLIDAY" || e.type === "VACATION"
    );
    if (blockingHoliday) {
      let derogated = false;
      if (r.facultyId) {
        derogated = derogations.some(
          (d) =>
            d.facultyId === r.facultyId &&
            (d.roomId === null || d.roomId === r.id) &&
            (d.buildingId === null || d.buildingId === r.buildingId)
        );
      } else {
        derogated = exceptions.some(
          (e) =>
            e.isClosed === false && (e.roomId === r.id || e.buildingId === r.buildingId)
        );
      }
      if (!derogated) {
        result.set(r.id, {
          available: false,
          status: "HOLIDAY",
          ruleId: "RG-04",
          code: "ACADEMIC_HOLIDAY_BLOCKED",
          detail: blockingHoliday.title,
        });
        continue;
      }
    }

    const isRamadan = matchingCal.some((e) => e.type === "RAMADAN");
    if (isRamadan && ramadanSlots.length > 0) {
      const unitIdForRamadan = params.deptContextId ?? r.responsibleUnitId;
      const unitSlots = unitIdForRamadan
        ? ramadanSlots.filter((s) => s.unitId === unitIdForRamadan)
        : [];
      const fallbackSlots =
        unitSlots.length > 0 ? unitSlots : ramadanSlots.filter((s) => s.unitId === null);
      if (fallbackSlots.length > 0) {
        const fitsRamadan = fallbackSlots.some(
          (s) => params.startTime >= s.ramadanStart && params.endTime <= s.ramadanEnd
        );
        if (!fitsRamadan) {
          result.set(r.id, {
            available: false,
            status: "CLOSED",
            ruleId: "RG-04",
            code: "RAMADAN_SCHEDULE_RESTRICTED",
          });
          continue;
        }
      }
    }

    // 3. RG-02 Shared room department boundary check (never show another dept's slot as available here)
    if (params.deptContextId && r.isSharedForDept) {
      const deptSlots = r.deptSharedSlots ?? [];
      const insideDeptSlot = deptSlots.some(
        (s) =>
          s.dayOfWeek === dayOfWeek &&
          params.startTime >= s.startTime &&
          params.endTime <= s.endTime
      );
      if (!insideDeptSlot) {
        result.set(r.id, {
          available: false,
          status: "OUTSIDE_DEPT_SLOT",
          ruleId: "RG-02",
          code: "OUTSIDE_DEPT_SLOT",
        });
        continue;
      }
    }

    // 4. RG-14 Maintenance blocking
    if (r.status === "MAINTENANCE" || maintSet.has(r.id)) {
      result.set(r.id, {
        available: false,
        status: "MAINTENANCE",
        ruleId: "RG-14",
        code: "MAINTENANCE_BLOCKED",
      });
      continue;
    }

    // 5. RG-08 Confirmed reservation conflict
    const overlap = busyMap.get(r.id);
    if (overlap) {
      const ovStart = getAlgiersDateParts(overlap.startTime).timeStr;
      const ovEnd = getAlgiersDateParts(overlap.endTime).timeStr;
      result.set(r.id, {
        available: false,
        status: "BOOKED",
        ruleId: "RG-08",
        code: "TIME_CONFLICT",
        detail: `${ovStart}-${ovEnd}`,
      });
      continue;
    }

    result.set(r.id, {
      available: true,
      status: "AVAILABLE",
    });
  }

  return result;
}

/**
 * 1. Departments Page + Other Rooms entry summary
 */
export async function getRoomsDepartmentsHub(
  user: SessionUser,
  requestedSemesterId?: string
): Promise<
  NavResult<{
    semesters: SelectableSemester[];
    selectedSemester: SelectableSemester | null;
    departments: DepartmentNavCard[];
    unassignedCount: number | null;
    centralCount: number | null;
    canCreateRoom: boolean;
  }>
> {
  if (user.role === "STUDENT") {
    return {
      ok: false,
      status: 403,
      code: "STUDENT_PUBLIC_ONLY",
      message: "RG-09: Students can only view public occupancy.",
    };
  }

  const semRes = await resolvePublishedSemester(requestedSemesterId);
  if (!semRes.ok) {
    return {
      ok: false,
      status: semRes.status,
      code: semRes.code,
      message: semRes.message,
    };
  }

  const selectedSemester = semRes.selectedSemester;
  const teacherOnly = isTeacherRoleFilter(user);

  const scope = await resolveUserScope(user);

  // Load candidate departments in user's permitted scope
  const deptWhere: {
    type?: UnitType;
    id?: string | { in: string[] };
    facultyId?: string;
  } = {};

  if (user.role === "RECTORATE" || (isMaintenanceRole(user.role) && user.unitType === "RECTORATE")) {
    // Rectorate and rectorate-level maintenance only browse Central rooms, not departments
    deptWhere.id = "__none__";
  } else if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR" || user.role === "TEACHER") {
    deptWhere.type = user.role === "LAB_DIRECTOR" ? UnitType.LAB : UnitType.DEPARTMENT;
    deptWhere.id = { in: scope.activeUnitIds.length > 0 ? scope.activeUnitIds : ["__none__"] };
  } else if (
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    isMaintenanceRole(user.role) ||
    isUnresolvedLegacyAts(user.role)
  ) {
    deptWhere.type = UnitType.DEPARTMENT;
    deptWhere.facultyId = scope.facultyId || "__none__";
  } else {
    deptWhere.id = "__none__";
  }

  const candidateDepts = await prisma.organizationalUnit.findMany({
    where: deptWhere,
    include: {
      faculty: {
        select: { id: true, code: true, name: true, nameEn: true, nameAr: true },
      },
    },
    orderBy: [{ faculty: { code: "asc" } }, { code: "asc" }],
  });

  const permittedDepts = candidateDepts.filter((d) =>
    canBrowseDepartmentRooms(user, d)
  );
  const deptIds = new Set(permittedDepts.map((d) => d.id));

  // Query ONLY PUBLISHED allocations in the selected non-draft semester
  const publishedAllocations = selectedSemester
    ? await prisma.semesterRoomAllocation.findMany({
        where: {
          semesterId: selectedSemester.id,
          status: AllocationStatus.PUBLISHED,
          semester: { status: { in: [SemesterStatus.PUBLISHED, SemesterStatus.ARCHIVED] } },
          room: {
            ownerScope: OwnerScope.FACULTY,
            ...(teacherOnly ? { status: { not: RoomStatus.INACTIVE } } : {}),
          },
        },
        include: {
          room: {
            select: {
              id: true,
              type: true,
              status: true,
              ownerScope: true,
              facultyId: true,
              buildingId: true,
              responsibleUnitId: true,
              freeUseEligible: true,
              externalRentEligible: true,
            },
          },
          sharedSlots: {
            select: { unitId: true },
          },
        },
      })
    : [];

  // Map deptId -> { roomIds, sharedRoomIds, buildingIds }
  const statsByDept = new Map<
    string,
    { rooms: Set<string>; shared: Set<string>; buildings: Set<string> }
  >();
  for (const id of deptIds) {
    statsByDept.set(id, { rooms: new Set(), shared: new Set(), buildings: new Set() });
  }

  const assignedRoomIdsInSemester = new Set<string>();

  for (const alloc of publishedAllocations) {
    const rm = alloc.room;
    const isPermittedForRequester =
      !teacherOnly || canUserRequestRoomUnderRules(user, rm);

    if (alloc.isShared) {
      if (alloc.sharedSlots.length > 0) {
        assignedRoomIdsInSemester.add(rm.id);
      }
      if (!isPermittedForRequester) continue;
      for (const slot of alloc.sharedSlots) {
        const entry = statsByDept.get(slot.unitId);
        if (entry) {
          entry.rooms.add(rm.id);
          entry.shared.add(rm.id);
          entry.buildings.add(rm.buildingId);
        }
      }
    } else if (alloc.assignedUnitId) {
      assignedRoomIdsInSemester.add(rm.id);
      if (!isPermittedForRequester) continue;
      const entry = statsByDept.get(alloc.assignedUnitId);
      if (entry) {
        entry.rooms.add(rm.id);
        entry.buildings.add(rm.buildingId);
      }
    }
  }

  const departmentCards: DepartmentNavCard[] = permittedDepts
    .filter((d) => {
      // For TEACHER, only show departments with at least 1 requestable room
      if (teacherOnly) {
        return (statsByDept.get(d.id)?.rooms.size ?? 0) > 0;
      }
      return true;
    })
    .map((d) => {
      const s = statsByDept.get(d.id)!;
      return {
        id: d.id,
        code: d.code,
        name: d.name,
        nameEn: d.nameEn,
        nameAr: d.nameAr,
        facultyId: d.facultyId,
        faculty: d.faculty,
        roomCount: s.rooms.size,
        sharedRoomCount: s.shared.size,
        buildingCount: s.buildings.size,
      };
    });

  // Compute permitted counts for Other Rooms entry cards
  let unassignedCount: number | null = null;
  if (canViewUnassignedRoomsNav(user)) {
    const facultyScope =
      user.role === "FACULTY" ||
      user.role === "FACULTY_ROOM_MANAGER" ||
      isMaintenanceRole(user.role) ||
      isUnresolvedLegacyAts(user.role)
        ? { facultyId: user.facultyId || "__none__" }
        : {};
    const facultyRooms = await prisma.room.findMany({
      where: {
        ownerScope: OwnerScope.FACULTY,
        ...facultyScope,
        ...(teacherOnly ? { status: { not: RoomStatus.INACTIVE } } : {}),
        ...(assignedRoomIdsInSemester.size > 0
          ? { id: { notIn: [...assignedRoomIdsInSemester] } }
          : {}),
      },
      select: {
        id: true,
        type: true,
        status: true,
        ownerScope: true,
        facultyId: true,
        responsibleUnitId: true,
        freeUseEligible: true,
        externalRentEligible: true,
      },
    });
    unassignedCount = teacherOnly
      ? facultyRooms.filter((r) => canUserRequestRoomUnderRules(user, r)).length
      : facultyRooms.length;
  }

  let centralCount: number | null = null;
  const teacherCentralAllowed = user.role === "TEACHER" && scope.flags.allowTeacherCentralEventBooking;
  if (canViewCentralRoomsNav(user) || teacherCentralAllowed) {
    const centralRooms = await prisma.room.findMany({
      where: {
        ownerScope: OwnerScope.RECTORATE,
        ...(teacherOnly ? { status: { not: RoomStatus.INACTIVE } } : {}),
      },
      select: {
        id: true,
        type: true,
        status: true,
        ownerScope: true,
        facultyId: true,
        responsibleUnitId: true,
        freeUseEligible: true,
        externalRentEligible: true,
      },
    });
    centralCount = teacherOnly
      ? centralRooms.filter((r) => canUserRequestRoomUnderRules(user, r)).length
      : centralRooms.length;
  }

  const canCreateRoom =
    (user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") && user.facultyId !== null
      ? canCreateRoomInScope(user, { ownerScope: "FACULTY", facultyId: user.facultyId })
      : user.role === "RECTORATE"
        ? canCreateRoomInScope(user, { ownerScope: "RECTORATE", facultyId: null })
        : false;

  return {
    ok: true,
    status: 200,
    data: {
      semesters: semRes.semesters,
      selectedSemester,
      departments: departmentCards,
      unassignedCount,
      centralCount,
      canCreateRoom,
    },
  };
}

/**
 * 2. Department Page -> Buildings containing published rooms/slots for that department
 */
export async function getDepartmentBuildings(
  user: SessionUser,
  deptId: string,
  requestedSemesterId?: string
): Promise<
  NavResult<{
    semesters: SelectableSemester[];
    selectedSemester: SelectableSemester | null;
    department: {
      id: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
      facultyId: string;
      faculty: {
        id: string;
        code: string;
        name: string;
        nameEn: string;
        nameAr: string;
      };
    };
    buildings: BuildingNavCard[];
  }>
> {
  if (user.role === "STUDENT") {
    return {
      ok: false,
      status: 403,
      code: "STUDENT_PUBLIC_ONLY",
      message: "RG-09: Students can only view public occupancy.",
    };
  }

  const department = await prisma.organizationalUnit.findUnique({
    where: { id: deptId },
    include: {
      faculty: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
    },
  });

  if (!department) {
    return { ok: false, status: 404, code: "DEPARTMENT_NOT_FOUND", message: "Department not found." };
  }

  if (!canBrowseDepartmentRooms(user, department)) {
    return {
      ok: false,
      status: 404,
      code: "DEPARTMENT_NOT_FOUND",
      message: "Department not found.",
    };
  }

  const semRes = await resolvePublishedSemester(requestedSemesterId);
  if (!semRes.ok) {
    return { ok: false, status: semRes.status, code: semRes.code, message: semRes.message };
  }

  const selectedSemester = semRes.selectedSemester;
  const teacherOnly = isTeacherRoleFilter(user);

  const publishedAllocations = selectedSemester
    ? await prisma.semesterRoomAllocation.findMany({
        where: {
          semesterId: selectedSemester.id,
          status: AllocationStatus.PUBLISHED,
          semester: { status: { in: [SemesterStatus.PUBLISHED, SemesterStatus.ARCHIVED] } },
          OR: [
            { isShared: false, assignedUnitId: department.id },
            { isShared: true, sharedSlots: { some: { unitId: department.id } } },
          ],
          room: {
            ownerScope: OwnerScope.FACULTY,
            ...(teacherOnly ? { status: { not: RoomStatus.INACTIVE } } : {}),
          },
        },
        include: {
          room: {
            include: {
              building: {
                include: {
                  faculty: {
                    select: { id: true, code: true, name: true, nameEn: true, nameAr: true },
                  },
                },
              },
            },
          },
        },
      })
    : [];

  const buildingMap = new Map<
    string,
    {
      card: BuildingNavCard;
      roomIds: Set<string>;
      sharedRoomIds: Set<string>;
    }
  >();

  for (const alloc of publishedAllocations) {
    const r = alloc.room;
    if (teacherOnly && !canUserRequestRoomUnderRules(user, r)) continue;
    const b = r.building;
    let entry = buildingMap.get(b.id);
    if (!entry) {
      entry = {
        card: {
          id: b.id,
          code: b.code,
          name: b.name,
          nameEn: b.nameEn,
          nameAr: b.nameAr,
          ownerScope: b.ownerScope,
          facultyId: b.facultyId,
          faculty: b.faculty,
          roomCount: 0,
          sharedRoomCount: 0,
        },
        roomIds: new Set(),
        sharedRoomIds: new Set(),
      };
      buildingMap.set(b.id, entry);
    }
    entry.roomIds.add(r.id);
    if (alloc.isShared) entry.sharedRoomIds.add(r.id);
  }

  const buildings = [...buildingMap.values()]
    .map((e) => ({
      ...e.card,
      roomCount: e.roomIds.size,
      sharedRoomCount: e.sharedRoomIds.size,
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  return {
    ok: true,
    status: 200,
    data: {
      semesters: semRes.semesters,
      selectedSemester,
      department: {
        id: department.id,
        code: department.code,
        name: department.name,
        nameEn: department.nameEn,
        nameAr: department.nameAr,
        facultyId: department.facultyId,
        faculty: department.faculty,
      },
      buildings,
    },
  };
}

/**
 * 3. Building Page -> Rooms assigned to department inside a building (only dept's shared slots!)
 */
export async function getDepartmentBuildingRooms(params: {
  user: SessionUser;
  deptId: string;
  buildingId: string;
  semesterId?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  type?: RoomType | "";
  availableOnly?: boolean;
}): Promise<
  NavResult<{
    semesters: SelectableSemester[];
    selectedSemester: SelectableSemester | null;
    department: {
      id: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
      facultyId: string;
    };
    building: {
      id: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
    };
    filters: {
      date: string;
      startTime: string;
      endTime: string;
      type: string;
      availableOnly: boolean;
    };
    rooms: NavRoomCard[];
  }>
> {
  const { user, deptId, buildingId } = params;
  if (user.role === "STUDENT") {
    return {
      ok: false,
      status: 403,
      code: "STUDENT_PUBLIC_ONLY",
      message: "RG-09: Students can only view public occupancy.",
    };
  }

  const [department, building] = await Promise.all([
    prisma.organizationalUnit.findUnique({
      where: { id: deptId },
      select: { id: true, code: true, name: true, nameEn: true, nameAr: true, facultyId: true, type: true },
    }),
    prisma.building.findUnique({
      where: { id: buildingId },
      select: { id: true, code: true, name: true, nameEn: true, nameAr: true, ownerScope: true, facultyId: true },
    }),
  ]);

  if (!department) {
    return { ok: false, status: 404, code: "DEPARTMENT_NOT_FOUND", message: "Department not found." };
  }
  if (!canBrowseDepartmentRooms(user, department)) {
    return { ok: false, status: 404, code: "DEPARTMENT_NOT_FOUND", message: "Department not found." };
  }
  if (!building) {
    return { ok: false, status: 404, code: "BUILDING_NOT_FOUND", message: "Building not found." };
  }
  if (building.ownerScope === "RECTORATE" || building.facultyId !== department.facultyId) {
    return { ok: false, status: 404, code: "BUILDING_NOT_FOUND", message: "Building not found." };
  }

  const semRes = await resolvePublishedSemester(params.semesterId);
  if (!semRes.ok) {
    return { ok: false, status: semRes.status, code: semRes.code, message: semRes.message };
  }

  const selectedSemester = semRes.selectedSemester;
  const teacherOnly = isTeacherRoleFilter(user);
  const normalized = await normalizeDateAndTimeFilters({
    date: params.date,
    startTime: params.startTime,
    endTime: params.endTime,
  });

  const allocations = selectedSemester
    ? await prisma.semesterRoomAllocation.findMany({
        where: {
          semesterId: selectedSemester.id,
          status: AllocationStatus.PUBLISHED,
          semester: { status: { in: [SemesterStatus.PUBLISHED, SemesterStatus.ARCHIVED] } },
          OR: [
            { isShared: false, assignedUnitId: department.id },
            { isShared: true, sharedSlots: { some: { unitId: department.id } } },
          ],
          room: {
            buildingId: building.id,
            ownerScope: OwnerScope.FACULTY,
            ...(params.type ? { type: params.type } : {}),
            ...(teacherOnly ? { status: { not: RoomStatus.INACTIVE } } : {}),
          },
        },
        include: {
          room: {
            include: {
              building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
              faculty: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
              block: { select: { id: true, code: true, name: true } },
              floor: { select: { id: true, label: true, levelNumber: true } },
              responsibleUnit: {
                select: { id: true, code: true, name: true, nameEn: true, nameAr: true },
              },
            },
          },
          // Strictly filter sharedSlots to ONLY the selected department! Never expose other departments' slots.
          sharedSlots: {
            where: { unitId: department.id },
            select: { id: true, dayOfWeek: true, startTime: true, endTime: true },
            orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
          },
        },
      })
    : [];

  const filteredAllocs = allocations.filter(
    (a) => !teacherOnly || canUserRequestRoomUnderRules(user, a.room)
  );

  const availMap = await evaluateRoomsAvailability({
    user,
    rooms: filteredAllocs.map((a) => ({
      ...a.room,
      isSharedForDept: a.isShared,
      deptSharedSlots: a.sharedSlots,
    })),
    date: normalized.date,
    startTime: normalized.startTime,
    endTime: normalized.endTime,
    deptContextId: department.id,
  });

  const canBookGlobal = canBookInRoomsNav(user);

  let cards: NavRoomCard[] = filteredAllocs
    .map((a) => {
      const r = a.room;
      const availability = availMap.get(r.id)!;
      const canReqRoom = canBookGlobal && canUserRequestRoomUnderRules(user, r);
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        nameEn: r.nameEn,
        nameAr: r.nameAr,
        type: r.type,
        ownerScope: r.ownerScope,
        facultyId: r.facultyId,
        normalCapacity: r.normalCapacity,
        maxCapacity: r.maxCapacity,
        examCapacity: r.examCapacity,
        facilities: r.facilities,
        wheelchairAccess: r.wheelchairAccess,
        freeUseEligible: r.freeUseEligible,
        status: r.status,
        floor: r.floor,
        block: r.block,
        building: r.building,
        faculty: r.faculty,
        responsibleUnit: r.responsibleUnit,
        isSharedForDept: a.isShared,
        deptSharedSlots: a.sharedSlots,
        availability,
        canBookThisRoom: canReqRoom && availability.available,
        canManageRegister: canManageRoomRegister(user, r),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  if (params.availableOnly) {
    cards = cards.filter((c) => c.availability.available);
  }

  return {
    ok: true,
    status: 200,
    data: {
      semesters: semRes.semesters,
      selectedSemester,
      department,
      building,
      filters: {
        date: normalized.date,
        startTime: normalized.startTime,
        endTime: normalized.endTime,
        type: params.type || "",
        availableOnly: Boolean(params.availableOnly),
      },
      rooms: cards,
    },
  };
}

/**
 * 4A. Other Rooms: Unassigned Faculty Rooms
 */
export async function getUnassignedFacultyRooms(params: {
  user: SessionUser;
  semesterId?: string;
  buildingId?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  type?: RoomType | "";
  availableOnly?: boolean;
}): Promise<
  NavResult<{
    semesters: SelectableSemester[];
    selectedSemester: SelectableSemester | null;
    buildings: Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string }>;
    filters: {
      buildingId: string;
      date: string;
      startTime: string;
      endTime: string;
      type: string;
      availableOnly: boolean;
    };
    rooms: NavRoomCard[];
  }>
> {
  const { user } = params;
  if (!canViewUnassignedRoomsNav(user)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_UNASSIGNED_ROOMS",
      message: "Access denied for unassigned faculty rooms.",
    };
  }

  const semRes = await resolvePublishedSemester(params.semesterId);
  if (!semRes.ok) {
    return { ok: false, status: semRes.status, code: semRes.code, message: semRes.message };
  }

  const selectedSemester = semRes.selectedSemester;
  const teacherOnly = isTeacherRoleFilter(user);
  const facultyScopeId =
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    isMaintenanceRole(user.role) ||
    isUnresolvedLegacyAts(user.role)
      ? user.facultyId || "__none__"
      : undefined;

  const publishedAssignedAllocs = selectedSemester
    ? await prisma.semesterRoomAllocation.findMany({
        where: {
          semesterId: selectedSemester.id,
          status: AllocationStatus.PUBLISHED,
          semester: { status: { in: [SemesterStatus.PUBLISHED, SemesterStatus.ARCHIVED] } },
          OR: [
            { isShared: false, assignedUnitId: { not: null } },
            { isShared: true, sharedSlots: { some: {} } },
          ],
        },
        select: { roomId: true },
      })
    : [];

  const assignedRoomIds = [...new Set(publishedAssignedAllocs.map((a) => a.roomId))];

  const rawRooms = await prisma.room.findMany({
    where: {
      ownerScope: OwnerScope.FACULTY,
      ...(facultyScopeId ? { facultyId: facultyScopeId } : {}),
      ...(assignedRoomIds.length > 0 ? { id: { notIn: assignedRoomIds } } : {}),
      ...(params.buildingId ? { buildingId: params.buildingId } : {}),
      ...(params.type ? { type: params.type } : {}),
      ...(teacherOnly ? { status: { not: RoomStatus.INACTIVE } } : {}),
    },
    include: {
      building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      faculty: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      block: { select: { id: true, code: true, name: true } },
      floor: { select: { id: true, label: true, levelNumber: true } },
      responsibleUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
    },
    orderBy: { code: "asc" },
  });

  const scopedRooms = teacherOnly
    ? rawRooms.filter((r) => canUserRequestRoomUnderRules(user, r))
    : rawRooms;

  const normalized = await normalizeDateAndTimeFilters({
    date: params.date,
    startTime: params.startTime,
    endTime: params.endTime,
  });

  const availMap = await evaluateRoomsAvailability({
    user,
    rooms: scopedRooms,
    date: normalized.date,
    startTime: normalized.startTime,
    endTime: normalized.endTime,
  });

  const canBookGlobal = canBookInRoomsNav(user);

  let cards: NavRoomCard[] = scopedRooms.map((r) => {
    const availability = availMap.get(r.id)!;
    const canReqRoom = canBookGlobal && canUserRequestRoomUnderRules(user, r);
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      nameEn: r.nameEn,
      nameAr: r.nameAr,
      type: r.type,
      ownerScope: r.ownerScope,
      facultyId: r.facultyId,
      normalCapacity: r.normalCapacity,
      maxCapacity: r.maxCapacity,
      examCapacity: r.examCapacity,
      facilities: r.facilities,
      wheelchairAccess: r.wheelchairAccess,
      freeUseEligible: r.freeUseEligible,
      status: r.status,
      floor: r.floor,
      block: r.block,
      building: r.building,
      faculty: r.faculty,
      responsibleUnit: r.responsibleUnit,
      isSharedForDept: false,
      deptSharedSlots: [],
      availability,
      canBookThisRoom: canReqRoom && availability.available,
      canManageRegister: canManageRoomRegister(user, r),
    };
  });

  const distinctBuildings = [
    ...new Map(
      scopedRooms.map((r) => [r.building.id, r.building])
    ).values(),
  ].sort((a, b) => a.code.localeCompare(b.code));

  if (params.availableOnly) {
    cards = cards.filter((c) => c.availability.available);
  }

  return {
    ok: true,
    status: 200,
    data: {
      semesters: semRes.semesters,
      selectedSemester,
      buildings: distinctBuildings,
      filters: {
        buildingId: params.buildingId || "",
        date: normalized.date,
        startTime: normalized.startTime,
        endTime: normalized.endTime,
        type: params.type || "",
        availableOnly: Boolean(params.availableOnly),
      },
      rooms: cards,
    },
  };
}

/**
 * 4B. Other Rooms: Central Rectorate Rooms
 */
export async function getCentralRectorateRooms(params: {
  user: SessionUser;
  buildingId?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  type?: RoomType | "";
  availableOnly?: boolean;
}): Promise<
  NavResult<{
    buildings: Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string }>;
    filters: {
      buildingId: string;
      date: string;
      startTime: string;
      endTime: string;
      type: string;
      availableOnly: boolean;
    };
    rooms: NavRoomCard[];
  }>
> {
  const { user } = params;
  const scope = await resolveUserScope(user);
  const teacherCentralAllowed = user.role === "TEACHER" && scope.flags.allowTeacherCentralEventBooking;
  if (!canViewCentralRoomsNav(user) && !teacherCentralAllowed) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_CENTRAL_ROOMS",
      message: "Access denied for central rectorate rooms.",
    };
  }

  const teacherOnly = isTeacherRoleFilter(user);

  const rawRooms = await prisma.room.findMany({
    where: {
      ownerScope: OwnerScope.RECTORATE,
      ...(params.buildingId ? { buildingId: params.buildingId } : {}),
      ...(params.type ? { type: params.type } : {}),
      ...(teacherOnly ? { status: { not: RoomStatus.INACTIVE } } : {}),
    },
    include: {
      building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      faculty: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      block: { select: { id: true, code: true, name: true } },
      floor: { select: { id: true, label: true, levelNumber: true } },
      responsibleUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
    },
    orderBy: { code: "asc" },
  });

  const scopedRooms = teacherOnly
    ? rawRooms.filter((r) => canUserRequestRoomUnderRules(user, r))
    : rawRooms;

  const normalized = await normalizeDateAndTimeFilters({
    date: params.date,
    startTime: params.startTime,
    endTime: params.endTime,
  });

  const availMap = await evaluateRoomsAvailability({
    user,
    rooms: scopedRooms,
    date: normalized.date,
    startTime: normalized.startTime,
    endTime: normalized.endTime,
  });

  const canBookGlobal = canBookInRoomsNav(user);

  let cards: NavRoomCard[] = scopedRooms.map((r) => {
    const availability = availMap.get(r.id)!;
    const canReqRoom = canBookGlobal && canUserRequestRoomUnderRules(user, r);
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      nameEn: r.nameEn,
      nameAr: r.nameAr,
      type: r.type,
      ownerScope: r.ownerScope,
      facultyId: r.facultyId,
      normalCapacity: r.normalCapacity,
      maxCapacity: r.maxCapacity,
      examCapacity: r.examCapacity,
      facilities: r.facilities,
      wheelchairAccess: r.wheelchairAccess,
      freeUseEligible: r.freeUseEligible,
      status: r.status,
      floor: r.floor,
      block: r.block,
      building: r.building,
      faculty: r.faculty,
      responsibleUnit: r.responsibleUnit,
      isSharedForDept: false,
      deptSharedSlots: [],
      availability,
      canBookThisRoom: canReqRoom && availability.available,
      canManageRegister: canManageRoomRegister(user, r),
    };
  });

  const distinctBuildings = [
    ...new Map(
      scopedRooms.map((r) => [r.building.id, r.building])
    ).values(),
  ].sort((a, b) => a.code.localeCompare(b.code));

  if (params.availableOnly) {
    cards = cards.filter((c) => c.availability.available);
  }

  return {
    ok: true,
    status: 200,
    data: {
      buildings: distinctBuildings,
      filters: {
        buildingId: params.buildingId || "",
        date: normalized.date,
        startTime: normalized.startTime,
        endTime: normalized.endTime,
        type: params.type || "",
        availableOnly: Boolean(params.availableOnly),
      },
      rooms: cards,
    },
  };
}
