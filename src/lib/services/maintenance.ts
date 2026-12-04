import crypto from "node:crypto";
import {
  MaintenanceInterventionType,
  MaintenanceStatus,
  ProviderType,
  R7Decision,
  TicketCategory,
  UrgencyLevel,
} from "@prisma/client";
import { prisma } from "../prisma";
import { canApproveR7Quote, canManageMaintenance, canReportFault, type SessionUser } from "../permissions";
import { createNotification } from "../notifications";
import { emitPatrexEvent } from "../events";
import { findCompatibleAlternatives, type AlternativeSlot } from "./reservations";

export function generateTicketNumber(): string {
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  const year = new Date().getFullYear();
  return `TCK-${year}-${rand}`;
}

export async function createMaintenanceTicket(
  reporter: SessionUser,
  input: {
    roomId: string;
    description: string;
    urgency: UrgencyLevel;
    interventionType?: MaintenanceInterventionType;
    category?: TicketCategory;
    photoPath?: string | null;
  }
) {
  if (!canReportFault(reporter)) {
    return { ok: false, status: 403, messageKey: "errors.forbidden" };
  }

  const room = await prisma.room.findUnique({ where: { id: input.roomId } });
  if (!room) {
    return { ok: false, status: 404, messageKey: "errors.roomNotFound" };
  }

  const interventionType: MaintenanceInterventionType = input.interventionType ?? "CORRECTIVE";
  const category: TicketCategory = input.category ?? "OTHER";

  const ticket = await prisma.$transaction(async (tx) => {
    const created = await tx.maintenanceTicket.create({
      data: {
        ticketNumber: generateTicketNumber(),
        roomId: room.id,
        reporterId: reporter.id,
        description: input.description,
        urgency: input.urgency,
        interventionType,
        category,
        photoPath: input.photoPath ?? null,
        status: "REPORTED",
        progressPercent: 0,
      },
      include: {
        room: { select: { id: true, code: true, name: true, facultyId: true, responsibleUnitId: true } },
        reporter: { select: { id: true, fullName: true, email: true } },
      },
    });

    await tx.maintenanceTimeline.create({
      data: {
        ticketId: created.id,
        actorId: reporter.id,
        status: "REPORTED",
        progressPercent: 0,
        note: `Fault reported (${input.urgency})`,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: reporter.id,
        action: "MAINTENANCE_REPORTED",
        entityType: "MaintenanceTicket",
        entityId: created.id,
        details: { ticketNumber: created.ticketNumber, roomCode: room.code, urgency: input.urgency },
      },
    });

    return created;
  });

  // Notify ATS staff within the room's faculty
  const atsStaff = await prisma.user.findMany({
    where: {
      role: "ATS_STAFF",
      unit: { facultyId: room.facultyId },
      isActive: true,
    },
    select: { id: true },
  });

  await Promise.all(
    atsStaff.map((staff) =>
      createNotification({
        userId: staff.id,
        type: "MAINTENANCE_REPORTED",
        titleFr: `Nouveau signalement ${ticket.ticketNumber} — ${room.code}`,
        titleEn: `New fault report ${ticket.ticketNumber} — ${room.code}`,
        titleAr: `بلاغ عطل جديد ${ticket.ticketNumber} — ${room.code}`,
        bodyFr: `${reporter.fullName} a signalé une anomalie (${input.urgency}) : ${input.description}`,
        bodyEn: `${reporter.fullName} reported an issue (${input.urgency}): ${input.description}`,
        bodyAr: `أبلغ ${reporter.fullName} عن عطل (${input.urgency}): ${input.description}`,
        linkUrl: `/maintenance/${ticket.id}`,
      })
    )
  );

  emitPatrexEvent({ type: "maintenance.updated", roomId: room.id, ticketId: ticket.id });

  return { ok: true, status: 201, data: ticket };
}

