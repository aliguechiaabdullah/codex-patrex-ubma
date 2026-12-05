import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  canActAsResolvedRoomManager,
  canArbitrateReservation,
  canCancelReservation,
  canReadReservation,
} from "@/lib/permissions";
import { resolveEffectiveRoomManager } from "@/lib/services/allocations";
import { findCompatibleAlternatives } from "@/lib/services/reservations";
import { logSecurityAudit, PRIVATE_NO_STORE_HEADERS, resolveUserScope } from "@/lib/policy";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const reservation = await prisma.reservation.findUnique({
    where: { id },
    include: {
      room: {
        include: {
          faculty: true,
          building: true,
          responsibleUnit: true,
          floor: true,
          block: true,
        },
      },
      requester: { select: { id: true, fullName: true, email: true, role: true, unit: true } },
      decidedBy: { select: { id: true, fullName: true, role: true } },
      affectedByMaintenance: true,
      histories: {
        include: { actor: { select: { id: true, fullName: true, role: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!reservation) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const scope = await resolveUserScope(user);

  if (!canReadReservation(user, reservation)) {
    await logSecurityAudit({
      actorId: user.id,
      action: "ACCESS_DENIED",
      entityType: "Reservation",
      entityId: reservation.id,
      scopeSummary: `${user.role}:${scope.facultyId ?? "none"}`,
    });
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let qrDataUrl: string | null = null;
  let verifyUrl: string | null = null;
  if (reservation.status === "CONFIRMED" && reservation.qrToken) {
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
    verifyUrl = `${baseUrl}/verify/${reservation.qrToken}`;
    qrDataUrl = await QRCode.toDataURL(verifyUrl, {
      width: 220,
      margin: 1,
      color: { dark: "#0F172A", light: "#FFFFFF" },
    });
  }

  const alternatives = reservation.affectedByMaintenanceId
    ? await findCompatibleAlternatives({
        user,
        excludedRoomId: reservation.roomId,
        startTime: reservation.startTime,
        endTime: reservation.endTime,
        headcount: reservation.headcount,
        requiredEquipment: reservation.requiredEquipment,
        usageType: reservation.usageType,
        isEmd: reservation.isEmd,
        requesterRole: reservation.requester.role,
        limit: 3,
      })
    : [];

  const resolvedMgr = await resolveEffectiveRoomManager({
    roomId: reservation.roomId,
    facultyId: reservation.room.facultyId,
    ownerScope: reservation.room.ownerScope,
    responsibleUnitId: reservation.room.responsibleUnitId,
    start: reservation.startTime,
    end: reservation.endTime,
  });

  const canApprove =
    reservation.status === "REQUESTED" &&
    !reservation.arbitrationRequired &&
    canActAsResolvedRoomManager(user, resolvedMgr, reservation.requesterId).allowed;

  return NextResponse.json(
    {
      reservation,
      qrDataUrl,
      verifyUrl,
      alternatives,
      resolvedManagerKind: resolvedMgr.kind,
      canApprove,
      canArbitrate:
        reservation.arbitrationRequired &&
        reservation.arbitrationStatus === "PENDING" &&
        canArbitrateReservation(user, reservation.arbitrationScope, reservation.room, reservation.requesterId),
      canCancel: canCancelReservation(user, reservation),
    },
    { headers: PRIVATE_NO_STORE_HEADERS }
  );
}
