import { Prisma, RoomCondition } from "@prisma/client";
import { prisma } from "../prisma";
import { canManageInventory, type SessionUser } from "../permissions";
import { emitPatrexEvent } from "../events";
import { logSecurityAudit, resolveUserScope } from "../policy";

export async function listInventoryItems(params: {
  roomId?: string;
  facultyId?: string;
  ownerScope?: "FACULTY" | "RECTORATE";
  category?: string;
  condition?: RoomCondition;
  query?: string;
  take?: number;
}) {
  const q = params.query?.trim();
  const where: Prisma.InventoryItemWhereInput = {
    ...(params.roomId ? { currentRoomId: params.roomId } : {}),
    ...(params.category ? { category: params.category } : {}),
    ...(params.condition ? { condition: params.condition } : {}),
    ...(params.facultyId || params.ownerScope
      ? {
          currentRoom: {
            ...(params.facultyId ? { facultyId: params.facultyId } : {}),
            ...(params.ownerScope ? { ownerScope: params.ownerScope } : {}),
          },
        }
      : {}),
    ...(q
      ? {
          OR: [
            { inventoryCode: { contains: q, mode: "insensitive" } },
            { description: { contains: q, mode: "insensitive" } },
            { category: { contains: q, mode: "insensitive" } },
            { currentRoom: { code: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  return prisma.inventoryItem.findMany({
    where,
    include: {
      currentRoom: {
        select: {
          id: true,
          code: true,
          name: true,
          nameEn: true,
          nameAr: true,
          ownerScope: true,
          facultyId: true,
          faculty: { select: { id: true, code: true, name: true } },
          building: { select: { id: true, code: true, name: true } },
        },
      },
      movements: {
        take: 3,
        orderBy: { movedAt: "desc" },
        include: {
          fromRoom: { select: { code: true, name: true } },
          toRoom: { select: { code: true, name: true } },
          actor: { select: { fullName: true } },
        },
      },
    },
    orderBy: [{ inventoryCode: "asc" }],
    take: params.take ?? 300,
  });
}

export async function createInventoryItem(
  actor: SessionUser,
  input: {
    inventoryCode: string;
    description: string;
    category?: string;
    condition?: RoomCondition;
    entryDate: Date;
    roomId: string;
    notes?: string;
  }
) {
  const room = await prisma.room.findUnique({ where: { id: input.roomId } });
  if (!room) return { ok: false as const, status: 404, message: "Target room not found." };

  const scope = await resolveUserScope(actor);
  const inRoomScope =
    room.ownerScope === "RECTORATE"
      ? scope.hasCentralAccess
      : Boolean(scope.facultyId && room.facultyId === scope.facultyId);
  if (!inRoomScope) {
    await logSecurityAudit({
      actorId: actor.id,
      action: "ACCESS_DENIED",
      entityType: "InventoryCreate",
      entityId: room.id,
      scopeSummary: `${actor.role}:${scope.facultyId ?? "none"}`,
      reason: "Out-of-scope room for inventory creation",
    });
    return { ok: false as const, status: 404, message: "Target room not found." };
  }

  if (!canManageInventory(actor, room)) {
    return { ok: false as const, status: 403, message: "Forbidden: cannot manage inventory in this room scope." };
  }

  const code = input.inventoryCode.trim();
  const existing = await prisma.inventoryItem.findUnique({ where: { inventoryCode: code } });
  if (existing) {
    return {
      ok: false as const,
      status: 409,
      message: `R7 inventory code ${code} already exists.`,
    };
  }

  const item = await prisma.$transaction(async (tx) => {
    const created = await tx.inventoryItem.create({
      data: {
        inventoryCode: code,
        description: input.description.trim(),
        category: input.category?.trim() || "FURNITURE",
        condition: input.condition ?? "GOOD",
        entryDate: input.entryDate,
        currentRoomId: room.id,
        notes: input.notes?.trim() || null,
      },
      include: {
        currentRoom: { select: { id: true, code: true, name: true } },
      },
    });

    await tx.inventoryMovement.create({
      data: {
        itemId: created.id,
        fromRoomId: null,
        toRoomId: room.id,
        actorId: actor.id,
        reason: "Initial R7 inventory registration",
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "INVENTORY_ITEM_CREATED",
        entityType: "InventoryItem",
        entityId: created.id,
        details: {
          inventoryCode: code,
          roomId: room.id,
          roomCode: room.code,
          condition: created.condition,
        },
      },
    });

    return created;
  });

  emitPatrexEvent({ type: "inventory.moved", roomId: room.id });
  return { ok: true as const, status: 201, item };
}

/**
 * RG-15 + RG-16 Atomic furniture move between two rooms in the actor's institutional scope.
 */
export async function moveInventoryItem(
  actor: SessionUser,
  input: {
    itemId: string;
    toRoomId: string;
    reason: string;
  }
) {
  const reason = input.reason.trim();
  if (!reason) {
    return { ok: false as const, status: 400, message: "Move reason is required." };
  }

  const [item, toRoom] = await Promise.all([
    prisma.inventoryItem.findUnique({
      where: { id: input.itemId },
      include: { currentRoom: true },
    }),
    prisma.room.findUnique({ where: { id: input.toRoomId } }),
  ]);

  if (!item) return { ok: false as const, status: 404, message: "Inventory item not found." };
  if (!toRoom) return { ok: false as const, status: 404, message: "Destination room not found." };

  const scope = await resolveUserScope(actor);
  const srcInScope =
    item.currentRoom.ownerScope === "RECTORATE"
      ? scope.hasCentralAccess
      : Boolean(scope.facultyId && item.currentRoom.facultyId === scope.facultyId);
  if (!srcInScope) {
    await logSecurityAudit({
      actorId: actor.id,
      action: "ACCESS_DENIED",
      entityType: "InventoryMove",
      entityId: item.id,
      scopeSummary: `${actor.role}:${scope.facultyId ?? "none"}`,
      reason: "Out-of-scope inventory item",
    });
    return { ok: false as const, status: 404, message: "Inventory item not found." };
  }
  const dstInScope =
    toRoom.ownerScope === "RECTORATE"
      ? scope.hasCentralAccess
      : Boolean(scope.facultyId && toRoom.facultyId === scope.facultyId);
  if (!dstInScope) {
    await logSecurityAudit({
      actorId: actor.id,
      action: "ACCESS_DENIED",
      entityType: "InventoryMoveDestination",
      entityId: toRoom.id,
      scopeSummary: `${actor.role}:${scope.facultyId ?? "none"}`,
      reason: "Out-of-scope inventory destination room",
    });
    return { ok: false as const, status: 404, message: "Destination room not found." };
  }

  if (!canManageInventory(actor, item.currentRoom) || !canManageInventory(actor, toRoom)) {
    return {
      ok: false as const,
      status: 403,
      message: "Forbidden: inventory moves are restricted to your own faculty or central scope.",
    };
  }

  if (item.currentRoomId === toRoom.id) {
    return {
      ok: false as const,
      status: 400,
      message: "Destination room must differ from the current room.",
    };
  }

  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.inventoryItem.update({
      where: { id: item.id },
      data: { currentRoomId: toRoom.id },
      include: {
        currentRoom: { select: { id: true, code: true, name: true } },
      },
    });

    const movement = await tx.inventoryMovement.create({
      data: {
        itemId: item.id,
        fromRoomId: item.currentRoomId,
        toRoomId: toRoom.id,
        actorId: actor.id,
        reason,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "INVENTORY_ITEM_MOVED",
        entityType: "InventoryItem",
        entityId: item.id,
        details: {
          inventoryCode: item.inventoryCode,
          fromRoomId: item.currentRoomId,
          fromRoomCode: item.currentRoom.code,
          toRoomId: toRoom.id,
          toRoomCode: toRoom.code,
          reason,
        },
      },
    });

    return { item: updated, movement };
  });

  emitPatrexEvent({ type: "inventory.moved", roomId: toRoom.id });
  return { ok: true as const, status: 200, ...result };
}
