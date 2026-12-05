import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { UsageType } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { createWeeklyRecurrence } from "@/lib/services/reservations";

const schema = z.object({
  roomId: z.string().min(1),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTimeStr: z.string().regex(/^\d{2}:\d{2}$/),
  endTimeStr: z.string().regex(/^\d{2}:\d{2}$/),
  usageType: z.nativeEnum(UsageType),
  purpose: z.string().min(2),
  headcount: z.number().int().min(1),
  requiredEquipment: z.array(z.string()).default([]),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid recurrence payload" }, { status: 400 });
  }

  const result = await createWeeklyRecurrence(user, parsed.data);
  if (!result.ok) {
    const r = result as { message?: string; messageKey?: string; ruleId?: string };
    return NextResponse.json(
      { error: r.message || "Failed", messageKey: r.messageKey, ruleId: r.ruleId },
      { status: result.status }
    );
  }
  return NextResponse.json(result.data, { status: 201 });
}
