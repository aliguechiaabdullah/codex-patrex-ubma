import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { UsageType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canEditPrioritySettings } from "@/lib/permissions";
import { getSystemSettings } from "@/lib/services/reservations";
import { emitPatrexEvent } from "@/lib/events";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const settings = await getSystemSettings();
  return NextResponse.json({
    settings,
    canEdit: canEditPrioritySettings(user),
  });
}

const patchSchema = z.object({
  priorityOrder: z.array(z.nativeEnum(UsageType)).length(5),
  autoApproveUsageTypes: z.array(z.nativeEnum(UsageType)),
  openingHour: z.string().regex(/^\d{2}:\d{2}$/),
  closingHour: z.string().regex(/^\d{2}:\d{2}$/),
  enforceOpeningHours: z.boolean(),
});

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canEditPrioritySettings(user)) {
    return NextResponse.json({ error: "Forbidden: Rectorate role required" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings payload" }, { status: 400 });
  }

  const uniqueTypes = new Set(parsed.data.priorityOrder);
  if (uniqueTypes.size !== 5) {
    return NextResponse.json({ error: "priorityOrder must contain all 5 unique usage types" }, { status: 400 });
  }

  const updated = await prisma.systemSettings.upsert({
    where: { id: 1 },
    update: {
      priorityOrder: parsed.data.priorityOrder,
      autoApproveUsageTypes: parsed.data.autoApproveUsageTypes,
      openingHour: parsed.data.openingHour,
      closingHour: parsed.data.closingHour,
      enforceOpeningHours: parsed.data.enforceOpeningHours,
      updatedById: user.id,
    },
    create: {
      id: 1,
      priorityOrder: parsed.data.priorityOrder,
      autoApproveUsageTypes: parsed.data.autoApproveUsageTypes,
      openingHour: parsed.data.openingHour,
      closingHour: parsed.data.closingHour,
      enforceOpeningHours: parsed.data.enforceOpeningHours,
      updatedById: user.id,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: "SETTINGS_UPDATED",
      entityType: "SystemSettings",
      entityId: "1",
      details: parsed.data,
    },
  });

  emitPatrexEvent({ type: "settings.updated" });

  return NextResponse.json({ settings: updated });
}
