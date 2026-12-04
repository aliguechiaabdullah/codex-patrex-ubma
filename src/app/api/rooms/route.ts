import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma, RoomCondition, RoomStatus, RoomType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAllocateRoom, canCreateRoomInFaculty, canRequestUsageType } from "@/lib/permissions";
import { rankRoomsByCapacityFit } from "@/lib/services/rooms";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (user.role === "RECTORATE") {
    return NextResponse.json(
      { error: "Forbidden: Rectorate access is restricted to aggregate analytics" },
      { status: 403 }
    );
  }

  const sp = req.nextUrl.searchParams;
  const q = sp.get("q")?.trim() || "";
  const type = sp.get("type") as RoomType | null;
  const buildingId = sp.get("buildingId") || "";
  const unitId = sp.get("unitId") || "";
  const minCapacity = Number(sp.get("minCapacity") || 0);
  const equipmentParam = sp.get("equipment") || "";
  const requiredEquipment = equipmentParam
    ? equipmentParam.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const wheelchairAccess = sp.get("wheelchairAccess") === "true";
  const freeUseOnly = sp.get("freeUseOnly") === "true";
  const bookableOnly = sp.get("bookable") === "true";
  const allocationFilter = sp.get("allocation") || ""; // "allocated" | "unallocated" | ""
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

  // Enforce role scope on room reads:
  // - FACULTY & ATS_STAFF: own faculty only
  // - DEPT_HEAD: own department rooms in management view; only allocated rooms when searching bookable rooms
  // - LAB_DIRECTOR: own unit in management view; allocated rooms when bookable
  // - TEACHER / STUDENT: browses rooms (unallocated flagged non-requestable; bookable filter excludes unallocated)
  const roleScopeWhere: Prisma.RoomWhereInput = {};
  if (user.role === "FACULTY" || user.role === "ATS_STAFF") {
    roleScopeWhere.facultyId = user.facultyId || "__none__";
  } else if (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR") {
    if (bookableOnly) {
      roleScopeWhere.responsibleUnitId = { not: null };
    } else {
      roleScopeWhere.responsibleUnitId = user.unitId || "__none__";
    }
  } else if (bookableOnly) {
    roleScopeWhere.responsibleUnitId = { not: null };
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
      ...(wheelchairAccess ? { wheelchairAccess: true } : {}),
      ...(freeUseOnly ? { freeUseEligible: true } : {}),
      ...(requiredEquipment.length > 0 ? { facilities: { hasEvery: requiredEquipment } } : {}),
    },
    include: {
      faculty: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      block: { select: { id: true, code: true, name: true } },
      floor: { select: { id: true, levelNumber: true, label: true } },
      responsibleUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true, type: true, facultyId: true } },
      responsibleStaff: { select: { id: true, fullName: true, email: true } },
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
          status: { in: ["SCHEDULED", "IN_PROGRESS"] },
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
      const requestPerm = canRequestUsageType(
        user,
        user.role === "STUDENT" ? "FREE_USE" : "REGULAR_CLASS",
        r
      );
      return {
        ...r,
        isAllocated: Boolean(r.responsibleUnitId),
        requestable: requestPerm.allowed,
        canAllocate: canAllocateRoom(user, r).allowed,
        slotAvailable: hasRange ? slotStatus === "AVAILABLE" : r.status === "AVAILABLE",
        slotStatus,
      };
    })
    .filter((r) => (!availableOnly ? true : r.slotAvailable));

  const enriched = minCapacity > 0 ? rankRoomsByCapacityFit(filteredRooms, minCapacity) : filteredRooms;

  const buildingFilter =
    user.role === "FACULTY" || user.role === "ATS_STAFF"
      ? { facultyId: user.facultyId || "__none__" }
      : {};
  const unitFilter =
    user.role === "FACULTY"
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
    return NextResponse.json({ error: "Invalid room payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const building = await prisma.building.findUnique({ where: { id: parsed.data.buildingId } });
  if (!building) {
    return NextResponse.json({ error: "Building not found" }, { status: 404 });
  }

  if (!canCreateRoomInFaculty(user, building.facultyId)) {
    return NextResponse.json({ error: "Forbidden: Faculty officer within own faculty required" }, { status: 403 });
  }

  const unitId = parsed.data.responsibleUnitId || null;
  if (unitId) {
    const unit = await prisma.organizationalUnit.findUnique({ where: { id: unitId } });
    if (!unit) return NextResponse.json({ error: "Department not found" }, { status: 404 });
    const allocPerm = canAllocateRoom(user, { facultyId: building.facultyId }, unit);
    if (!allocPerm.allowed) {
      return NextResponse.json({ error: "Cross-faculty or non-department allocation rejected", messageKey: allocPerm.reasonKey }, { status: 403 });
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const room = await tx.room.create({
      data: {
        ...parsed.data,
        facultyId: building.facultyId,
        responsibleUnitId: unitId,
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
        details: { code: room.code, facultyId: building.facultyId, responsibleUnitId: unitId },
      },
    });
    return room;
  });

  return NextResponse.json({ room: created }, { status: 201 });
}
