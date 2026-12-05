import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import {
  listLegacyTimetableMismatches,
  reviewLegacyTimetableMismatch,
} from "@/lib/services/timetable-migration";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const res = await listLegacyTimetableMismatches(user);
  if (!res.ok) {
    return NextResponse.json({ error: res.message }, { status: res.status });
  }
  return NextResponse.json({ items: res.items, slots: res.slots });
}

const reviewSchema = z.object({
  itemId: z.string().min(1),
  action: z.enum(["REMAP", "KEEP_LEGACY", "REVERT"]),
  targetStartTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  targetEndTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  notes: z.string().max(400).optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid migration review payload" }, { status: 400 });
  }

  const res = await reviewLegacyTimetableMismatch(user, parsed.data);
  if (!res.ok) {
    return NextResponse.json(
      { error: res.message, ruleId: "ruleId" in res ? res.ruleId : undefined },
      { status: res.status }
    );
  }
  return NextResponse.json({ item: res.item });
}
