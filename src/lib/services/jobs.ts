import { MaintenanceStatus, Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { getCampusNow } from "../clock";
import { createNotification } from "../notifications";
import { resolveEffectiveRoomManager } from "./allocations";
import { emitPatrexEvent } from "../events";
import type { SessionUser } from "../permissions";

/**
 * AP-04 Unavailability / Cancellation Webhook Dispatcher.
 * Persists every dispatch attempt into WebhookDeliveryLog without failing caller flows.
 */
export async function dispatchUnavailabilityWebhook(
  eventType: string,
  payload: Record<string, unknown>
) {
  const settings = await prisma.systemSettings.findUnique({ where: { id: 1 } });
  const targetUrl = settings?.webhookUrl?.trim();
  if (!targetUrl) return null;

  let statusCode: number | null = null;
  let delivered = false;
  let error: string | null = null;

  try {
    const res = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Patrex-Event": eventType,
      },
      body: JSON.stringify({ eventType, timestamp: new Date().toISOString(), payload }),
      signal: AbortSignal.timeout(3000),
    });
    statusCode = res.status;
    delivered = res.ok;
    if (!res.ok) {
      error = `HTTP ${res.status}`;
    }
  } catch (err) {
    error = (err as Error).message;
  }

  return prisma.webhookDeliveryLog.create({
    data: {
      eventType,
      targetUrl,
      payload: payload as Prisma.InputJsonValue,
      statusCode,
      delivered,
      error,
    },
  });
}

