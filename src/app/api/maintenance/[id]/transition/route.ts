import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { MaintenanceStatus } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { transitionMaintenanceTicket } from "@/lib/services/maintenance";

const schema = z.object({
  status: z.nativeEnum(MaintenanceStatus),
  progressPercent: z.number().int().min(0).max(100).optional(),
  actualCost: z.number().nonnegative().optional(),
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
    return NextResponse.json({ error: "Invalid transition payload" }, { status: 400 });
  }

  const { id } = await context.params;
  const result = await transitionMaintenanceTicket(user, id, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { error: (result as { message?: string }).message || "Failed", code: (result as { code?: string }).code, messageKey: (result as { messageKey?: string }).messageKey },
      { status: result.status }
    );
  }

  return NextResponse.json({ ticket: result.data });
}
