import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ProviderType, UrgencyLevel } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { scheduleMaintenanceTicket } from "@/lib/services/maintenance";

const schema = z.object({
  scheduledStart: z.string().min(1),
  scheduledEnd: z.string().min(1),
  providerType: z.nativeEnum(ProviderType),
  providerName: z.string().min(2),
  isBlocking: z.boolean().optional(),
  urgency: z.nativeEnum(UrgencyLevel).optional(),
  assignedAgentId: z.string().nullable().optional(),
  quoteAmount: z.number().nonnegative().nullable().optional(),
  progressPercent: z.number().int().min(0).max(100).optional(),
  note: z.string().optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid schedule payload" }, { status: 400 });
  }

  const { id } = await context.params;
  const result = await scheduleMaintenanceTicket(user, id, {
    scheduledStart: new Date(parsed.data.scheduledStart),
    scheduledEnd: new Date(parsed.data.scheduledEnd),
    providerType: parsed.data.providerType,
    providerName: parsed.data.providerName,
    isBlocking: parsed.data.isBlocking,
    urgency: parsed.data.urgency,
    assignedAgentId: parsed.data.assignedAgentId,
    quoteAmount: parsed.data.quoteAmount,
    progressPercent: parsed.data.progressPercent,
    note: parsed.data.note,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: (result as { message?: string }).message || "Failed",
        messageKey: (result as { messageKey?: string }).messageKey,
      },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data);
}