export async function scheduleMaintenanceTicket(
  actor: SessionUser,
  ticketId: string,
  input: {
    scheduledStart: Date;
    scheduledEnd: Date;
    providerType: ProviderType;
    providerName: string;
    quoteAmount?: number | null;
    progressPercent?: number;
    note?: string;
  }
) {
  if (
    Number.isNaN(input.scheduledStart.getTime()) ||
    Number.isNaN(input.scheduledEnd.getTime()) ||
    input.scheduledEnd <= input.scheduledStart
  ) {
    return { ok: false, status: 400, messageKey: "errors.invalidTimeRange" };
  }

  const txResult = await prisma.$transaction(async (tx) => {
    const ticket = await tx.maintenanceTicket.findUnique({
      where: { id: ticketId },
      include: { room: true },
    });
    if (!ticket) {
      return { ok: false, status: 404, message: "Ticket not found" };
    }

    if (!canManageMaintenance(actor, ticket.room)) {
      return { ok: false, status: 403, messageKey: "errors.forbidden" };
    }

    // Serialize against concurrent bookings & maintenance for the same room
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ticket.roomId}))`;

    const nextProgress = input.progressPercent ?? Math.max(ticket.progressPercent, 25);
    const updated = await tx.maintenanceTicket.update({
      where: { id: ticket.id },
      data: {
        status: ticket.status === "IN_PROGRESS" ? "IN_PROGRESS" : "SCHEDULED",
        scheduledStart: input.scheduledStart,
        scheduledEnd: input.scheduledEnd,
        providerType: input.providerType,
        providerName: input.providerName,
        quoteAmount: input.quoteAmount ?? ticket.quoteAmount,
        progressPercent: nextProgress,
      },
      include: {
        room: true,
        reporter: { select: { id: true, fullName: true, email: true } },
      },
    });

    await tx.maintenanceTimeline.create({
      data: {
        ticketId: ticket.id,
        actorId: actor.id,
        status: updated.status,
        progressPercent: nextProgress,
        note:
          input.note ||
          `Scheduled ${input.providerType} (${input.providerName}) from ${input.scheduledStart.toISOString()} to ${input.scheduledEnd.toISOString()}`,
      },
    });

    // Flag existing reservations affected by this maintenance window WITHOUT erasing them
    const overlappingReservations = await tx.reservation.findMany({
      where: {
        roomId: ticket.roomId,
        status: { in: ["CONFIRMED", "REQUESTED"] },
        startTime: { lt: input.scheduledEnd },
        endTime: { gt: input.scheduledStart },
      },
      include: {
        requester: { select: { id: true, fullName: true, email: true, role: true } },
      },
    });

    const affectedWithAlternatives: Array<{
      reservationId: string;
      referenceCode: string;
      requesterId: string;
      alternatives: AlternativeSlot[];
    }> = [];

    for (const res of overlappingReservations) {
      await tx.reservation.update({
        where: { id: res.id },
        data: { affectedByMaintenanceId: ticket.id },
      });
      await tx.reservationHistory.create({
        data: {
          reservationId: res.id,
          actorId: actor.id,
          action: "FLAGGED_BY_MAINTENANCE",
          note: `Flagged due to scheduled maintenance ${ticket.ticketNumber}`,
          metadata: { ticketId: ticket.id, ticketNumber: ticket.ticketNumber },
        },
      });
      const alternatives = await findCompatibleAlternatives({
        tx,
        excludedRoomId: ticket.roomId,
        startTime: res.startTime,
        endTime: res.endTime,
        headcount: res.headcount,
        requiredEquipment: res.requiredEquipment,
        requesterRole: res.requester.role,
        limit: 3,
      });
      affectedWithAlternatives.push({
        reservationId: res.id,
        referenceCode: res.referenceCode,
        requesterId: res.requesterId,
        alternatives,
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "MAINTENANCE_SCHEDULED",
        entityType: "MaintenanceTicket",
        entityId: ticket.id,
        details: {
          ticketNumber: ticket.ticketNumber,
          roomCode: ticket.room.code,
          affectedCount: affectedWithAlternatives.length,
        },
      },
    });

    return {
      ok: true,
      status: 200,
      data: {
        ticket: updated,
        affectedReservations: affectedWithAlternatives,
      },
    };
  });

  if (!txResult.ok) return txResult;

  const { ticket, affectedReservations } = txResult.data as {
    ticket: { id: string; ticketNumber: string; roomId: string; room: { code: string } };
    affectedReservations: Array<{
      reservationId: string;
      referenceCode: string;
      requesterId: string;
      alternatives: AlternativeSlot[];
    }>;
  };

  for (const aff of affectedReservations) {
    const altSummary = aff.alternatives
      .slice(0, 3)
      .map((a) => `${a.roomCode} (${a.startTime.slice(0, 16)})`)
      .join(", ");

    await createNotification({
      userId: aff.requesterId,
      type: "RESERVATION_AFFECTED_BY_MAINTENANCE",
      titleFr: `Maintenance planifiée — Réservation ${aff.referenceCode} impactée`,
      titleEn: `Scheduled maintenance — Reservation ${aff.referenceCode} affected`,
      titleAr: `صيانة مجدولة — الحجز ${aff.referenceCode} متأثر`,
      bodyFr: `Une intervention (${ticket.ticketNumber}) est planifiée en salle ${ticket.room.code}. Alternatives suggérées : ${altSummary || "consultez le calendrier"}`,
      bodyEn: `Maintenance (${ticket.ticketNumber}) is scheduled in room ${ticket.room.code}. Suggested alternatives: ${altSummary || "check the calendar"}`,
      bodyAr: `تمت جدولة أشغال صيانة (${ticket.ticketNumber}) في القاعة ${ticket.room.code}. البدائل المقترحة: ${altSummary || "راجع التقويم"}`,
      linkUrl: `/reservations/${aff.reservationId}`,
    });
  }

  emitPatrexEvent({
    type: "maintenance.updated",
    roomId: ticket.roomId,
    ticketId: ticket.id,
  });

  return { ok: true, status: 200, data: txResult.data };
}

export async function transitionMaintenanceTicket(
  actor: SessionUser,
  ticketId: string,
  input: {
    status: MaintenanceStatus;
    progressPercent?: number;
    actualCost?: number;
    note?: string;
  }
) {
  const txResult = await prisma.$transaction(async (tx) => {
    const ticket = await tx.maintenanceTicket.findUnique({
      where: { id: ticketId },
      include: { room: true },
    });
    if (!ticket) {
      return { ok: false, status: 404, message: "Ticket not found" };
    }
    if (!canManageMaintenance(actor, ticket.room)) {
      return { ok: false, status: 403, messageKey: "errors.forbidden" };
    }

    // Acceptance required before closure
    if (input.status === "CLOSED" && ticket.status !== "ACCEPTED") {
      return {
        ok: false,
        status: 400,
        code: "ACCEPT_BEFORE_CLOSE",
        messageKey: "errors.acceptBeforeClose",
      };
    }

    const now = new Date();
    const progress =
      input.progressPercent ??
      (input.status === "ACCEPTED" || input.status === "CLOSED"
        ? 100
        : input.status === "IN_PROGRESS"
          ? Math.max(ticket.progressPercent, 50)
          : ticket.progressPercent);

    const updated = await tx.maintenanceTicket.update({
      where: { id: ticket.id },
      data: {
        status: input.status,
        progressPercent: progress,
        actualCost: input.actualCost ?? ticket.actualCost,
        ...(input.status === "ACCEPTED" ? { acceptedById: actor.id, acceptedAt: now } : {}),
        ...(input.status === "CLOSED" ? { closedById: actor.id, closedAt: now } : {}),
      },
      include: { room: true },
    });

    await tx.maintenanceTimeline.create({
      data: {
        ticketId: ticket.id,
        actorId: actor.id,
        status: input.status,
        progressPercent: progress,
        note: input.note || `Transitioned to ${input.status} (${progress}%)`,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: `MAINTENANCE_${input.status}`,
        entityType: "MaintenanceTicket",
        entityId: ticket.id,
        details: { ticketNumber: ticket.ticketNumber, progress, actualCost: input.actualCost },
      },
    });

    // If closed, check if room was marked MAINTENANCE only because of this ticket (never touch unrelated maintenance)
    if (input.status === "CLOSED" && ticket.room.status === "MAINTENANCE") {
      const otherActive = await tx.maintenanceTicket.findFirst({
        where: {
          roomId: ticket.roomId,
          id: { not: ticket.id },
          status: { in: ["IN_PROGRESS", "SCHEDULED"] },
        },
      });
      if (!otherActive) {
        await tx.room.update({
          where: { id: ticket.roomId },
          data: { status: "AVAILABLE" },
        });
      }
    }

    return { ok: true, status: 200, data: updated };
  });

  if (!txResult.ok) return txResult;
  const updated = txResult.data as {
    id: string;
    ticketNumber: string;
    reporterId: string;
    roomId: string;
    status: MaintenanceStatus;
    room: { code: string };
  };

  if (updated.status === "CLOSED") {
    await createNotification({
      userId: updated.reporterId,
      type: "MAINTENANCE_CLOSED",
      titleFr: `Ticket ${updated.ticketNumber} clôturé — ${updated.room.code}`,
      titleEn: `Ticket ${updated.ticketNumber} closed — ${updated.room.code}`,
      titleAr: `تم إغلاق التذكرة ${updated.ticketNumber} — ${updated.room.code}`,
      bodyFr: `L'intervention sur la salle ${updated.room.code} a été réceptionnée et clôturée.`,
      bodyEn: `The maintenance intervention for room ${updated.room.code} has been accepted and closed.`,
      bodyAr: `تم استلام وإغلاق أشغال الصيانة في القاعة ${updated.room.code}.`,
      linkUrl: `/maintenance/${updated.id}`,
    });
  }

  emitPatrexEvent({
    type: "maintenance.updated",
    roomId: updated.roomId,
    ticketId: updated.id,
  });

  return { ok: true, status: 200, data: updated };
}

