import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RoomCondition, RoomStatus, RoomType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  canAllocateRoom,
  canApproveReservation,
  canEditRoomDetails,
  canManageRoomRegister,
  canReadReservation,
  canRequestUsageType,
  canViewMaintenanceCosts,
  isWithinMaintenanceScope,
} from "@/lib/permissions";
import { computeExamCapacity } from "@/lib/services/rooms";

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
      faculty: { include: { university: true } },
      building: {
        include: {
          faculty: { include: { university: true } },
          openingSchedules: { orderBy: { dayOfWeek: "asc" } },
        },
      },
      block: true,
      floor: true,
      responsibleUnit: true,
      responsibleStaff: { select: { id: true, fullName: true, email: true, role: true } },
      plans: true,
      inventoryItems: { orderBy: { inventoryCode: "asc" } },
      semesterAllocations: {
        include: {
          semester: true,
          assignedUnit: true,
          sharedSlots: { include: { unit: true }, orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }] },
        },
        orderBy: { createdAt: "desc" },
        take: 4,
      },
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
        take: 40,
      },
      maintenanceTickets: {
        include: {
          reporter: { select: { id: true, fullName: true } },
          assignedAgent: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      },
    },
  });

  if (!room) return NextResponse.json({ error: "Room not found" }, { status: 404 });

  if (user.role === "STUDENT") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  } else if (user.role === "RECTORATE") {
    if (room.ownerScope !== "RECTORATE") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  } else if (user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER") {
    if (room.ownerScope === "RECTORATE" || room.facultyId !== user.facultyId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  } else if (
    user.role === "MAINTENANCE_MANAGER" ||
    user.role === "MAINTENANCE_AGENT" ||
    user.role === "ATS_STAFF"
  ) {
    if (!isWithinMaintenanceScope(user, room)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  } else if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR") {
    const hasPublishedShared = room.semesterAllocations.some(
      (a) =>
        a.status === "PUBLISHED" &&
        a.semester.status !== "DRAFT" &&
        ((!a.isShared && a.assignedUnitId === user.unitId) ||
          (a.isShared && a.sharedSlots.some((s) => s.unitId === user.unitId)))
    );
    if (room.responsibleUnitId !== user.unitId && !hasPublishedShared) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  } else if (user.role === "TEACHER") {
    if (room.status === "INACTIVE") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const visibleReservations = room.reservations
    .filter((r) => canReadReservation(user, { requesterId: r.requesterId, status: r.status, room }))
    .map((r) => r);

  const showCosts = canViewMaintenanceCosts(user, room);
  const canReadMaintenanceList =
    user.role === "MAINTENANCE_MANAGER" ||
    user.role === "MAINTENANCE_AGENT" ||
    user.role === "ATS_STAFF" ||
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "RECTORATE" ||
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
  const facultyDepartments =
    canAlloc && room.facultyId
      ? await prisma.organizationalUnit.findMany({
          where: { facultyId: room.facultyId, type: "DEPARTMENT" },
          orderBy: { code: "asc" },
        })
      : [];

  const canBook = canRequestUsageType(user, "REGULAR_CLASS", room).allowed;

  const filteredSemesterAllocations = canManageRoomRegister(user, room)
    ? room.semesterAllocations
    : room.semesterAllocations
        .filter((a) => a.status === "PUBLISHED" && a.semester.status !== "DRAFT")
        .map((a) => ({
          ...a,
          sharedSlots:
            user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR"
              ? a.sharedSlots.filter((s) => s.unitId === user.unitId)
              : a.sharedSlots,
        }));

  return NextResponse.json({
    room: {
      ...room,
      semesterAllocations: filteredSemesterAllocations,
      reservations: visibleReservations,
      maintenanceTickets,
      canViewCosts: showCosts,
      canEdit: canEditRoomDetails(user, room),
      canManageRegister: canManageRoomRegister(user, room),
      canApprove: canApproveReservation(user, room),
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
  examCapacity: z.number().int().min(1).optional(),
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

  const data = { ...parsed.data };
  if (user.role === "DEPT_HEAD") {
    delete data.condition;
    delete data.areaSqm;
    delete data.estimatedValue;
    delete data.examCapacity;
    delete data.normalCapacity;
    delete data.maxCapacity;
    if (data.status === "MAINTENANCE") {
      return NextResponse.json(
        { error: "Only maintenance managers/agents can place a room into maintenance status" },
        { status: 403 }
      );
    }
  } else if (data.normalCapacity !== undefined && data.examCapacity === undefined) {
    data.examCapacity = computeExamCapacity(data.normalCapacity);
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
