import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  canApproveReservation,
  canArbitrateReservation,
  canCancelReservation,
  canReadReservation,
} from "@/lib/permissions";
import { findCompatibleAlternatives } from "@/lib/services/reservations";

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

  if (!canReadReservation(user, reservation)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
        excludedRoomId: reservation.roomId,
        startTime: reservation.startTime,
        endTime: reservation.endTime,
        headcount: reservation.headcount,
        requiredEquipment: reservation.requiredEquipment,
        requesterRole: reservation.requester.role,
        limit: 4,
      })
    : [];

  return NextResponse.json({
    reservation,
    qrDataUrl,
    verifyUrl,
    alternatives,
    canApprove: canApproveReservation(user, reservation.room),
    canArbitrate:
      reservation.arbitrationRequired &&
      reservation.arbitrationStatus === "PENDING" &&
      canArbitrateReservation(user, reservation.arbitrationScope, reservation.room),
    canCancel: canCancelReservation(user, reservation),
  });
}
