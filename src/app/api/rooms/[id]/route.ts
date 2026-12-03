import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RoomCondition, RoomStatus, RoomType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canCreateOrEditRoom, canViewMaintenanceCosts } from "@/lib/permissions";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const room = await prisma.room.findUnique({
    where: { id },
    include: {
      building: { include: { faculty: { include: { university: true } } } },
      block: true,
      floor: true,
      responsibleUnit: true,
      responsibleStaff: { select: { id: true, fullName: true, email: true, role: true } },
      plans: true,
      reservations: {
        where: {
          status: { in: ["CONFIRMED", "REQUESTED"] },
          endTime: { gte: new Date(Date.now() - 24 * 3600 * 1000) },
        },
        include: {
          requester: { select: { id: true, fullName: true, role: true } },
        },
        orderBy: { startTime: "asc" },
        take: 20,
      },
      maintenanceTickets: {
        include: {
          reporter: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      },
    },
  });

  if (!room) return NextResponse.json({ error: "Room not found" }, { status: 404 });

  const showCosts = canViewMaintenanceCosts(user, room);
  const maintenanceTickets = room.maintenanceTickets.map((t) => ({
    ...t,
    quoteAmount: showCosts ? t.quoteAmount : null,
    actualCost: showCosts ? t.actualCost : null,
    r7Decision: showCosts ? t.r7Decision : null,
  }));

  return NextResponse.json({
    room: {
      ...room,
      maintenanceTickets,
      canViewCosts: showCosts,
      canEdit: canCreateOrEditRoom(user, room),
    },
  });
}

const updateRoomSchema = z.object({
  name: z.string().min(2).optional(),
  nameEn: z.string().min(2).optional(),
  nameAr: z.string().min(2).optional(),
  type: z.nativeEnum(RoomType).optional(),
  normalCapacity: z.number().int().min(1).optional(),
  maxCapacity: z.number().int().min(1).optional(),
  facilities: z.array(z.string()).optional(),
  wheelchairAccess: z.boolean().optional(),
  freeUseEligible: z.boolean().optional(),
  status: z.nativeEnum(RoomStatus).optional(),
  condition: z.nativeEnum(RoomCondition).optional(),
  areaSqm: z.number().positive().optional(),
  estimatedValue: z.number().nonnegative().optional(),
  notes: z.string().nullable().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const room = await prisma.room.findUnique({ where: { id } });
  if (!room) return NextResponse.json({ error: "Room not found" }, { status: 404 });

  if (!canCreateOrEditRoom(user, room)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = updateRoomSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const updated = await prisma.room.update({
    where: { id },
    data: parsed.data,
  });

  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: "ROOM_UPDATED",
      entityType: "Room",
      entityId: id,
      details: parsed.data,
    },
  });

  return NextResponse.json({ room: updated });
}
