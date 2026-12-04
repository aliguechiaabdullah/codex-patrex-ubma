import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RoomCondition } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { createInventoryItem, listInventoryItems } from "@/lib/services/inventory";
import { prisma } from "@/lib/prisma";
import { canManageInventory } from "@/lib/permissions";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const roomId = sp.get("roomId") || undefined;
  const category = sp.get("category") || undefined;
  const condRaw = sp.get("condition") as RoomCondition | null;
  const query = sp.get("q") || undefined;

  const facultyId =
    user.role === "RECTORATE"
      ? sp.get("facultyId") || undefined
      : user.facultyId || undefined;
  const ownerScope =
    user.role === "RECTORATE" && !sp.get("facultyId")
      ? (sp.get("ownerScope") as "FACULTY" | "RECTORATE" | null) ?? undefined
      : undefined;

  const [items, rooms] = await Promise.all([
    listInventoryItems({
      roomId,
      facultyId,
      ownerScope,
      category,
      condition: condRaw ?? undefined,
      query,
      take: 350,
    }),
    prisma.room.findMany({
      where: {
        status: { not: "INACTIVE" },
        ...(user.role === "RECTORATE"
          ? {}
          : user.facultyId
            ? { facultyId: user.facultyId }
            : {}),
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

  const canManage = rooms.some((r) => canManageInventory(user, r));

  return NextResponse.json({ items, rooms, canManage });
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
