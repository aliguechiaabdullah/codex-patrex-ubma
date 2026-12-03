import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { decideR7Quote } from "@/lib/services/maintenance";

const schema = z.object({
  ticketId: z.string().min(1),
  decision: z.enum(["APPROVED", "REJECTED"]),
  note: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid R7 payload" }, { status: 400 });
  }

  const result = await decideR7Quote(user, parsed.data.ticketId, parsed.data.decision, parsed.data.note);
  if (!result.ok) {
    return NextResponse.json(
      { error: (result as { message?: string }).message || "Failed", messageKey: (result as { messageKey?: string }).messageKey },
      { status: result.status }
    );
  }

  return NextResponse.json({ ticket: result.data });
}
