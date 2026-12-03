import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canApproveR7Quote, canManageMaintenance, canViewMaintenanceCosts } from "@/lib/permissions";
import { findCompatibleAlternatives } from "@/lib/services/reservations";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const ticket = await prisma.maintenanceTicket.findUnique({
    where: { id },
    include: {
      room: { include: { building: true, responsibleUnit: true } },
      reporter: { select: { id: true, fullName: true, email: true, role: true } },
      acceptedBy: { select: { id: true, fullName: true } },
      closedBy: { select: { id: true, fullName: true } },
      r7DecidedBy: { select: { id: true, fullName: true } },
      timelines: {
        include: { actor: { select: { id: true, fullName: true, role: true } } },
        orderBy: { createdAt: "asc" },
      },
      affectedReservations: {
        include: {
          requester: { select: { id: true, fullName: true, email: true, role: true } },
        },
        orderBy: { startTime: "asc" },
      },
    },
  });

  if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });

  if ((user.role === "STUDENT" || user.role === "TEACHER") && ticket.reporterId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const showCosts = canViewMaintenanceCosts(user, ticket.room);

  // Compute suggested alternatives for affected reservations
  const affectedWithAlts = await Promise.all(
    ticket.affectedReservations.map(async (res) => {
      const alternatives = await findCompatibleAlternatives({
        excludedRoomId: ticket.roomId,
        startTime: res.startTime,
        endTime: res.endTime,
        headcount: res.headcount,
        requiredEquipment: res.requiredEquipment,
        requesterRole: res.requester.role,
        limit: 3,
      });
      return { ...res, alternatives };
    })
  );

  return NextResponse.json({
    ticket: {
      ...ticket,
      quoteAmount: showCosts ? ticket.quoteAmount : null,
      actualCost: showCosts ? ticket.actualCost : null,
      r7Decision: showCosts ? ticket.r7Decision : null,
      r7DecisionNote: showCosts ? ticket.r7DecisionNote : null,
      affectedReservations: affectedWithAlts,
    },
    permissions: {
      canManage: canManageMaintenance(user, ticket.room),
      canViewCosts: showCosts,
      canDecideR7: canApproveR7Quote(user),
    },
  });
}
