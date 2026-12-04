import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { computeRectorateAnalytics } from "@/lib/services/reports";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  // 1. RECTORATE / N3 — Strictly read-only aggregate analytics ONLY (no individual bookings or requester names)
  if (user.role === "RECTORATE") {
    const analytics = await computeRectorateAnalytics(currentMonth);
    return NextResponse.json({
      roleView: "RECTORATE_ANALYTICS",
      analytics,
    });
  }

  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);

  // 2. FACULTÉ / N2 — Room allocation & read-only booking overview within own faculty
  if (user.role === "FACULTY") {
    const facultyId = user.facultyId || "__none__";
    const [rooms, departments, recentAllocations, reservations, maintenanceCount] =
      await Promise.all([
        prisma.room.findMany({
          where: { facultyId },
          include: {
            building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
            floor: { select: { label: true } },
            responsibleUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
          },
          orderBy: { code: "asc" },
        }),
        prisma.organizationalUnit.findMany({
          where: { facultyId, type: "DEPARTMENT" },
          orderBy: { code: "asc" },
        }),
        prisma.roomAllocationHistory.findMany({
          where: { room: { facultyId } },
          include: {
            room: { select: { id: true, code: true, name: true } },
            fromUnit: { select: { code: true, name: true, nameEn: true, nameAr: true } },
            toUnit: { select: { code: true, name: true, nameEn: true, nameAr: true } },
            actor: { select: { fullName: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 10,
        }),
        prisma.reservation.findMany({
          where: {
            room: { facultyId },
            status: { in: ["REQUESTED", "CONFIRMED"] },
            endTime: { gte: startOfDay },
          },
          include: {
            room: {
              select: {
                id: true,
                code: true,
                name: true,
                nameEn: true,
                nameAr: true,
                responsibleUnit: { select: { code: true, name: true, nameEn: true, nameAr: true } },
              },
            },
            requester: { select: { fullName: true, role: true } },
          },
          orderBy: { startTime: "asc" },
          take: 25,
        }),
        prisma.maintenanceTicket.count({
          where: {
            room: { facultyId },
            status: { in: ["REPORTED", "SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
          },
        }),
      ]);

    const allocatedRooms = rooms.filter((r) => r.responsibleUnitId !== null).length;
    const unallocatedRooms = rooms.length - allocatedRooms;
    const pendingInFaculty = reservations.filter((r) => r.status === "REQUESTED").length;
    const confirmedInFaculty = reservations.filter((r) => r.status === "CONFIRMED").length;

    return NextResponse.json({
      roleView: "FACULTY_ALLOCATION",
      facultySummary: {
        totalRooms: rooms.length,
        allocatedRooms,
        unallocatedRooms,
        pendingInFaculty,
        confirmedInFaculty,
        openTicketsInFaculty: maintenanceCount,
        departments,
        rooms,
        recentAllocations,
        reservations,
      },
    });
  }

  // 3. CHEF DE DÉPARTEMENT / N1 — My Department's Rooms & Pending Requests
  if (user.role === "DEPT_HEAD") {
    const unitId = user.unitId || "__none__";
    const [myRooms, pendingRequests, pendingArbitrations, confirmedTodayCount, notifications] =
      await Promise.all([
        prisma.room.findMany({
          where: { responsibleUnitId: unitId },
          include: {
            building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
            floor: { select: { label: true } },
          },
          orderBy: { code: "asc" },
        }),
        prisma.reservation.findMany({
          where: {
            status: "REQUESTED",
            arbitrationRequired: false,
            room: { responsibleUnitId: unitId },
          },
          include: {
            room: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
            requester: { select: { id: true, fullName: true, role: true, email: true } },
          },
          orderBy: { startTime: "asc" },
          take: 25,
        }),
        prisma.reservation.findMany({
          where: {
            arbitrationRequired: true,
            arbitrationStatus: "PENDING",
            room: { responsibleUnitId: unitId },
          },
          include: {
            room: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
            requester: { select: { id: true, fullName: true, role: true } },
          },
          orderBy: { createdAt: "desc" },
        }),
        prisma.reservation.count({
          where: {
            status: "CONFIRMED",
            room: { responsibleUnitId: unitId },
            startTime: { lt: endOfDay },
            endTime: { gt: startOfDay },
          },
        }),
        prisma.notification.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
          take: 6,
        }),
      ]);

    return NextResponse.json({
      roleView: "DEPT_HEAD_OPERATIONS",
      deptSummary: {
        myRoomsCount: myRooms.length,
        pendingRequestsCount: pendingRequests.length,
        pendingArbitrationsCount: pendingArbitrations.length,
        confirmedTodayCount,
        myRooms,
        pendingRequests,
        pendingArbitrations,
      },
      notifications,
    });
  }

  // 4. ATS_STAFF — Maintenance & Technical Operations in Faculty Scope
  if (user.role === "ATS_STAFF") {
    const facultyId = user.facultyId || "__none__";
    const [activeTickets, roomsInMaintenance, dueContracts, notifications] = await Promise.all([
      prisma.maintenanceTicket.findMany({
        where: {
          room: { facultyId },
          status: { in: ["REPORTED", "SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
        },
        include: {
          room: {
            select: {
              id: true,
              code: true,
              name: true,
              nameEn: true,
              nameAr: true,
              building: { select: { name: true } },
            },
          },
          reporter: { select: { fullName: true, role: true } },
          _count: { select: { affectedReservations: true } },
        },
        orderBy: [{ urgency: "desc" }, { createdAt: "desc" }],
        take: 20,
      }),
      prisma.room.findMany({
        where: { facultyId, status: "MAINTENANCE" },
        select: { id: true, code: true, name: true, nameEn: true, nameAr: true },
      }),
      prisma.maintenanceContract.findMany({ where: { isActive: true } }),
      prisma.notification.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
    ]);

    const dueContractCount = dueContracts.filter(
      (c) => Date.now() >= c.nextInspectionDate.getTime() - c.reminderDaysBefore * 86400000
    ).length;

    return NextResponse.json({
      roleView: "ATS_MAINTENANCE",
      atsSummary: {
        reportedCount: activeTickets.filter((t) => t.status === "REPORTED").length,
        inProgressCount: activeTickets.filter((t) =>
          ["SCHEDULED", "IN_PROGRESS"].includes(t.status)
        ).length,
        acceptedCount: activeTickets.filter((t) => t.status === "ACCEPTED").length,
        dueContractCount,
        roomsInMaintenance,
        activeTickets,
      },
      notifications,
    });
  }

  // 5. TEACHER / STUDENT / LAB_DIRECTOR — Room search + own requests & fault reports
  const [eligibleRoomsCount, myReservations, myOpenFaults, notifications] = await Promise.all([
    prisma.room.count({
      where: {
        status: "AVAILABLE",
        responsibleUnitId: { not: null },
        ...(user.role === "STUDENT" ? { freeUseEligible: true } : {}),
      },
    }),
    prisma.reservation.findMany({
      where: {
        requesterId: user.id,
        endTime: { gte: startOfDay },
      },
      include: {
        room: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      },
      orderBy: { startTime: "asc" },
      take: 10,
    }),
    prisma.maintenanceTicket.count({
      where: {
        reporterId: user.id,
        status: { in: ["REPORTED", "SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
      },
    }),
    prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
  ]);

  return NextResponse.json({
    roleView: "REQUESTER_HOME",
    requesterSummary: {
      eligibleRoomsCount,
      myPendingCount: myReservations.filter((r) => r.status === "REQUESTED").length,
      myConfirmedCount: myReservations.filter((r) => r.status === "CONFIRMED").length,
      myOpenFaults,
    },
    upcomingBookings: myReservations,
    notifications,
  });
}
