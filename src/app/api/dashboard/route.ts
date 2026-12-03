import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canApproveReservation, canArbitrateReservation } from "@/lib/permissions";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const now = new Date();
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);

  const [
    totalActiveRooms,
    confirmedToday,
    requestedAll,
    arbitrationAll,
    openTickets,
    dueContracts,
    notifications,
    upcomingBookings,
  ] = await Promise.all([
    prisma.room.count({ where: { status: "AVAILABLE" } }),
    prisma.reservation.count({
      where: {
        status: "CONFIRMED",
        startTime: { lt: endOfDay },
        endTime: { gt: startOfDay },
      },
    }),
    prisma.reservation.findMany({
      where: { status: "REQUESTED", arbitrationRequired: false },
      include: { room: { select: { responsibleUnitId: true, responsibleStaffId: true } } },
    }),
    prisma.reservation.findMany({
      where: { arbitrationRequired: true, arbitrationStatus: "PENDING" },
      include: { room: { select: { responsibleUnitId: true, responsibleStaffId: true } } },
    }),
    prisma.maintenanceTicket.count({
      where: { status: { in: ["REPORTED", "SCHEDULED", "IN_PROGRESS", "ACCEPTED"] } },
    }),
    prisma.maintenanceContract.findMany({ where: { isActive: true } }),
    prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.reservation.findMany({
      where: {
        ...(user.role === "STUDENT" || user.role === "TEACHER"
          ? { requesterId: user.id }
          : {}),
        status: { in: ["CONFIRMED", "REQUESTED"] },
        endTime: { gte: now },
      },
      include: {
        room: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      },
      orderBy: { startTime: "asc" },
      take: 6,
    }),
  ]);

  const pendingApprovals = requestedAll.filter((r) => canApproveReservation(user, r.room)).length;
  const openArbitrations = arbitrationAll.filter((r) =>
    canArbitrateReservation(user, r.arbitrationScope, r.room)
  ).length;
  const dueContractCount = dueContracts.filter(
    (c) => Date.now() >= c.nextInspectionDate.getTime() - c.reminderDaysBefore * 86400000
  ).length;

  return NextResponse.json({
    kpis: {
      totalActiveRooms,
      confirmedToday,
      pendingApprovals,
      openTickets,
      openArbitrations,
      dueContractCount,
    },
    notifications,
    upcomingBookings,
  });
}
