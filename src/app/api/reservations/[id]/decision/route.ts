import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { decideReservation } from "@/lib/services/reservations";

const schema = z.object({
  decision: z.enum(["CONFIRM", "REFUSE", "CANCEL"]),
  reason: z.string().max(300).optional(),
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
    return NextResponse.json({ error: "Invalid decision" }, { status: 400 });
  }

  const { id } = await context.params;
  const result = await decideReservation({
    actor: user,
    reservationId: id,
    decision: parsed.data.decision,
    reason: parsed.data.reason,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message || result.code,
        code: result.code,
        messageKey: result.messageKey,
        alternatives: result.alternatives || [],
      },
      { status: result.status }
    );
  }

  return NextResponse.json({ reservation: result.data });
}
