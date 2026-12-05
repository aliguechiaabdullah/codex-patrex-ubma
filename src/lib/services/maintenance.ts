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
import {
  canApproveR7Quote,
  canExecuteMaintenance,
  canManageMaintenance,
  canReportFault,
  canScheduleMaintenance,
  type SessionUser,
} from "../permissions";
import { getCampusNow } from "../clock";
import { createNotification } from "../notifications";
import { emitPatrexEvent } from "../events";
import {
  findCompatibleAlternatives,
  getSystemSettings,
  type AlternativeSlot,
} from "./reservations";
import { dispatchUnavailabilityWebhook } from "./jobs";
import { logSecurityAudit, resolveUserScope } from "../policy";

export function generateTicketNumber(): string {
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  const year = new Date().getFullYear();
  return `TCK-${year}-${rand}`;
}

/**
 * RG-12: SLA mapping:
 * - CRITICAL (Urgent): 24h (slaUrgentHours)
 * - HIGH (Important): 72h (slaImportantHours)
 * - MEDIUM / LOW (Normal): 168h / 7 days (slaNormalHours)
 */
export function resolveSlaHours(
  urgency: UrgencyLevel,
  settings: { slaUrgentHours: number; slaImportantHours: number; slaNormalHours: number }
): number {
  if (urgency === "CRITICAL") return settings.slaUrgentHours ?? 24;
  if (urgency === "HIGH") return settings.slaImportantHours ?? 72;
  return settings.slaNormalHours ?? 168;
}

