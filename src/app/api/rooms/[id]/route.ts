import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RoomCondition, RoomStatus, RoomType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  canAllocateRoom,
  canEditRoomDetails,
  canReadReservation,
  canRequestUsageType,
  canViewMaintenanceCosts,
  isWithinAtsScope,
} from "@/lib/permissions";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (user.role === "RECTORATE") {
    return NextResponse.json(
      { error: "Forbidden: Rectorate cannot open individual rooms or booking identities" },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const room = await prisma.room.findUnique({
    where: { id },
    include: {
      faculty: { include: { university: true } },
      building: { include: { faculty: { include: { university: true } } } },
      block: true,
      floor: true,
      responsibleUnit: true,
      responsibleStaff: { select: { id: true, fullName: true, email: true, role: true } },
      plans: true,
      allocationHistories: {
        include: {
          fromUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
          toUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
          actor: { select: { id: true, fullName: true, role: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      },
      reservations: {
        where: {
          status: { in: ["CONFIRMED", "REQUESTED"] },
          endTime: { gte: new Date(Date.now() - 24 * 3600 * 1000) },
        },
        include: {
          requester: { select: { id: true, fullName: true, role: true } },
        },
        orderBy: { startTime: "asc" },
        take: 30,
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

  // Faculty & ATS scope boundary checks on room detail
  if (user.role === "FACULTY" && room.facultyId !== user.facultyId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (user.role === "ATS_STAFF" && !isWithinAtsScope(user, room)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Filter reservations strictly by read access so unauthorized dept heads NEVER see pending requests!
  const visibleReservations = room.reservations
    .filter((r) => canReadReservation(user, { requesterId: r.requesterId, status: r.status, room }))
    .map((r) => r);

  const showCosts = canViewMaintenanceCosts(user, room);
  const canReadMaintenanceList =
    user.role === "ATS_STAFF" ||
    user.role === "FACULTY" ||
    (user.role === "DEPT_HEAD" && room.responsibleUnitId === user.unitId) ||
    (user.role === "LAB_DIRECTOR" && room.responsibleUnitId === user.unitId);

  const maintenanceTickets = (canReadMaintenanceList
    ? room.maintenanceTickets
    : room.maintenanceTickets.filter((t) => t.reporterId === user.id)
  ).map((t) => ({
    ...t,
    quoteAmount: showCosts ? t.quoteAmount : null,
    actualCost: showCosts ? t.actualCost : null,
    r7Decision: showCosts ? t.r7Decision : null,
  }));

  const canAlloc = canAllocateRoom(user, room).allowed;
  const facultyDepartments = canAlloc
    ? await prisma.organizationalUnit.findMany({
        where: { facultyId: room.facultyId, type: "DEPARTMENT" },
        orderBy: { code: "asc" },
      })
    : [];

  const canBook = canRequestUsageType(
    user,
    user.role === "STUDENT" ? "FREE_USE" : "REGULAR_CLASS",
    room
  ).allowed;

  return NextResponse.json({
    room: {
      ...room,
      reservations: visibleReservations,
      maintenanceTickets,
      canViewCosts: showCosts,
      canEdit: canEditRoomDetails(user, room),
      canAllocate: canAlloc,
      canBook,
      facultyDepartments,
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

  if (!canEditRoomDetails(user, room)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = updateRoomSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  // Dept heads cannot put a room directly into MAINTENANCE or touch allocation/faculty fields
  const data = { ...parsed.data };
  if (user.role === "DEPT_HEAD") {
    delete data.condition;
    delete data.areaSqm;
    delete data.estimatedValue;
    if (data.status === "MAINTENANCE") {
      return NextResponse.json(
        { error: "Only ATS staff can place a room into maintenance status" },
        { status: 403 }
      );
    }
  }

  const updated = await prisma.room.update({
    where: { id },
    data,
  });

  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: "ROOM_UPDATED",
      entityType: "Room",
      entityId: id,
      details: data,
    },
  });

  return NextResponse.json({ room: updated });
}
