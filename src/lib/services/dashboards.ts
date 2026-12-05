import { prisma } from "../prisma";
import { getCampusNow } from "../clock";
import type { SessionUser } from "../permissions";
import {
  minimizeMaintenanceTicket,
  resolveUserScope,
  scopedRoomWhere,
  scopedTicketWhere,
} from "../policy";
import { getAlgiersDateParts, getPublicOccupancyCalendar } from "./calendar";
import { computeCampusAnalyticsDashboard } from "./reports";

const URGENCY_WEIGHT: Record<string, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

/**
 * M9 TB-01 .. TB-04 + Scoped Role Homes.
 * Enforces strict least-privilege metrics, field minimization, and small-group privacy suppression.
 */
export async function getRoleDashboardSummary(user: SessionUser) {
  const campusNow = await getCampusNow();
  const todayStr = getAlgiersDateParts(campusNow).dateStr;
  const currentMonth = todayStr.slice(0, 7);
  const scope = await resolveUserScope(user);

  // TB-01 Chef de Département (N1) — union of active department memberships
  if (user.role === "DEPT_HEAD") {
    const unitIds = scope.activeUnitIds.length > 0 ? scope.activeUnitIds : ["__none__"];
    const [deptRooms, sharedAllocSlots, pendingRequests, pendingArbitrations, dash] =
      await Promise.all([
        prisma.room.findMany({
          where: { responsibleUnitId: { in: unitIds }, status: { not: "INACTIVE" } },
          select: { id: true, code: true, name: true, type: true, normalCapacity: true, examCapacity: true, status: true },
          orderBy: { code: "asc" },
        }),
        prisma.sharedAllocationSlot.findMany({
          where: {
            unitId: { in: unitIds },
            allocation: { status: "PUBLISHED", semester: { status: "PUBLISHED" } },
          },
          select: { roomId: true },
        }),
        prisma.reservation.findMany({
          where: {
            status: "REQUESTED",
            OR: [
              { room: { responsibleUnitId: { in: unitIds } } },
              {
                room: {
                  semesterAllocations: {
                    some: {
                      status: "PUBLISHED",
                      semester: { status: "PUBLISHED" },
                      isShared: true,
                      sharedSlots: { some: { unitId: { in: unitIds } } },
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
            room: { responsibleUnitId: { in: unitIds } },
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
        totalBookedHours: dash.kpis.totalBookedHours,
        totalUsedHours: dash.kpis.totalUsedHours,
      },
      pendingRequests,
      deptRooms,
      roomsUsageBreakdown: dash.rooms.slice(0, 12),
    };
  }

  // TB-02 Maintenance Agent (strictly assigned interventions, NO costs, NO occupancy, NO bookings)
  if (user.role === "MAINTENANCE_AGENT" || user.role === "ATS_STAFF") {
    const tickets = await prisma.maintenanceTicket.findMany({
      where: scopedTicketWhere(scope),
      include: {
        room: {
          select: {
            id: true,
            code: true,
            name: true,
            ownerScope: true,
            facultyId: true,
            building: { select: { code: true, name: true } },
          },
        },
        timelines: { orderBy: { createdAt: "desc" }, take: 3 },
      },
      orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
      take: 40,
    });

    const enriched = tickets.map((t) =>
      minimizeMaintenanceTicket(
        {
          ...t,
          isOverdue: Boolean(t.status !== "CLOSED" && t.dueAt && t.dueAt < campusNow),
        },
        scope
      )
    );
    const activeOnly = enriched.filter((t) => t.status !== "CLOSED");
    const completedCount = enriched.filter((t) => t.status === "CLOSED" || t.status === "ACCEPTED").length;

    return {
      variant: "TB-02-AGENT" as const,
      role: user.role,
      campusNow: campusNow.toISOString(),
      kpis: {
        assignedOpenCount: activeOnly.length,
        overdueCount: activeOnly.filter((t) => t.isOverdue).length,
        inProgressCount: activeOnly.filter((t) => t.status === "IN_PROGRESS").length,
        completedRecentCount: completedCount,
      },
      assignedQueue: activeOnly,
      recentCompleted: enriched.filter((t) => t.status === "CLOSED" || t.status === "ACCEPTED").slice(0, 10),
    };
  }

  // TB-02 Responsable Maintenance (A3 Maintenance Manager) — NO occupancy analytics
  if (user.role === "MAINTENANCE_MANAGER") {
    const ticketScope = scopedTicketWhere(scope);
    const [openTickets, closedTickets, activeContracts] = await Promise.all([
      prisma.maintenanceTicket.findMany({
        where: {
          status: { not: "CLOSED" },
          ...ticketScope,
        },
        include: {
          room: { select: { id: true, code: true, name: true, building: { select: { code: true, name: true } } } },
          assignedAgent: { select: { id: true, fullName: true } },
          reporter: { select: { fullName: true } },
        },
      }),
      prisma.maintenanceTicket.findMany({
        where: { status: "CLOSED", ...ticketScope },
        select: { id: true, actualCost: true, quoteAmount: true, category: true, closedAt: true, updatedAt: true },
        orderBy: { updatedAt: "desc" },
        take: 100,
      }),
      prisma.maintenanceContract.findMany({
        where: {
          isActive: true,
          ...(user.unitType === "RECTORATE"
            ? { rooms: { some: { room: { ownerScope: "RECTORATE" } } } }
            : scope.facultyId
              ? { rooms: { some: { room: { ownerScope: "FACULTY", facultyId: scope.facultyId } } } }
              : { id: "__none__" }),
        },
        select: { id: true, contractCode: true, title: true, nextInspectionDate: true, reminderDaysBefore: true },
      }),
    ]);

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

    const byUrgency = {
      CRITICAL: sortedQueue.filter((t) => t.urgency === "CRITICAL").length,
      HIGH: sortedQueue.filter((t) => t.urgency === "HIGH").length,
      MEDIUM: sortedQueue.filter((t) => t.urgency === "MEDIUM").length,
      LOW: sortedQueue.filter((t) => t.urgency === "LOW").length,
    };

    const costByMonthMap = new Map<string, number>();
    let finalizedCostDzd = 0;
    for (const c of closedTickets) {
      const cost = c.actualCost ?? 0;
      finalizedCostDzd += cost;
      const ym = (c.closedAt ?? c.updatedAt).toISOString().slice(0, 7);
      costByMonthMap.set(ym, (costByMonthMap.get(ym) ?? 0) + cost);
    }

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
        finalizedCostDzd,
        contractsDueSoonCount: contractsDueSoon.length,
      },
      byUrgency,
      costTrend: Array.from(costByMonthMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, totalCostDzd]) => ({ month, totalCostDzd })),
      prioritizedQueue: sortedQueue.slice(0, 30),
      contractsDueSoon,
    };
  }

  // TB-03 Doyen / Secrétaire Général de Faculté (N2) & Faculty Room Mgr (A3)
  if (user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") {
    const facultyId = scope.facultyId || "__none__";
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
              where: { allocation: { status: "PUBLISHED", semester: { status: "PUBLISHED" } } },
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
          where: { status: "PUBLISHED", semester: { status: "PUBLISHED" }, room: { facultyId } },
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
      byBuilding: dash.byBuilding,
      maintenanceSummary: dash.maintenance.byStatusAndType.map((s) => ({
        status: s.status,
        count: s.total,
      })),
      assetConditionSummary: dash.assetCondition.conditionDistribution,
      top5Rooms: rankedRooms.slice(0, 5),
      bottom5Rooms: [...rankedRooms].reverse().slice(0, 5),
    };
  }

  // TB-04 Rectorat / Vice-Rectorat (N3) — 8 Faculties Aggregate (w/ small-group privacy) + Central Scope Only
  if (user.role === "RECTORATE") {
    const threshold = scope.flags.smallGroupPrivacyThreshold;
    const [allFaculties, dash, centralPendingApprovals, centralCriticalAlerts, closedCostAgg] =
      await Promise.all([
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
            room: { ownerScope: "RECTORATE" },
            status: { not: "CLOSED" },
            OR: [{ escalationLevel: { gte: 2 } }, { isRecurrentAlert: true }],
          },
        }),
        prisma.maintenanceTicket.aggregate({
          where: { status: "CLOSED", actualCost: { not: null } },
          _sum: { actualCost: true },
        }),
      ]);

    const facultyRowsMap = new Map(dash.byFaculty.map((f) => [f.facultyId, f]));
    const full8Faculties = allFaculties.map((f) => {
      const m = facultyRowsMap.get(f.id);
      if (!m) {
        return {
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
          suppressedForPrivacy: false,
        };
      }
      const suppressed = m.totalRooms > 0 && m.totalRooms < threshold;
      return {
        ...m,
        bookedHours: suppressed ? null : m.bookedHours,
        availableHours: suppressed ? null : m.availableHours,
        occupancyRate: suppressed ? null : m.occupancyRate,
        suppressedForPrivacy: suppressed,
      };
    });

    const sumFacultyRooms = full8Faculties.reduce((s, f) => s + f.totalRooms, 0);
    const centralRoomsCount = dash.centralAggregate?.totalRooms ?? 0;

    return {
      variant: "TB-04" as const,
      role: user.role,
      campusNow: campusNow.toISOString(),
      month: currentMonth,
      privacyThreshold: threshold,
      kpis: {
        facultiesCount: full8Faculties.length,
        totalRooms: dash.kpis.totalRooms,
        centralRoomsCount,
        occupancyRate: dash.kpis.occupancyRate,
        actualOccupancyRate: dash.kpis.actualOccupancyRate,
        totalBookedHours: dash.kpis.totalBookedHours,
        totalUsedHours: dash.kpis.totalUsedHours,
        centralPendingApprovals,
        criticalAlertsCount: centralCriticalAlerts,
        aggregateMaintenanceCostDzd: closedCostAgg._sum.actualCost ?? 0,
        reconciled: sumFacultyRooms + centralRoomsCount === dash.kpis.totalRooms,
      },
      byFaculty: full8Faculties,
      centralAggregate: dash.centralAggregate,
      byBuilding: dash.byBuilding.filter((b) => b.facultyCode === "RECTORATE"),
    };
  }

  // Personal Homes (STUDENT, TEACHER, LAB_DIRECTOR)
  if (user.role === "STUDENT") {
    const dayEnd = new Date(campusNow.getTime() + 24 * 3600 * 1000);
    const [myFaultReports, pub] = await Promise.all([
      prisma.maintenanceTicket.findMany({
        where: { reporterId: user.id },
        include: { room: { select: { id: true, code: true, name: true } } },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      getPublicOccupancyCalendar({ from: campusNow, to: dayEnd }),
    ]);

    return {
      variant: "STUDENT_HOME" as const,
      role: user.role,
      campusNow: campusNow.toISOString(),
      publicSummary: {
        totalCampusRooms: pub.rooms.length,
        todayPublicBlocksCount: pub.events.length,
      },
      myFaultReports: myFaultReports.map((t) =>
        minimizeMaintenanceTicket(t as unknown as Record<string, unknown>, scope)
      ),
    };
  }

  // TEACHER & LAB_DIRECTOR: scoped bookings, request progress, accessible room categories, notifications
  const [myUpcomingBookings, pendingUsageDeclarations, accessibleRooms, recentNotifications] =
    await Promise.all([
      prisma.reservation.findMany({
        where: {
          requesterId: user.id,
          endTime: { gte: campusNow },
          status: { in: ["REQUESTED", "CONFIRMED"] },
        },
        include: { room: { select: { id: true, code: true, name: true } } },
        orderBy: { startTime: "asc" },
        take: 15,
      }),
      prisma.reservation.findMany({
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
      prisma.room.findMany({
        where: { AND: [scopedRoomWhere(scope), { status: "AVAILABLE" }] },
        select: { id: true, type: true, responsibleUnitId: true },
      }),
      prisma.notification.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 8,
      }),
    ]);

  const byCategoryMap = new Map<string, number>();
  for (const r of accessibleRooms) {
    byCategoryMap.set(r.type, (byCategoryMap.get(r.type) ?? 0) + 1);
  }

  return {
    variant: "PERSONAL" as const,
    role: user.role,
    campusNow: campusNow.toISOString(),
    activeDepartmentsCount: scope.activeUnitIds.length,
    accessibleRoomsCount: accessibleRooms.length,
    accessibleRoomsByCategory: Array.from(byCategoryMap.entries()).map(([type, count]) => ({
      type,
      count,
    })),
    myUpcomingBookings,
    pendingUsageDeclarations,
    recentNotifications,
  };
}