export async function createMaintenanceTicket(
  reporter: SessionUser,
  input: {
    roomId: string;
    inventoryItemId?: string | null;
    description: string;
    urgency: UrgencyLevel;
    interventionType?: MaintenanceInterventionType;
    category?: TicketCategory;
    isBlocking?: boolean;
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

  const [settings, now] = await Promise.all([getSystemSettings(), getCampusNow()]);
  const slaHours = resolveSlaHours(input.urgency, settings);
  const dueAt = new Date(now.getTime() + slaHours * 3600 * 1000);
  const window30d = new Date(now.getTime() - 30 * 86400 * 1000);

  const priorCount30d = await prisma.maintenanceTicket.count({
    where: {
      roomId: room.id,
      createdAt: { gte: window30d, lte: now },
    },
  });
  const isRecurrentAlert = priorCount30d + 1 >= 3;

  const interventionType: MaintenanceInterventionType = input.interventionType ?? "CORRECTIVE";
  const category: TicketCategory = input.category ?? "OTHER";
  const isBlocking = input.isBlocking ?? (input.urgency === "CRITICAL" || input.urgency === "HIGH");

  const ticket = await prisma.$transaction(async (tx) => {
    const created = await tx.maintenanceTicket.create({
      data: {
        ticketNumber: generateTicketNumber(),
        roomId: room.id,
        inventoryItemId: input.inventoryItemId ?? null,
        reporterId: reporter.id,
        description: input.description,
        urgency: input.urgency,
        interventionType,
        category,
        isBlocking,
        slaHours,
        dueAt,
        isRecurrentAlert,
        photoPath: input.photoPath ?? null,
        status: "REPORTED",
        progressPercent: 0,
        createdAt: now,
      },
      include: {
        room: {
          select: {
            id: true,
            code: true,
            name: true,
            ownerScope: true,
            facultyId: true,
            responsibleUnitId: true,
          },
        },
        inventoryItem: { select: { id: true, inventoryCode: true, description: true } },
        reporter: { select: { id: true, fullName: true, email: true } },
      },
    });

    await tx.maintenanceTimeline.create({
      data: {
        ticketId: created.id,
        actorId: reporter.id,
        status: "REPORTED",
        progressPercent: 0,
        note: `Signalement (${input.urgency}, SLA ${slaHours}h, bloquant=${isBlocking ? "oui" : "non"})${isRecurrentAlert ? " — ALERTE PANNE RÉCURRENTE (3e+ en 30j)" : ""}`,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: reporter.id,
        action: isRecurrentAlert ? "MAINTENANCE_RECURRENCE_ALERT" : "MAINTENANCE_REPORTED",
        entityType: "MaintenanceTicket",
        entityId: created.id,
        details: {
          ticketNumber: created.ticketNumber,
          roomCode: room.code,
          urgency: input.urgency,
          slaHours,
          dueAt: dueAt.toISOString(),
          isBlocking,
          priorCount30d,
          isRecurrentAlert,
        },
      },
    });

    return created;
  });

  // Notify MAINTENANCE_MANAGER (and N2 SG / Rectorate if 3rd-fault 30-day recurrence alert)
  const maintManagers = await prisma.user.findMany({
    where: {
      role: "MAINTENANCE_MANAGER",
      isActive: true,
      ...(room.ownerScope === "RECTORATE"
        ? { unit: { type: "RECTORATE" } }
        : room.facultyId
          ? { unit: { facultyId: room.facultyId, type: { not: "RECTORATE" } } }
          : {}),
    },
    select: { id: true },
  });

  await Promise.all(
    maintManagers.map((staff) =>
      createNotification({
        userId: staff.id,
        type: "MAINTENANCE_REPORTED",
        titleFr: `Nouveau signalement ${ticket.ticketNumber} — ${room.code}`,
        titleEn: `New fault report ${ticket.ticketNumber} — ${room.code}`,
        titleAr: `بلاغ عطل جديد ${ticket.ticketNumber} — ${room.code}`,
        bodyFr: `Anomalie signalée (${input.urgency}, SLA ${slaHours}h) : ${input.description}`,
        bodyEn: `Issue reported (${input.urgency}, SLA ${slaHours}h): ${input.description}`,
        bodyAr: `تم الإبلاغ عن عطل (${input.urgency}، المهلة ${slaHours} ساعة): ${input.description}`,
        linkUrl: `/maintenance/${ticket.id}`,
      })
    )
  );

  if (isRecurrentAlert) {
    const n2Users =
      room.ownerScope === "RECTORATE"
        ? await prisma.user.findMany({
            where: { role: "RECTORATE", isActive: true },
            select: { id: true },
          })
        : room.facultyId
          ? await prisma.user.findMany({
              where: { role: "FACULTY", unit: { facultyId: room.facultyId }, isActive: true },
              select: { id: true },
            })
          : [];

    const alertRecipientIds = Array.from(
      new Set([...maintManagers.map((u) => u.id), ...n2Users.map((u) => u.id)])
    );

    await Promise.all(
      alertRecipientIds.map((uid) =>
        createNotification({
          userId: uid,
          type: "MAINTENANCE_RECURRENT_FAULT",
          titleFr: `Panne récurrente (3e en 30j) — ${room.code}`,
          titleEn: `Recurrent fault alert (3rd in 30d) — ${room.code}`,
          titleAr: `تنبيه عطل متكرر (الثالث خلال 30 يومًا) — ${room.code}`,
          bodyFr: `La salle ${room.code} cumule ${priorCount30d + 1} pannes sur les 30 derniers jours (${ticket.ticketNumber}).`,
          bodyEn: `Room ${room.code} has ${priorCount30d + 1} fault reports in the past 30 days (${ticket.ticketNumber}).`,
          bodyAr: `سجلت القاعة ${room.code} عدد ${priorCount30d + 1} أعطال خلال آخر 30 يومًا (${ticket.ticketNumber}).`,
          linkUrl: `/maintenance/${ticket.id}`,
        })
      )
    );
  }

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
    isBlocking?: boolean;
    urgency?: UrgencyLevel;
    assignedAgentId?: string | null;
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

  const settings = await getSystemSettings();

  const txResult = await prisma.$transaction(async (tx) => {
    const ticket = await tx.maintenanceTicket.findUnique({
      where: { id: ticketId },
      include: { room: true },
    });
    if (!ticket) {
      return { ok: false, status: 404, message: "Ticket not found" };
    }

    const scope = await resolveUserScope(actor);
    const inScope =
      ticket.room.ownerScope === "RECTORATE"
        ? scope.hasCentralAccess
        : Boolean(scope.facultyId && ticket.room.facultyId === scope.facultyId);
    if (!inScope) {
      await logSecurityAudit({
        actorId: actor.id,
        action: "ACCESS_DENIED",
        entityType: "MaintenanceSchedule",
        entityId: ticket.id,
        scopeSummary: `${actor.role}:${scope.facultyId ?? "none"}`,
        reason: "Out-of-scope ticket scheduling attempt",
      });
      return { ok: false, status: 404, message: "Ticket not found" };
    }

    if (!canScheduleMaintenance(actor, ticket.room)) {
      return { ok: false, status: 403, messageKey: "errors.forbidden" };
    }

    if (input.assignedAgentId) {
      const agent = await tx.user.findUnique({
        where: { id: input.assignedAgentId },
        include: { unit: true },
      });
      if (
        !agent ||
        !agent.isActive ||
        agent.role !== "MAINTENANCE_AGENT" ||
        (ticket.room.ownerScope !== "RECTORATE" &&
          ticket.room.facultyId &&
          agent.unit?.facultyId !== ticket.room.facultyId)
      ) {
        return {
          ok: false,
          status: 400,
          message: "Assigned agent must be an active MAINTENANCE_AGENT in the same scope.",
        };
      }
    }

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ticket.roomId}))`;

    const effectiveUrgency = input.urgency ?? ticket.urgency;
    const slaHours = resolveSlaHours(effectiveUrgency, settings);
    const dueAt = new Date(ticket.createdAt.getTime() + slaHours * 3600 * 1000);
    const effectiveIsBlocking = input.isBlocking ?? ticket.isBlocking;
    const nextProgress = input.progressPercent ?? Math.max(ticket.progressPercent, 25);

    const updated = await tx.maintenanceTicket.update({
      where: { id: ticket.id },
      data: {
        status: ticket.status === "IN_PROGRESS" ? "IN_PROGRESS" : "SCHEDULED",
        scheduledStart: input.scheduledStart,
        scheduledEnd: input.scheduledEnd,
        providerType: input.providerType,
        providerName: input.providerName,
        urgency: effectiveUrgency,
        slaHours,
        dueAt,
        isBlocking: effectiveIsBlocking,
        assignedAgentId: input.assignedAgentId ?? ticket.assignedAgentId,
        quoteAmount: input.quoteAmount ?? ticket.quoteAmount,
        progressPercent: nextProgress,
      },
      include: {
        room: true,
        assignedAgent: { select: { id: true, fullName: true, email: true } },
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
          `Planifiée (${input.providerType}: ${input.providerName}, bloquant=${effectiveIsBlocking ? "oui" : "non"}) du ${input.scheduledStart.toISOString()} au ${input.scheduledEnd.toISOString()}`,
      },
    });

    const affectedWithAlternatives: Array<{
      reservationId: string;
      referenceCode: string;
      sourceSystem: string;
      requesterId: string;
      alternatives: AlternativeSlot[];
    }> = [];

    // RG-14: ONLY blocking interventions flag overlapping confirmed/pending sessions (without deleting them)
    if (effectiveIsBlocking) {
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
            note: `RG-14: Flagged due to blocking maintenance ${ticket.ticketNumber}`,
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
          usageType: res.usageType,
          isEmd: res.isEmd,
          requesterRole: res.requester.role,
          limit: 3,
        });
        affectedWithAlternatives.push({
          reservationId: res.id,
          referenceCode: res.referenceCode,
          sourceSystem: res.sourceSystem,
          requesterId: res.requesterId,
          alternatives,
        });
      }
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
          isBlocking: effectiveIsBlocking,
          assignedAgentId: updated.assignedAgentId,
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
    ticket: {
      id: string;
      ticketNumber: string;
      roomId: string;
      isBlocking: boolean;
      assignedAgentId: string | null;
      scheduledStart: Date | null;
      scheduledEnd: Date | null;
      room: { code: string };
    };
    affectedReservations: Array<{
      reservationId: string;
      referenceCode: string;
      sourceSystem: string;
      requesterId: string;
      alternatives: AlternativeSlot[];
    }>;
  };

  if (ticket.assignedAgentId) {
    await createNotification({
      userId: ticket.assignedAgentId,
      type: "MAINTENANCE_ASSIGNED",
      titleFr: `Intervention assignée ${ticket.ticketNumber} — ${ticket.room.code}`,
      titleEn: `Assigned maintenance ${ticket.ticketNumber} — ${ticket.room.code}`,
      titleAr: `تكليف صيانة ${ticket.ticketNumber} — ${ticket.room.code}`,
      bodyFr: `Une intervention sur la salle ${ticket.room.code} vous a été assignée.`,
      bodyEn: `You have been assigned a maintenance ticket for room ${ticket.room.code}.`,
      bodyAr: `تم تكليفك بتدخل صيانة في القاعة ${ticket.room.code}.`,
      linkUrl: `/maintenance/${ticket.id}`,
    });
  }

  for (const aff of affectedReservations) {
    const altSummary = aff.alternatives
      .slice(0, 3)
      .map((a) => `${a.roomCode} (${a.startTime.slice(0, 16)})`)
      .join(", ");

    await createNotification({
      userId: aff.requesterId,
      type: "RESERVATION_AFFECTED_BY_MAINTENANCE",
      titleFr: `Maintenance bloquante — Réservation ${aff.referenceCode} impactée`,
      titleEn: `Blocking maintenance — Reservation ${aff.referenceCode} affected`,
      titleAr: `صيانة مانعة — الحجز ${aff.referenceCode} متأثر`,
      bodyFr: `Une intervention bloquante (${ticket.ticketNumber}) est planifiée en salle ${ticket.room.code}. Alternatives : ${altSummary || "consultez le calendrier"}`,
      bodyEn: `Blocking maintenance (${ticket.ticketNumber}) is scheduled in room ${ticket.room.code}. Alternatives: ${altSummary || "check calendar"}`,
      bodyAr: `تمت جدولة صيانة مانعة (${ticket.ticketNumber}) في القاعة ${ticket.room.code}. البدائل: ${altSummary || "راجع التقويم"}`,
      linkUrl: `/reservations/${aff.reservationId}`,
    });
  }

  // AP-04 Webhook dispatch when blocking maintenance overlaps sessions or marks room unavailable
  if (ticket.isBlocking) {
    await dispatchUnavailabilityWebhook("room.maintenance_blocking", {
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
      roomId: ticket.roomId,
      roomCode: ticket.room.code,
      scheduledStart: ticket.scheduledStart?.toISOString() ?? null,
      scheduledEnd: ticket.scheduledEnd?.toISOString() ?? null,
      affectedSessions: affectedReservations.map((a) => ({
        reservationId: a.reservationId,
        referenceCode: a.referenceCode,
        sourceSystem: a.sourceSystem,
        alternatives: a.alternatives.slice(0, 3),
      })),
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
  const campusNow = await getCampusNow();
  const txResult = await prisma.$transaction(async (tx) => {
    const ticket = await tx.maintenanceTicket.findUnique({
      where: { id: ticketId },
      include: { room: true },
    });
    if (!ticket) {
      return { ok: false, status: 404, message: "Ticket not found" };
    }

    const scope = await resolveUserScope(actor);
    const inScope =
      actor.role === "MAINTENANCE_AGENT"
        ? ticket.assignedAgentId === actor.id
        : ticket.room.ownerScope === "RECTORATE"
          ? scope.hasCentralAccess
          : Boolean(scope.facultyId && ticket.room.facultyId === scope.facultyId);
    if (!inScope) {
      await logSecurityAudit({
        actorId: actor.id,
        action: "ACCESS_DENIED",
        entityType: "MaintenanceTransition",
        entityId: ticket.id,
        scopeSummary: `${actor.role}:${scope.facultyId ?? "none"}`,
        reason: "Out-of-scope or unassigned ticket transition",
      });
      return { ok: false, status: 404, message: "Ticket not found" };
    }

    const allowed =
      input.status === "IN_PROGRESS" || input.status === "ACCEPTED" || input.status === "CLOSED"
        ? canExecuteMaintenance(actor, ticket.room)
        : canManageMaintenance(actor, ticket.room);

    if (!allowed) {
      return { ok: false, status: 403, messageKey: "errors.forbidden" };
    }

    if (input.status === "CLOSED" && ticket.status !== "ACCEPTED") {
      return {
        ok: false,
        status: 400,
        code: "ACCEPT_BEFORE_CLOSE",
        messageKey: "errors.acceptBeforeClose",
      };
    }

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
        ...(input.status === "ACCEPTED" ? { acceptedById: actor.id, acceptedAt: campusNow } : {}),
        ...(input.status === "CLOSED" ? { closedById: actor.id, closedAt: campusNow } : {}),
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

    // Preserve unrelated blocking maintenance windows before setting room back to AVAILABLE
    if (input.status === "CLOSED" && ticket.room.status === "MAINTENANCE") {
      const otherActive = await tx.maintenanceTicket.findFirst({
        where: {
          roomId: ticket.roomId,
          id: { not: ticket.id },
          isBlocking: true,
          status: { in: ["IN_PROGRESS", "SCHEDULED", "ACCEPTED"] },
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
  const campusNow = await getCampusNow();
  const ticket = await prisma.maintenanceTicket.findUnique({
    where: { id: ticketId },
    include: { room: true },
  });
  if (!ticket) {
    return { ok: false, status: 404, message: "Ticket not found" };
  }
  const scope = await resolveUserScope(actor);
  const inScope =
    ticket.room.ownerScope === "RECTORATE"
      ? scope.hasCentralAccess
      : Boolean(scope.facultyId && ticket.room.facultyId === scope.facultyId);
  if (!inScope) {
    await logSecurityAudit({
      actorId: actor.id,
      action: "ACCESS_DENIED",
      entityType: "R7QuoteDecision",
      entityId: ticket.id,
      scopeSummary: `${actor.role}:${scope.facultyId ?? "none"}`,
      reason: "Out-of-scope R7 quote decision",
    });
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
        r7DecidedAt: campusNow,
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
