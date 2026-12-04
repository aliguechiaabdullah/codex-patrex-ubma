import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  canApproveR7Quote,
  canExecuteMaintenance,
  canManageMaintenance,
  canReadMaintenanceTicket,
  canScheduleMaintenance,
  canViewMaintenanceCosts,
} from "@/lib/permissions";
import { findCompatibleAlternatives } from "@/lib/services/reservations";
import { getCampusNow } from "@/lib/clock";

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
      inventoryItem: { select: { id: true, inventoryCode: true, description: true, condition: true } },
      assignedAgent: { select: { id: true, fullName: true, email: true } },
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

  if (!canReadMaintenanceTicket(user, ticket)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const showCosts = canViewMaintenanceCosts(user, ticket.room);
  const canSched = canScheduleMaintenance(user, ticket.room);
  const canExec = canExecuteMaintenance(user, ticket.room);
  const campusNow = await getCampusNow();

  const [affectedWithAlts, availableAgents] = await Promise.all([
    Promise.all(
      ticket.affectedReservations.map(async (res) => {
        const alternatives = await findCompatibleAlternatives({
          excludedRoomId: ticket.roomId,
          startTime: res.startTime,
          endTime: res.endTime,
          headcount: res.headcount,
          requiredEquipment: res.requiredEquipment,
          usageType: res.usageType,
          isEmd: res.isEmd,
          requesterRole: res.requester.role,
          limit: 3,
        });
        return { ...res, alternatives };
      })
    ),
    canSched
      ? prisma.user.findMany({
          where: {
            role: "MAINTENANCE_AGENT",
            isActive: true,
            ...(ticket.room.ownerScope === "RECTORATE"
              ? { unit: { type: "RECTORATE" } }
              : ticket.room.facultyId
                ? { unit: { facultyId: ticket.room.facultyId } }
                : {}),
          },
          select: { id: true, fullName: true, email: true },
          orderBy: { fullName: "asc" },
        })
      : Promise.resolve([]),
  ]);

  return NextResponse.json({
    ticket: {
      ...ticket,
      quoteAmount: showCosts ? ticket.quoteAmount : null,
      actualCost: showCosts ? ticket.actualCost : null,
      r7Decision: showCosts ? ticket.r7Decision : null,
      r7DecisionNote: showCosts ? ticket.r7DecisionNote : null,
      affectedReservations: affectedWithAlts,
    },
    availableAgents,
    campusNow: campusNow.toISOString(),
    permissions: {
      canManage: canManageMaintenance(user, ticket.room),
      canSchedule: canSched,
      canExecute: canExec,
      canViewCosts: showCosts,
      canDecideR7: canApproveR7Quote(user, ticket.room),
    },
  });
}
