import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { moveInventoryItem } from "@/lib/services/inventory";

const moveSchema = z.object({
  toRoomId: z.string().min(1),
  reason: z.string().min(3).max(300),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = moveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "toRoomId and reason are required" }, { status: 400 });
  }

  const { id } = await context.params;
  const res = await moveInventoryItem(user, {
    itemId: id,
    toRoomId: parsed.data.toRoomId,
    reason: parsed.data.reason,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.message }, { status: res.status });
  }
  return NextResponse.json({ item: res.item, movement: res.movement });
}
