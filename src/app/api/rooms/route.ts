import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { OwnerScope, Prisma, RoomCondition, RoomStatus, RoomType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  canAllocateRoom,
  canCreateRoomInScope,
  canManageRoomRegister,
  canRequestUsageType,
} from "@/lib/permissions";
import { computeExamCapacity, rankRoomsByCapacityFit } from "@/lib/services/rooms";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const q = sp.get("q")?.trim() || "";
  const type = sp.get("type") as RoomType | null;
  const buildingId = sp.get("buildingId") || "";
  const facultyIdParam = sp.get("facultyId") || "";
  const unitId = sp.get("unitId") || "";
  const ownerScopeParam = sp.get("ownerScope") as OwnerScope | null;
  const minCapacity = Number(sp.get("minCapacity") || 0);
  const minExamCapacity = Number(sp.get("minExamCapacity") || 0);
  const equipmentParam = sp.get("equipment") || "";
  const requiredEquipment = equipmentParam
    ? equipmentParam.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const wheelchairAccess = sp.get("wheelchairAccess") === "true";
  const freeUseOnly = sp.get("freeUseOnly") === "true";
  const bookableOnly = sp.get("bookable") === "true";
  const allocationFilter = sp.get("allocation") || "";
  const startTimeStr = sp.get("startTime");
  const endTimeStr = sp.get("endTime");
  const availableOnly = sp.get("availableOnly") === "true";

  const startTime = startTimeStr ? new Date(startTimeStr) : null;
  const endTime = endTimeStr ? new Date(endTimeStr) : null;
  const hasRange =
    startTime &&
    endTime &&
    !Number.isNaN(startTime.getTime()) &&
    !Number.isNaN(endTime.getTime()) &&
    endTime > startTime;

  const roleScopeWhere: Prisma.RoomWhereInput = {};
  if (
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "MAINTENANCE_MANAGER" ||
    user.role === "MAINTENANCE_AGENT" ||
    user.role === "ATS_STAFF"
  ) {
    if (!bookableOnly && user.unitType !== "RECTORATE") {
      roleScopeWhere.facultyId = user.facultyId || "__none__";
    }
  } else if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR") {
    if (!bookableOnly) {
      roleScopeWhere.OR = [
        { responsibleUnitId: user.unitId || "__none__" },
        {
          semesterAllocations: {
            some: {
              status: "PUBLISHED",
              isShared: true,
              sharedSlots: { some: { unitId: user.unitId || "__none__" } },
            },
          },
        },
      ];
    }
  }

  const allocationWhere: Prisma.RoomWhereInput =
    allocationFilter === "unallocated"
      ? { responsibleUnitId: null }
      : allocationFilter === "allocated"
        ? { responsibleUnitId: { not: null } }
        : unitId === "UNALLOCATED"
          ? { responsibleUnitId: null }
          : unitId
            ? { responsibleUnitId: unitId }
            : {};

  const rooms = await prisma.room.findMany({
    where: {
      ...roleScopeWhere,
      ...allocationWhere,
      ...(facultyIdParam ? { facultyId: facultyIdParam } : {}),
      ...(ownerScopeParam ? { ownerScope: ownerScopeParam } : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
              { nameEn: { contains: q, mode: "insensitive" } },
              { nameAr: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(type ? { type } : {}),
      ...(buildingId ? { buildingId } : {}),
      ...(minCapacity > 0 ? { maxCapacity: { gte: minCapacity } } : {}),
      ...(minExamCapacity > 0 ? { examCapacity: { gte: minExamCapacity } } : {}),
      ...(wheelchairAccess ? { wheelchairAccess: true } : {}),
      ...(freeUseOnly ? { freeUseEligible: true } : {}),
      ...(requiredEquipment.length > 0 ? { facilities: { hasEvery: requiredEquipment } } : {}),
    },
    include: {
      faculty: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true, ownerScope: true } },
      block: { select: { id: true, code: true, name: true } },
      floor: { select: { id: true, levelNumber: true, label: true } },
      responsibleUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true, type: true, facultyId: true } },
      responsibleStaff: { select: { id: true, fullName: true, email: true } },
      _count: { select: { inventoryItems: true } },
    },
    orderBy: { code: "asc" },
  });

  let busyRoomIds = new Set<string>();
  let maintRoomIds = new Set<string>();

  if (hasRange && rooms.length > 0) {
    const roomIds = rooms.map((r) => r.id);
    const [overlaps, maintOverlaps] = await Promise.all([
      prisma.reservation.findMany({
        where: {
          roomId: { in: roomIds },
          status: "CONFIRMED",
          startTime: { lt: endTime! },
          endTime: { gt: startTime! },
        },
        select: { roomId: true },
      }),
      prisma.maintenanceTicket.findMany({
        where: {
          roomId: { in: roomIds },
          isBlocking: true,
          status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
          scheduledStart: { lt: endTime! },
          scheduledEnd: { gt: startTime! },
        },
        select: { roomId: true },
      }),
    ]);
    busyRoomIds = new Set(overlaps.map((o) => o.roomId));
    maintRoomIds = new Set(maintOverlaps.map((m) => m.roomId));
  }

  const filteredRooms = rooms
    .map((r) => {
      const slotStatus =
        r.status === "INACTIVE"
          ? "INACTIVE"
          : r.status === "MAINTENANCE" || maintRoomIds.has(r.id)
            ? "MAINTENANCE"
            : busyRoomIds.has(r.id)
              ? "BOOKED"
              : "AVAILABLE";
      const requestPerm = canRequestUsageType(user, "REGULAR_CLASS", r);
      return {
        ...r,
        inventoryCount: r._count.inventoryItems,
        isAllocated: Boolean(r.responsibleUnitId),
        requestable: requestPerm.allowed,
        canAllocate: canAllocateRoom(user, r).allowed,
        canManageRegister: canManageRoomRegister(user, r),
        slotAvailable: hasRange ? slotStatus === "AVAILABLE" : r.status === "AVAILABLE",
        slotStatus,
      };
    })
    .filter((r) => (!availableOnly ? true : r.slotAvailable));

  const enriched =
    minCapacity > 0
      ? rankRoomsByCapacityFit(filteredRooms, minCapacity)
      : minExamCapacity > 0
        ? rankRoomsByCapacityFit(filteredRooms, minExamCapacity * 2)
        : filteredRooms;

  const isFacultyRole =
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "MAINTENANCE_MANAGER" ||
    user.role === "MAINTENANCE_AGENT";

  const buildingFilter =
    isFacultyRole && user.unitType !== "RECTORATE"
      ? { facultyId: user.facultyId || "__none__" }
      : {};
  const unitFilter =
    isFacultyRole && user.unitType !== "RECTORATE"
      ? { facultyId: user.facultyId || "__none__", type: "DEPARTMENT" as const }
      : { type: "DEPARTMENT" as const };

  const [buildings, units, faculties] = await Promise.all([
    prisma.building.findMany({ where: buildingFilter, orderBy: { code: "asc" } }),
    prisma.organizationalUnit.findMany({ where: unitFilter, orderBy: { code: "asc" } }),
    prisma.faculty.findMany({ orderBy: { code: "asc" } }),
  ]);

  return NextResponse.json({ rooms: enriched, buildings, units, faculties });
}

const roomSchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2),
  nameEn: z.string().min(2).optional(),
  nameAr: z.string().min(2).optional(),
  type: z.nativeEnum(RoomType),
  buildingId: z.string(),
  blockId: z.string(),
  floorId: z.string(),
  normalCapacity: z.number().int().min(1),
  maxCapacity: z.number().int().min(1),
  examCapacity: z.number().int().min(1).optional(),
  facilities: z.array(z.string()).default([]),
  wheelchairAccess: z.boolean().default(false),
  freeUseEligible: z.boolean().default(false),
  responsibleUnitId: z.string().nullable().optional(),
  responsibleStaffId: z.string().nullable().optional(),
  status: z.nativeEnum(RoomStatus).default("AVAILABLE"),
  areaSqm: z.number().positive().default(60),
  constructionYear: z.number().int().min(1950).max(2030).default(2012),
  condition: z.nativeEnum(RoomCondition).default("GOOD"),
  estimatedValue: z.number().nonnegative().default(5000000),
  notes: z.string().nullable().optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = roomSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid room payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const building = await prisma.building.findUnique({ where: { id: parsed.data.buildingId } });
  if (!building) {
    return NextResponse.json({ error: "Building not found" }, { status: 404 });
  }

  if (
    !canCreateRoomInScope(user, {
      ownerScope: building.ownerScope,
      facultyId: building.facultyId,
    })
  ) {
    return NextResponse.json(
      { error: "Forbidden: You cannot create rooms outside your institutional scope." },
      { status: 403 }
    );
  }

  const unitId =
    building.ownerScope === "RECTORATE" ? null : parsed.data.responsibleUnitId || null;

  if (unitId) {
    const unit = await prisma.organizationalUnit.findUnique({ where: { id: unitId } });
    if (!unit) return NextResponse.json({ error: "Department not found" }, { status: 404 });
    if (unit.facultyId !== building.facultyId || unit.type !== "DEPARTMENT") {
      return NextResponse.json(
        { error: "Cross-faculty or non-department unit rejected" },
        { status: 403 }
      );
    }
  }

  const examCapacity = parsed.data.examCapacity ?? computeExamCapacity(parsed.data.normalCapacity);

  const created = await prisma.$transaction(async (tx) => {
    const room = await tx.room.create({
      data: {
        ...parsed.data,
        ownerScope: building.ownerScope,
        facultyId: building.facultyId,
        responsibleUnitId: unitId,
        examCapacity,
        nameEn: parsed.data.nameEn || parsed.data.name,
        nameAr: parsed.data.nameAr || parsed.data.name,
      },
    });
    if (unitId) {
      await tx.roomAllocationHistory.create({
        data: {
          roomId: room.id,
          fromUnitId: null,
          toUnitId: unitId,
          actorId: user.id,
          reason: "Initial allocation on room creation",
        },
      });
    }
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        action: "ROOM_CREATED",
        entityType: "Room",
        entityId: room.id,
        details: {
          code: room.code,
          ownerScope: building.ownerScope,
          facultyId: building.facultyId,
          responsibleUnitId: unitId,
          examCapacity,
        },
      },
    });
    return room;
  });

  return NextResponse.json({ room: created }, { status: 201 });
}
