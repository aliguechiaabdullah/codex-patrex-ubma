import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { canEditSystemSettings } from "@/lib/permissions";
import { getSystemSettings } from "@/lib/services/reservations";
import { prisma } from "@/lib/prisma";
import { emitPatrexEvent } from "@/lib/events";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const isRectorate = user.role === "RECTORATE";
  const [settings, webhookLogs] = await Promise.all([
    getSystemSettings(),
    isRectorate
      ? prisma.webhookDeliveryLog.findMany({ orderBy: { createdAt: "desc" }, take: 20 })
      : Promise.resolve([]),
  ]);

  const sanitizedSettings = isRectorate
    ? settings
    : {
        id: settings.id,
        openingHour: settings.openingHour,
        closingHour: settings.closingHour,
        closedDays: settings.closedDays,
        enforceOpeningHours: settings.enforceOpeningHours,
        minLeadHours: settings.minLeadHours,
        maxLeadDays: settings.maxLeadDays,
        priorityOrder: settings.priorityOrder,
        examPriorityOrder: settings.examPriorityOrder,
        demoClockOffsetHours: settings.demoClockOffsetHours,
      };

  return NextResponse.json({
    settings: sanitizedSettings,
    webhookLogs,
    canEdit: canEditSystemSettings(user),
    canAdvanceClock:
      process.env.ENABLE_DEMO_CLOCK !== "false" && user.role === "RECTORATE",
  });
}

const patchSchema = z.object({
  priorityOrder: z.array(z.string()).min(3).optional(),
  examPriorityOrder: z.array(z.string()).min(3).optional(),
  openingHour: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  closingHour: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  closedDays: z.array(z.number().int().min(0).max(6)).optional(),
  enforceOpeningHours: z.boolean().optional(),
  minLeadHours: z.number().int().min(0).max(720).optional(),
  maxLeadDays: z.number().int().min(1).max(365).optional(),
  reminderHours: z.number().int().min(1).max(240).optional(),
  slaUrgentHours: z.number().int().min(1).max(240).optional(),
  slaImportantHours: z.number().int().min(1).max(500).optional(),
  slaNormalHours: z.number().int().min(1).max(1000).optional(),
  underusedThresholdPercent: z.number().min(1).max(95).optional(),
  allowTeacherCentralEventBooking: z.boolean().optional(),
  allowTeacherLabRoomAccess: z.boolean().optional(),
  allowR6EventCrossScope: z.boolean().optional(),
  smallGroupPrivacyThreshold: z.number().int().min(2).max(10).optional(),
  webhookUrl: z.string().nullable().optional(),
});

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!canEditSystemSettings(user)) {
    return NextResponse.json(
      { error: "Forbidden: Only Rectorate (N3) can configure Patrex system rules." },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid settings payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  await getSystemSettings();

  const updated = await prisma.$transaction(async (tx) => {
    const res = await tx.systemSettings.update({
      where: { id: 1 },
      data: {
        ...parsed.data,
        webhookUrl:
          parsed.data.webhookUrl === "" ? null : parsed.data.webhookUrl,
        updatedById: user.id,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        action: "SYSTEM_SETTINGS_UPDATED",
        entityType: "SystemSettings",
        entityId: "1",
        details: parsed.data,
      },
    });
    return res;
  });

  emitPatrexEvent({ type: "settings.updated" });
  return NextResponse.json({ settings: updated, canEdit: true });
}
