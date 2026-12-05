import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { UsageType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  canActAsResolvedRoomManager,
  canArbitrateReservation,
} from "@/lib/permissions";
import { resolveEffectiveRoomManager } from "@/lib/services/allocations";
import { createReservation } from "@/lib/services/reservations";
import { isMaintenanceRole, isUnresolvedLegacyAts } from "@/lib/permissions";
import {
  logSecurityAudit,
  PRIVATE_NO_STORE_HEADERS,
  resolveUserScope,
  scopedReservationWhere,
} from "@/lib/policy";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (user.role === "STUDENT" || isMaintenanceRole(user.role) || isUnresolvedLegacyAts(user.role) || user.role === "DEVELOPER") {
    await logSecurityAudit({
      actorId: user.id,
      action: "ACCESS_DENIED",
      entityType: "ReservationsList",
      scopeSummary: user.role,
    });
    return NextResponse.json({ error: "Forbidden", reservations: [] }, { status: 403, headers: PRIVATE_NO_STORE_HEADERS });
  }

  const policyScope = await resolveUserScope(user);
  const scope = req.nextUrl.searchParams.get("scope") || "mine";

  const include = {
    room: {
      include: {
        faculty: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
        building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
        responsibleUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      },
    },
    requester: { select: { id: true, fullName: true, email: true, role: true, unitId: true } },
    decidedBy: { select: { id: true, fullName: true, role: true } },
    affectedByMaintenance: {
      select: { id: true, ticketNumber: true, scheduledStart: true, scheduledEnd: true, status: true },
    },
  };

  if (scope === "mine") {
    const reservations = await prisma.reservation.findMany({
      where: { requesterId: user.id },
      include,
      orderBy: { startTime: "desc" },
      take: 100,
    });
    return NextResponse.json({ reservations });
  }

  // RG-03 Approvals Queue: DEPT_HEAD (assigned rooms/shared slots), FACULTY_ROOM_MANAGER (unassigned faculty rooms/slots), RECTORATE (central rooms)
  if (scope === "approvals") {
    if (
      user.role !== "DEPT_HEAD" &&
      user.role !== "FACULTY_ROOM_MANAGER" &&
      user.role !== "RECTORATE"
    ) {
      return NextResponse.json(
        { error: "Forbidden: role does not validate reservations" },
        { status: 403 }
      );
    }

    const candidates = await prisma.reservation.findMany({
      where: {
        status: "REQUESTED",
        arbitrationRequired: false,
        requesterId: { not: user.id },
        ...(user.role === "RECTORATE"
          ? { room: { ownerScope: "RECTORATE" } }
          : user.facultyId
            ? { room: { facultyId: user.facultyId, ownerScope: "FACULTY" } }
            : {}),
      },
      include,
      orderBy: { startTime: "asc" },
      take: 120,
    });

    const filtered = [];
    for (const r of candidates) {
      const mgr = await resolveEffectiveRoomManager({
        roomId: r.roomId,
        facultyId: r.room.facultyId,
        ownerScope: r.room.ownerScope,
        responsibleUnitId: r.room.responsibleUnitId,
        start: r.startTime,
        end: r.endTime,
      });
      const check = canActAsResolvedRoomManager(user, mgr, r.requesterId);
      if (check.allowed) filtered.push(r);
    }

    return NextResponse.json({ reservations: filtered });
  }

  // RG-08 Arbitration Queue: FACULTY (N2 cross-dept disputes) + DEPT_HEAD / FACULTY_ROOM_MANAGER / RECTORATE
  if (scope === "arbitration") {
    if (
      user.role !== "DEPT_HEAD" &&
      user.role !== "FACULTY_ROOM_MANAGER" &&
      user.role !== "FACULTY" &&
      user.role !== "RECTORATE"
    ) {
      return NextResponse.json(
        { error: "Forbidden: role cannot arbitrate conflicts" },
        { status: 403 }
      );
    }

    const pendingArb = await prisma.reservation.findMany({
      where: {
        arbitrationRequired: true,
        arbitrationStatus: "PENDING",
        ...(user.role === "RECTORATE"
          ? { room: { ownerScope: "RECTORATE" } }
          : user.facultyId
            ? { room: { facultyId: user.facultyId, ownerScope: "FACULTY" } }
            : {}),
      },
      include,
      orderBy: { createdAt: "desc" },
    });

    const scoped = pendingArb.filter((r) =>
      canArbitrateReservation(user, r.arbitrationScope, r.room, r.requesterId)
    );
    const targetIds = scoped
      .map((r) => r.arbitrationTargetId)
      .filter((id): id is string => Boolean(id));
    const targets = targetIds.length
      ? await prisma.reservation.findMany({
          where: { id: { in: targetIds } },
          include: {
            requester: { select: { id: true, fullName: true, email: true, role: true, unit: true } },
          },
        })
      : [];
    const targetMap = new Map(targets.map((t) => [t.id, t]));

    return NextResponse.json({
      reservations: scoped.map((r) => ({
        ...r,
        targetReservation: r.arbitrationTargetId ? targetMap.get(r.arbitrationTargetId) ?? null : null,
      })),
    });
  }

  if (user.role === "RECTORATE") {
    const reservations = await prisma.reservation.findMany({
      where: {
        OR: [{ room: { ownerScope: "RECTORATE" } }, { requesterId: user.id }],
      },
      include,
      orderBy: { startTime: "desc" },
      take: 150,
    });
    return NextResponse.json({ reservations }, { headers: PRIVATE_NO_STORE_HEADERS });
  }

  const reservations = await prisma.reservation.findMany({
    where: scopedReservationWhere(policyScope),
    include,
    orderBy: { startTime: "desc" },
    take: 150,
  });

  return NextResponse.json({ reservations }, { headers: PRIVATE_NO_STORE_HEADERS });
}

const createSchema = z.object({
  roomId: z.string().min(1),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  purpose: z.string().min(2).max(300),
  usageType: z.nativeEnum(UsageType),
  isEmd: z.boolean().optional(),
  headcount: z.number().int().min(1),
  requiredEquipment: z.array(z.string()).default([]),
  wheelchairAccessRequired: z.boolean().optional(),
  idempotencyKey: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid reservation request", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const result = await createReservation(user, {
    roomId: parsed.data.roomId,
    startTime: new Date(parsed.data.startTime),
    endTime: new Date(parsed.data.endTime),
    purpose: parsed.data.purpose,
    usageType: parsed.data.usageType,
    isEmd: parsed.data.isEmd,
    headcount: parsed.data.headcount,
    requiredEquipment: parsed.data.requiredEquipment,
    wheelchairAccessRequired: parsed.data.wheelchairAccessRequired,
    sourceSystem: "WEB",
    idempotencyKey: parsed.data.idempotencyKey,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message || result.code,
        ruleId: result.ruleId ?? null,
        code: result.code,
        messageKey: result.messageKey,
        alternatives: result.alternatives || [],
        conflictingReservation: result.conflictingReservation,
      },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data, { status: result.status });
}
