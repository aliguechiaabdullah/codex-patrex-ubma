import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RoomCondition, RoomStatus, RoomType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canCreateOrEditRoom } from "@/lib/permissions";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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

  const rooms = await prisma.room.findMany({
    where: {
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
      ...(unitId ? { responsibleUnitId: unitId } : {}),
      ...(minCapacity > 0 ? { maxCapacity: { gte: minCapacity } } : {}),
      ...(wheelchairAccess ? { wheelchairAccess: true } : {}),
      ...(freeUseOnly ? { freeUseEligible: true } : {}),
      ...(requiredEquipment.length > 0 ? { facilities: { hasEvery: requiredEquipment } } : {}),
    },
    include: {
      building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      block: { select: { id: true, code: true, name: true } },
      floor: { select: { id: true, levelNumber: true, label: true } },
      responsibleUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true, type: true } },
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

  const enriched = rooms
    .map((r) => {
      const slotStatus =
        r.status === "INACTIVE"
          ? "INACTIVE"
          : r.status === "MAINTENANCE" || maintRoomIds.has(r.id)
            ? "MAINTENANCE"
            : busyRoomIds.has(r.id)
              ? "BOOKED"
              : "AVAILABLE";
      return {
        ...r,
        slotAvailable: hasRange ? slotStatus === "AVAILABLE" : r.status === "AVAILABLE",
        slotStatus,
      };
    })
    .filter((r) => (!availableOnly ? true : r.slotAvailable));

  // Also return reference lists for filters
  const [buildings, units] = await Promise.all([
    prisma.building.findMany({ orderBy: { code: "asc" } }),
    prisma.organizationalUnit.findMany({ orderBy: { code: "asc" } }),
  ]);

  return NextResponse.json({ rooms: enriched, buildings, units });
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
  responsibleUnitId: z.string(),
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

  if (!canCreateOrEditRoom(user, { responsibleUnitId: parsed.data.responsibleUnitId, responsibleStaffId: parsed.data.responsibleStaffId })) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const created = await prisma.room.create({
    data: {
      ...parsed.data,
      nameEn: parsed.data.nameEn || parsed.data.name,
      nameAr: parsed.data.nameAr || parsed.data.name,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: "ROOM_CREATED",
      entityType: "Room",
      entityId: created.id,
      details: { code: created.code },
    },
  });

  return NextResponse.json({ room: created }, { status: 201 });
}