export async function decideR7Quote(
  actor: SessionUser,
  ticketId: string,
  decision: Exclude<R7Decision, "PENDING">,
  note?: string
) {
  const ticket = await prisma.maintenanceTicket.findUnique({
    where: { id: ticketId },
    include: { room: true },
  });
  if (!ticket) {
    return { ok: false, status: 404, message: "Ticket not found" };
  }
  if (!canApproveR7Quote(actor, ticket.room)) {
    return { ok: false, status: 403, messageKey: "errors.forbidden" };
  }

  const updated = await prisma.$transaction(async (tx) => {
    const res = await tx.maintenanceTicket.update({
      where: { id: ticketId },
      data: {
        r7Decision: decision,
        r7DecisionNote: note || `Local R7 Budget Mock: ${decision}`,
        r7DecidedById: actor.id,
        r7DecidedAt: new Date(),
      },
    });

    await tx.maintenanceTimeline.create({
      data: {
        ticketId: ticket.id,
        actorId: actor.id,
        status: ticket.status,
        progressPercent: ticket.progressPercent,
        note: `[R7 Budget Mock] Quote ${decision}${note ? `: ${note}` : ""}`,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: `R7_QUOTE_${decision}`,
        entityType: "MaintenanceTicket",
        entityId: ticket.id,
        details: { quoteAmount: ticket.quoteAmount, decision, note },
      },
    });

    return res;
  });

  return { ok: true, status: 200, data: updated };
}
