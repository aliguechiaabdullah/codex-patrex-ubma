import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RoomCondition } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { createInventoryItem } from "@/lib/services/inventory";
import { prisma } from "@/lib/prisma";
import { canManageInventory } from "@/lib/permissions";
import {
  logSecurityAudit,
  minimizeInventoryItemForScope,
  PRIVATE_NO_STORE_HEADERS,
  resolveUserScope,
  scopedInventoryWhere,
  scopedRoomWhere,
} from "@/lib/policy";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (
    user.role === "STUDENT" ||
    user.role === "TEACHER" ||
    user.role === "MAINTENANCE_AGENT" ||
    user.role === "ATS_STAFF" ||
    user.role === "DEVELOPER"
  ) {
    await logSecurityAudit({
      actorId: user.id,
      action: "ACCESS_DENIED",
      entityType: "Inventory",
      scopeSummary: user.role,
    });
    return NextResponse.json({ error: "Forbidden", items: [], rooms: [] }, { status: 403, headers: PRIVATE_NO_STORE_HEADERS });
  }

  const scope = await resolveUserScope(user);
  const sp = req.nextUrl.searchParams;
  const roomId = sp.get("roomId") || undefined;
  const category = sp.get("category") || undefined;
  const condRaw = sp.get("condition") as RoomCondition | null;
  const query = sp.get("q") || undefined;

  const [rawItems, rooms] = await Promise.all([
    prisma.inventoryItem.findMany({
      where: {
        AND: [
          scopedInventoryWhere(scope),
          {
            ...(roomId ? { currentRoomId: roomId } : {}),
            ...(category ? { category } : {}),
            ...(condRaw ? { condition: condRaw } : {}),
            ...(query
              ? {
                  OR: [
                    { inventoryCode: { contains: query, mode: "insensitive" } },
                    { description: { contains: query, mode: "insensitive" } },
                  ],
                }
              : {}),
          },
        ],
      },
      include: {
        currentRoom: {
          select: {
            id: true,
            code: true,
            name: true,
            ownerScope: true,
            facultyId: true,
            responsibleUnitId: true,
            faculty: { select: { code: true } },
          },
        },
        movements: {
          orderBy: { movedAt: "desc" },
          take: 3,
          include: {
            fromRoom: { select: { code: true } },
            toRoom: { select: { code: true } },
            actor: { select: { fullName: true } },
          },
        },
      },
      orderBy: [{ inventoryCode: "asc" }],
      take: 350,
    }),
    prisma.room.findMany({
      where: {
        AND: [scopedRoomWhere(scope), { status: { not: "INACTIVE" } }],
      },
      select: {
        id: true,
        code: true,
        name: true,
        ownerScope: true,
        facultyId: true,
        responsibleUnitId: true,
      },
      orderBy: { code: "asc" },
    }),
  ]);

  const items = rawItems.map((it) => minimizeInventoryItemForScope(it as unknown as Record<string, unknown>, scope));
  const canManage = rooms.some((r) => canManageInventory(user, r));

  return NextResponse.json({ items, rooms, canManage }, { headers: PRIVATE_NO_STORE_HEADERS });
}

const createSchema = z.object({
  inventoryCode: z.string().min(3).max(40),
  description: z.string().min(2).max(200),
  category: z.string().min(2).max(40).optional(),
  condition: z.nativeEnum(RoomCondition).optional(),
  entryDate: z.string().min(4),
  roomId: z.string().min(1),
  notes: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid inventory item payload" }, { status: 400 });
  }

  const res = await createInventoryItem(user, {
    ...parsed.data,
    entryDate: new Date(parsed.data.entryDate),
  });
  if (!res.ok) {
    return NextResponse.json({ error: res.message }, { status: res.status });
  }
  return NextResponse.json({ item: res.item }, { status: 201 });
}
