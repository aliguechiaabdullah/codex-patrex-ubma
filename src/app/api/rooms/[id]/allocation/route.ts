import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { allocateRoom } from "@/lib/services/rooms";

const allocationSchema = z.object({
  unitId: z.string().min(1).nullable(),
  reason: z.string().max(300).optional(),
});

async function handleAllocate(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = allocationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid allocation payload" }, { status: 400 });
  }

  const { id } = await context.params;
  const result = await allocateRoom({
    actor: user,
    roomId: id,
    targetUnitId: parsed.data.unitId,
    reason: parsed.data.reason,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message || result.code || "Allocation failed",
        code: result.code,
        messageKey: result.messageKey,
        details: result.details,
      },
      { status: result.status }
    );
  }

  return NextResponse.json({ room: result.room }, { status: 200 });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleAllocate(req, context);
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleAllocate(req, context);
}
