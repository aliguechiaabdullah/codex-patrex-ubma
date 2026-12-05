import { NextRequest, NextResponse } from "next/server";
import { authenticateApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { getCampusNow } from "@/lib/clock";
import { emitPatrexEvent } from "@/lib/events";

/**
 * AP-03 External Reservation Cancellation (PROVISIONAL).
 * Accepts reservation id or referenceCode; releases slot immediately & audits cancellation.
 */
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const client = await authenticateApiRequest(req);
  if (!client) {
    return NextResponse.json({ error: "Unauthorized: invalid X-API-Key" }, { status: 401 });
  }

  const { id } = await context.params;
  const campusNow = await getCampusNow();
  const reason =
    req.nextUrl.searchParams.get("reason") || `Cancelled via ${client.systemCode} API`;

  const existing = await prisma.reservation.findFirst({
    where: {
      OR: [{ id }, { referenceCode: id }],
      sourceSystem: client.systemCode,
    },
  });
  if (!existing) {
    return NextResponse.json({ error: "Reservation not found" }, { status: 404 });
  }

  if (existing.status === "CANCELLED") {
    return NextResponse.json({
      provisional: true,
      idempotentReplay: true,
      reservation: existing,
    });
  }

  const updated = await prisma.$transaction(async (tx) => {
    const res = await tx.reservation.update({
      where: { id: existing.id },
      data: {
        status: "CANCELLED",
        decisionReason: reason,
        decidedById: client.actingUser.id,
        decidedAt: campusNow,
      },
    });
    await tx.reservationHistory.create({
      data: {
        reservationId: existing.id,
        actorId: client.actingUser.id,
        action: `${client.systemCode}_API_CANCELLED`,
        fromStatus: existing.status,
        toStatus: "CANCELLED",
        note: reason,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: client.actingUser.id,
        action: "RESERVATION_CANCELLED",
        entityType: "Reservation",
        entityId: existing.id,
        details: { sourceSystem: client.systemCode, reason },
      },
    });
    return res;
  });

  emitPatrexEvent({
    type: "reservation.updated",
    roomId: updated.roomId,
    reservationId: updated.id,
  });

  return NextResponse.json({
    provisional: true,
    client: client.systemCode,
    reservation: updated,
  });
}