async function resolveValidatorUserIds(params: {
  roomId: string;
  facultyId: string | null;
  ownerScope: "FACULTY" | "RECTORATE";
  responsibleUnitId: string | null;
  startTime: Date;
  endTime: Date;
}) {
  const manager = await resolveEffectiveRoomManager({
    roomId: params.roomId,
    facultyId: params.facultyId,
    ownerScope: params.ownerScope,
    responsibleUnitId: params.responsibleUnitId,
    start: params.startTime,
    end: params.endTime,
  });

  if (manager.kind === "RECTORATE") {
    const users = await prisma.user.findMany({
      where: { role: "RECTORATE", isActive: true },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }

  if (manager.kind === "DEPT_HEAD" && manager.unitId) {
    const users = await prisma.user.findMany({
      where: { role: "DEPT_HEAD", unitId: manager.unitId, isActive: true },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }

  if (manager.facultyId) {
    const users = await prisma.user.findMany({
      where: {
        role: "FACULTY_ROOM_MANAGER",
        isActive: true,
        unit: { facultyId: manager.facultyId },
      },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }

  return [];
}

/**
 * RG-10 + RG-13 Scheduled Job Runner (idempotent / deduplicated):
 * 1. Sends H-48 reminder for unanswered REQUESTED reservations approaching startTime.
 * 2. Triggers Escalation 1 on maintenance tickets once dueAt <= now (MAINTENANCE_MANAGER in-app + SMTP).
 * 3. Triggers Escalation 2 on maintenance tickets once now >= createdAt + 2 * slaHours (MAINTENANCE_MANAGER + N2 SG / Rectorate).
 */
export async function runScheduledJobs(nowOverride?: Date) {
  const now = nowOverride ?? (await getCampusNow());
  const settings = await prisma.systemSettings.findUnique({ where: { id: 1 } });
  const reminderHours = settings?.reminderHours ?? 48;
  const reminderHorizon = new Date(now.getTime() + reminderHours * 3600 * 1000);

  let remindersSent = 0;
  let escalatedLevel1 = 0;
  let escalatedLevel2 = 0;

  // 1. RG-10 H-48 unanswered booking reminders
  const pendingToRemind = await prisma.reservation.findMany({
    where: {
      status: "REQUESTED",
      reminder48hSentAt: null,
      startTime: { gt: now, lte: reminderHorizon },
    },
    include: {
      room: { select: { id: true, code: true, name: true, ownerScope: true, facultyId: true, responsibleUnitId: true } },
      requester: { select: { fullName: true } },
    },
  });

  for (const r of pendingToRemind) {
    const claimed = await prisma.reservation.updateMany({
      where: { id: r.id, reminder48hSentAt: null, status: "REQUESTED" },
      data: { reminder48hSentAt: now },
    });
    if (claimed.count === 0) continue;

    const validatorIds = await resolveValidatorUserIds({
      roomId: r.roomId,
      facultyId: r.room.facultyId,
      ownerScope: r.room.ownerScope,
      responsibleUnitId: r.room.responsibleUnitId,
      startTime: r.startTime,
      endTime: r.endTime,
    });

    await Promise.all(
      validatorIds.map((uid) =>
        createNotification({
          userId: uid,
          type: "BOOKING_REMINDER_48H",
          titleFr: `Relance H-${reminderHours} : demande en attente (${r.room.code})`,
          titleEn: `H-${reminderHours} Reminder: pending request (${r.room.code})`,
          titleAr: `تذكير H-${reminderHours}: طلب معلق (${r.room.code})`,
          bodyFr: `La demande ${r.referenceCode} (${r.requester.fullName}) débute dans moins de ${reminderHours}h sans réponse.`,
          bodyEn: `Request ${r.referenceCode} (${r.requester.fullName}) starts within ${reminderHours}h and awaits validation.`,
          bodyAr: `الطلب ${r.referenceCode} (${r.requester.fullName}) يبدأ خلال أقل من ${reminderHours} ساعة بدون رد.`,
          linkUrl: `/calendar?roomId=${r.roomId}`,
        })
      )
    );
    remindersSent++;
  }

  // 2. RG-13 Maintenance SLA Escalation Level 1 & Level 2
  const openTickets = await prisma.maintenanceTicket.findMany({
    where: {
      status: { not: MaintenanceStatus.CLOSED },
      dueAt: { not: null },
      escalationLevel: { lt: 2 },
    },
    include: {
      room: {
        select: {
          id: true,
          code: true,
          name: true,
          ownerScope: true,
          facultyId: true,
        },
      },
    },
  });

  for (const ticket of openTickets) {
    const twoXSlaAt = new Date(ticket.createdAt.getTime() + 2 * ticket.slaHours * 3600 * 1000);
    const shouldEsc2 = now >= twoXSlaAt && ticket.escalationLevel < 2;
    const shouldEsc1 = !shouldEsc2 && ticket.dueAt && now >= ticket.dueAt && ticket.escalationLevel === 0;

    if (!shouldEsc1 && !shouldEsc2) continue;

    const maintManagers = await prisma.user.findMany({
      where: {
        role: "MAINTENANCE_MANAGER",
        isActive: true,
        ...(ticket.room.ownerScope === "RECTORATE"
          ? { unit: { type: "RECTORATE" } }
          : ticket.room.facultyId
            ? { unit: { facultyId: ticket.room.facultyId, type: { not: "RECTORATE" } } }
            : {}),
      },
      select: { id: true },
    });

    if (shouldEsc2) {
      const updated = await prisma.maintenanceTicket.updateMany({
        where: { id: ticket.id, escalationLevel: { lt: 2 }, status: { not: "CLOSED" } },
        data: {
          escalationLevel: 2,
          escalated1At: ticket.escalated1At ?? now,
          escalated2At: now,
        },
      });
      if (updated.count === 0) continue;

      await prisma.maintenanceTimeline.create({
        data: {
          ticketId: ticket.id,
          status: ticket.status,
          progressPercent: ticket.progressPercent,
          note: `RG-13 Escalade Niveau 2 (dépassement 2× SLA ${ticket.slaHours * 2}h) — alerte Resp. Maintenance & SG/Doyen N2.`,
        },
      });

      const n2Users =
        ticket.room.ownerScope === "RECTORATE"
          ? await prisma.user.findMany({
              where: { role: "RECTORATE", isActive: true },
              select: { id: true },
            })
          : ticket.room.facultyId
            ? await prisma.user.findMany({
                where: {
                  role: "FACULTY",
                  isActive: true,
                  unit: { facultyId: ticket.room.facultyId },
                },
                select: { id: true },
              })
            : [];

      const recipientIds = Array.from(
        new Set([...maintManagers.map((u) => u.id), ...n2Users.map((u) => u.id)])
      );

      await Promise.all(
        recipientIds.map((uid) =>
          createNotification({
            userId: uid,
            type: "MAINTENANCE_SLA_ESCALATION_2",
            titleFr: `Escalade SLA Niveau 2 : ${ticket.ticketNumber} (${ticket.room.code})`,
            titleEn: `SLA Escalation Level 2: ${ticket.ticketNumber} (${ticket.room.code})`,
            titleAr: `تصعيد مستوى SLA الثاني: ${ticket.ticketNumber} (${ticket.room.code})`,
            bodyFr: `Dépassement critique 2× SLA (${ticket.slaHours * 2}h) sur ${ticket.room.name}. Action urgente requise.`,
            bodyEn: `Critical 2× SLA breach (${ticket.slaHours * 2}h) on ${ticket.room.name}. Urgent action required.`,
            bodyAr: `تجاوز حرج لضعف مهلة SLA (${ticket.slaHours * 2} ساعة) في ${ticket.room.name}.`,
            linkUrl: `/maintenance/${ticket.id}`,
          })
        )
      );
      escalatedLevel2++;
      emitPatrexEvent({ type: "maintenance.updated", ticketId: ticket.id, roomId: ticket.roomId });
    } else if (shouldEsc1) {
      const updated = await prisma.maintenanceTicket.updateMany({
        where: { id: ticket.id, escalationLevel: 0, status: { not: "CLOSED" } },
        data: {
          escalationLevel: 1,
          escalated1At: now,
        },
      });
      if (updated.count === 0) continue;

      await prisma.maintenanceTimeline.create({
        data: {
          ticketId: ticket.id,
          status: ticket.status,
          progressPercent: ticket.progressPercent,
          note: `RG-13 Escalade Niveau 1 (dépassement SLA ${ticket.slaHours}h) — alerte Resp. Maintenance.`,
        },
      });

      await Promise.all(
        maintManagers.map((u) =>
          createNotification({
            userId: u.id,
            type: "MAINTENANCE_SLA_ESCALATION_1",
            titleFr: `Escalade SLA Niveau 1 : ${ticket.ticketNumber} (${ticket.room.code})`,
            titleEn: `SLA Escalation Level 1: ${ticket.ticketNumber} (${ticket.room.code})`,
            titleAr: `تصعيد مستوى SLA الأول: ${ticket.ticketNumber} (${ticket.room.code})`,
            bodyFr: `Échéance SLA (${ticket.slaHours}h) dépassée pour ${ticket.room.name}.`,
            bodyEn: `SLA deadline (${ticket.slaHours}h) exceeded for ${ticket.room.name}.`,
            bodyAr: `تم تجاوز مهلة SLA (${ticket.slaHours} ساعة) للقاعة ${ticket.room.name}.`,
            linkUrl: `/maintenance/${ticket.id}`,
          })
        )
      );
      escalatedLevel1++;
      emitPatrexEvent({ type: "maintenance.updated", ticketId: ticket.id, roomId: ticket.roomId });
    }
  }

  return {
    now: now.toISOString(),
    remindersSent,
    escalatedLevel1,
    escalatedLevel2,
  };
}

/**
 * Advances the demo campus clock offset (only permitted when demo mode is active) and runs scheduled jobs.
 */
export async function advanceDemoClock(actor: SessionUser, addHours: number) {
  if (process.env.ENABLE_DEMO_CLOCK === "false") {
    return { ok: false as const, status: 403, message: "Demo clock is disabled in this environment." };
  }
  if (!Number.isFinite(addHours) || addHours < -720 || addHours > 720) {
    return { ok: false as const, status: 400, message: "Invalid clock offset delta." };
  }

  const current = await prisma.systemSettings.findUnique({ where: { id: 1 } });
  const nextOffset = (current?.demoClockOffsetHours ?? 0) + Math.trunc(addHours);

  await prisma.systemSettings.upsert({
    where: { id: 1 },
    update: { demoClockOffsetHours: nextOffset, updatedById: actor.id },
    create: {
      id: 1,
      priorityOrder: ["EXAM", "DEFENSE", "EVENT", "REGULAR_CLASS", "MEETING", "EXTERNAL_RENTAL"],
      autoApproveUsageTypes: [],
      demoClockOffsetHours: nextOffset,
      updatedById: actor.id,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: "DEMO_CLOCK_ADVANCED",
      entityType: "SystemSettings",
      entityId: "1",
      details: { addHours: Math.trunc(addHours), nextOffsetHours: nextOffset },
    },
  });

  const jobSummary = await runScheduledJobs();
  emitPatrexEvent({ type: "settings.updated" });
  return {
    ok: true as const,
    status: 200,
    demoClockOffsetHours: nextOffset,
    ...jobSummary,
  };
}
