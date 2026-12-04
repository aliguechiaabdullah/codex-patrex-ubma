import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { copyPreviousSemesterAllocations } from "@/lib/services/allocations";

const schema = z.object({
  fromSemesterId: z.string().min(1),
  toSemesterId: z.string().min(1),
  facultyId: z.string().min(1).optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid copy payload" }, { status: 400 });
  }

  const facultyId = parsed.data.facultyId || user.facultyId;
  if (!facultyId) {
    return NextResponse.json({ error: "Faculty scope is required" }, { status: 400 });
  }

  const result = await copyPreviousSemesterAllocations(user, {
    fromSemesterId: parsed.data.fromSemesterId,
    toSemesterId: parsed.data.toSemesterId,
    facultyId,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }
  return NextResponse.json({ copiedCount: result.copiedCount });
}
