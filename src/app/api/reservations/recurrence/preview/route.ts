import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { previewWeeklyRecurrence } from "@/lib/services/reservations";

const schema = z.object({
  roomId: z.string().min(1),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTimeStr: z.string().regex(/^\d{2}:\d{2}$/),
  endTimeStr: z.string().regex(/^\d{2}:\d{2}$/),
  usageType: z.enum(["REGULAR_CLASS", "EXAM", "DEFENSE", "EVENT", "MEETING", "FREE_USE", "EXTERNAL_RENTAL"]).optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid preview input" }, { status: 400 });
  }

  const result = await previewWeeklyRecurrence({ user, ...parsed.data });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, ruleId: result.ruleId },
      { status: result.status ?? 400 }
    );
  }
  return NextResponse.json({ occurrences: result.occurrences });
}
