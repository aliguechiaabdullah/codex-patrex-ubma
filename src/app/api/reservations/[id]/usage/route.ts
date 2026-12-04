import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { declareBookingUsage } from "@/lib/services/reservations";

const schema = z.object({
  usageStatus: z.enum(["USED", "NOT_USED"]),
  note: z.string().max(300).optional(),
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
    return NextResponse.json({ error: "usageStatus (USED or NOT_USED) required" }, { status: 400 });
  }

  const { id } = await context.params;
  const result = await declareBookingUsage(
    user,
    id,
    parsed.data.usageStatus,
    parsed.data.note
  );

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }
  return NextResponse.json({ reservation: result.reservation });
}
