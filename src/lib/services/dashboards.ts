import { prisma } from "../prisma";
import { getCampusNow } from "../clock";
import type { SessionUser } from "../permissions";
import { getAlgiersDateParts } from "./calendar";
import { computeCampusAnalyticsDashboard } from "./reports";

const URGENCY_WEIGHT: Record<string, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

/**
 * M9 TB-01 .. TB-04 + Role Home Summaries.
 * Strictly reads real DB metrics scoped by user role/faculty/department.
 */
export async function getRoleDashboardSummary(user: SessionUser) {
  const campusNow = await getCampusNow();
  const currentMonth = getAlgiersDateParts(campusNow).dateStr.slice(0, 7);

  // TB-01 Chef de Département (N1)
  if (user.role === "DEPT_HEAD") {
    const unitId = user.unitId || "__none__";
    const [deptRooms, sharedAllocSlots, pendingRequests, pendingArbitrations, dash] =
      await Promise.all([
        prisma.room.findMany({
          where: { responsibleUnitId: unitId, status: { not: "INACTIVE" } },
          select: { id: true, code: true, name: true, type: true, normalCapacity: true, examCapacity: true, status: true },
          orderBy: { code: "asc" },
        }),
        prisma.sharedAllocationSlot.findMany({
          where: {
            unitId,
            allocation: { status: "PUBLISHED", semester: { status: "PUBLISHED" } },
          },
          select: { roomId: true },
        }),
        prisma.reservation.findMany({
          where: {
            status: "REQUESTED",
            OR: [
              { room: { responsibleUnitId: unitId } },
              {
                room: {
                  semesterAllocations: {
                    some: {
                      status: "PUBLISHED",
                      isShared: true,
                      sharedSlots: { some: { unitId } },
                    },
                  },
                },
              },
            ],
          },
          include: {
            room: { select: { id: true, code: true, name: true } },
            requester: { select: { id: true, fullName: true, email: true } },
          },
          orderBy: { startTime: "asc" },
          take: 25,
        }),
        prisma.reservation.count({
          where: {
            arbitrationRequired: true,
            arbitrationStatus: "PENDING",
            arbitrationScope: "DEPARTMENT",
            room: { responsibleUnitId: unitId },
          },
        }),
        computeCampusAnalyticsDashboard({
          user,
          preset: "month",
          month: currentMonth,
        }),
      ]);

    const sharedRoomCount = new Set(sharedAllocSlots.map((s) => s.roomId)).size;
    return {
      variant: "TB-01" as const,
      role: user.role,
      campusNow: campusNow.toISOString(),
      month: currentMonth,
      kpis: {
        assignedRoomsCount: deptRooms.length,
        sharedRoomsCount: sharedRoomCount,
        pendingApprovalsCount: pendingRequests.length,
        pendingArbitrationsCount: pendingArbitrations,
        reservedOccupancyRate: dash.kpis.occupancyRate,
        actualOccupancyRate: dash.kpis.actualOccupancyRate,
        openMaintenanceCount: dash.kpis.openMaintenanceTicketsNow,
      },
      pendingRequests,
      deptRooms,
    };
  }

  // TB-02 Responsable Maintenance (A3 Maintenance Manager)
  if (user.role === "MAINTENANCE_MANAGER" || user.role === "MAINTENANCE_AGENT") {
    const scopeFilter =
      user.unitType === "RECTORATE"
        ? { room: { ownerScope: "RECTORATE" as const } }
        : user.facultyId
          ? { room: { facultyId: user.facultyId, ownerScope: "FACULTY" as const } }
          : {};

    const [openTickets, closedTicketsCost, activeContracts] = await Promise.all([
      prisma.maintenanceTicket.findMany({
        where: {
          status: { not: "CLOSED" },
          ...scopeFilter,
        },
        include: {
          room: { select: { id: true, code: true, name: true, building: { select: { code: true, name: true } } } },
          assignedAgent: { select: { id: true, fullName: true } },
          reporter: { select: { fullName: true } },
        },
      }),
      prisma.maintenanceTicket.aggregate({
        where: { status: "CLOSED", actualCost: { not: null }, ...scopeFilter },
        _sum: { actualCost: true },
        _count: { id: true },
      }),
      prisma.maintenanceContract.findMany({
        where: {
          isActive: true,
          ...(user.facultyId ? { rooms: { some: { room: { facultyId: user.facultyId } } } } : {}),
        },
        select: { id: true, contractCode: true, title: true, nextInspectionDate: true, reminderDaysBefore: true },
      }),
    ]);

    // Prioritize SLA overdue first, then earliest dueAt, then urgency weight
    const sortedQueue = [...openTickets]
      .map((t) => ({
        ...t,
        isOverdue: Boolean(t.dueAt && t.dueAt < campusNow),
      }))
      .sort((a, b) => {
        if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
        const dueA = a.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const dueB = b.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
        if (dueA !== dueB) return dueA - dueB;
        return (URGENCY_WEIGHT[b.urgency] ?? 0) - (URGENCY_WEIGHT[a.urgency] ?? 0);
      });

    const contractsDueSoon = activeContracts.filter((c) => {
      const msDiff = c.nextInspectionDate.getTime() - campusNow.getTime();
      return msDiff <= c.reminderDaysBefore * 86400 * 1000;
    });

    return {
      variant: "TB-02" as const,
      role: user.role,
      campusNow: campusNow.toISOString(),
      kpis: {
        openTicketsCount: sortedQueue.length,
        overdueSlaCount: sortedQueue.filter((t) => t.isOverdue).length,
        escalated1Count: sortedQueue.filter((t) => t.escalationLevel === 1).length,
        escalated2Count: sortedQueue.filter((t) => t.escalationLevel >= 2).length,
        recurrentAlertsCount: sortedQueue.filter((t) => t.isRecurrentAlert).length,
        finalizedCostDzd: closedTicketsCost._sum.actualCost ?? 0,
        contractsDueSoonCount: contractsDueSoon.length,
      },
      prioritizedQueue: sortedQueue.slice(0, 30),
      contractsDueSoon,
    };
  }

  // TB-03 Doyen / Secrétaire Général de Faculté (N2)
  if (user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") {
    const facultyId = user.facultyId || "__none__";
    const [dash, units, pendingCrossArbitrations, escalationsAndRecurrent, draftAllocCount, publishedAllocCount] =
      await Promise.all([
        computeCampusAnalyticsDashboard({
          user,
          preset: "month",
          month: currentMonth,
        }),
        prisma.organizationalUnit.findMany({
          where: { facultyId, type: "DEPARTMENT" },
          include: {
            rooms: { where: { status: { not: "INACTIVE" } }, select: { id: true } },
            sharedSlots: {
              where: { allocation: { status: "PUBLISHED" } },
              select: { roomId: true },
            },
          },
          orderBy: { code: "asc" },
        }),
        prisma.reservation.count({
          where: {
            arbitrationRequired: true,
            arbitrationStatus: "PENDING",
            arbitrationScope: "N2_CROSS_DEPT",
            room: { facultyId },
          },
        }),
        prisma.maintenanceTicket.count({
          where: {
            room: { facultyId },
            status: { not: "CLOSED" },
            OR: [{ escalationLevel: { gte: 2 } }, { isRecurrentAlert: true }],
          },
        }),
        prisma.semesterRoomAllocation.count({
          where: { status: "DRAFT", room: { facultyId } },
        }),
        prisma.semesterRoomAllocation.count({
          where: { status: "PUBLISHED", room: { facultyId } },
        }),
      ]);

    const rankedRooms = [...dash.rooms].sort(
      (a, b) => (b.occupancyRate ?? -1) - (a.occupancyRate ?? -1)
    );

    return {
      variant: "TB-03" as const,
      role: user.role,
      campusNow: campusNow.toISOString(),
      month: currentMonth,
      kpis: {
        totalRooms: dash.kpis.totalRooms,
        occupancyRate: dash.kpis.occupancyRate,
        actualOccupancyRate: dash.kpis.actualOccupancyRate,
        underusedRoomsCount: dash.kpis.underusedRoomsCount,
        pendingCrossDeptArbitrations: pendingCrossArbitrations,
        criticalAlertsCount: escalationsAndRecurrent,
        draftAllocationsCount: draftAllocCount,
        publishedAllocationsCount: publishedAllocCount,
      },
      departmentsComparison: units.map((u) => ({
        id: u.id,
        code: u.code,
        name: u.name,
        exclusiveRoomsCount: u.rooms.length,
        sharedSlotsCount: u.sharedSlots.length,
      })),
      top5Rooms: rankedRooms.slice(0, 5),
      bottom5Rooms: [...rankedRooms].reverse().slice(0, 5),
    };
  }

  // TB-04 Rectorat / Vice-Rectorat (N3) — 8 Faculties + Central Rooms Reconciliation
  if (user.role === "RECTORATE") {
    const [allFaculties, dash, centralPendingApprovals, criticalAlerts] = await Promise.all([
      prisma.faculty.findMany({ orderBy: { code: "asc" } }),
      computeCampusAnalyticsDashboard({
        user,
        preset: "month",
        month: currentMonth,
        systemWideAggregate: true,
      }),
      prisma.reservation.count({
        where: { status: "REQUESTED", room: { ownerScope: "RECTORATE" } },
      }),
      prisma.maintenanceTicket.count({
        where: {
          status: { not: "CLOSED" },
          OR: [{ escalationLevel: { gte: 2 } }, { isRecurrentAlert: true }],
        },
      }),
    ]);

    const facultyRowsMap = new Map(dash.byFaculty.map((f) => [f.facultyId, f]));
    const full8Faculties = allFaculties.map((f) => {
      const m = facultyRowsMap.get(f.id);
      return (
        m ?? {
          facultyId: f.id,
          code: f.code,
          name: f.name,
          nameEn: f.nameEn,
          nameAr: f.nameAr,
          totalRooms: 0,
          allocatedRooms: 0,
          unallocatedRooms: 0,
          bookedHours: 0,
          availableHours: 0,
          occupancyRate: null,
        }
      );
    });

    const sumFacultyRooms = full8Faculties.reduce((s, f) => s + f.totalRooms, 0);
    const centralRoomsCount = dash.centralAggregate?.totalRooms ?? 0;

    return {
      variant: "TB-04" as const,
      role: user.role,
      campusNow: campusNow.toISOString(),
      month: currentMonth,
      kpis: {
        facultiesCount: full8Faculties.length,
        totalRooms: dash.kpis.totalRooms,
        centralRoomsCount,
        occupancyRate: dash.kpis.occupancyRate,
        actualOccupancyRate: dash.kpis.actualOccupancyRate,
        totalBookedHours: dash.kpis.totalBookedHours,
        totalUsedHours: dash.kpis.totalUsedHours,
        centralPendingApprovals,
        criticalAlertsCount: criticalAlerts,
        reconciled: sumFacultyRooms + centralRoomsCount === dash.kpis.totalRooms,
      },
      byFaculty: full8Faculties,
      centralAggregate: dash.centralAggregate,
      byBuilding: dash.byBuilding,
    };
  }

  // Personal Home (A1 Student, A2 Teacher, N4 Lab Director)
  const [myUpcomingBookings, pendingUsageDeclarations, myFaultReports] = await Promise.all([
    user.role === "STUDENT"
      ? Promise.resolve([])
      : prisma.reservation.findMany({
          where: { requesterId: user.id, endTime: { gte: campusNow }, status: { in: ["REQUESTED", "CONFIRMED"] } },
          include: { room: { select: { id: true, code: true, name: true } } },
          orderBy: { startTime: "asc" },
          take: 10,
        }),
    user.role === "STUDENT"
      ? Promise.resolve([])
      : prisma.reservation.findMany({
          where: {
            requesterId: user.id,
            status: "CONFIRMED",
            endTime: { lt: campusNow },
            usageStatus: "UNKNOWN",
          },
          include: { room: { select: { id: true, code: true, name: true } } },
          orderBy: { endTime: "desc" },
          take: 10,
        }),
    prisma.maintenanceTicket.findMany({
      where: { reporterId: user.id },
      include: { room: { select: { id: true, code: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
  ]);

  return {
    variant: "PERSONAL" as const,
    role: user.role,
    campusNow: campusNow.toISOString(),
    myUpcomingBookings,
    pendingUsageDeclarations,
    myFaultReports,
  };
}
