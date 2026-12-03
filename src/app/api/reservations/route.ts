import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { UsageType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canApproveReservation, canArbitrateReservation } from "@/lib/permissions";
import { createReservation } from "@/lib/services/reservations";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const scope = req.nextUrl.searchParams.get("scope") || "mine";

  const include = {
    room: {
      include: {
        building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
        responsibleUnit: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      },
    },
    requester: { select: { id: true, fullName: true, email: true, role: true, unitId: true } },
    decidedBy: { select: { id: true, fullName: true, role: true } },
    affectedByMaintenance: { select: { id: true, ticketNumber: true, scheduledStart: true, scheduledEnd: true, status: true } },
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

  if (scope === "approvals") {
    const requested = await prisma.reservation.findMany({
      where: { status: "REQUESTED", arbitrationRequired: false },
      include,
      orderBy: { startTime: "asc" },
    });
    const scoped = requested.filter((r) => canApproveReservation(user, r.room));
    return NextResponse.json({ reservations: scoped });
  }

  if (scope === "arbitration") {
    const pendingArb = await prisma.reservation.findMany({
      where: { arbitrationRequired: true, arbitrationStatus: "PENDING" },
      include,
      orderBy: { createdAt: "desc" },
    });
    const scoped = pendingArb.filter((r) =>
      canArbitrateReservation(user, r.arbitrationScope, r.room)
    );
    const targetIds = scoped.map((r) => r.arbitrationTargetId).filter((id): id is string => Boolean(id));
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

  // Default / all (for staff)
  const reservations = await prisma.reservation.findMany({
    where:
      user.role === "STUDENT" || user.role === "TEACHER"
        ? { requesterId: user.id }
        : {},
    include,
    orderBy: { startTime: "desc" },
    take: 150,
  });

  return NextResponse.json({ reservations });
}

const createSchema = z.object({
  roomId: z.string().min(1),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  purpose: z.string().min(2).max(300),
  usageType: z.nativeEnum(UsageType),
  headcount: z.number().int().min(1),
  requiredEquipment: z.array(z.string()).default([]),
  idempotencyKey: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid reservation request", details: parsed.error.flatten() }, { status: 400 });
  }

  const result = await createReservation(user, {
    roomId: parsed.data.roomId,
    startTime: new Date(parsed.data.startTime),
    endTime: new Date(parsed.data.endTime),
    purpose: parsed.data.purpose,
    usageType: parsed.data.usageType,
    headcount: parsed.data.headcount,
    requiredEquipment: parsed.data.requiredEquipment,
    sourceSystem: "WEB",
    idempotencyKey: parsed.data.idempotencyKey,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message || result.code,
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
