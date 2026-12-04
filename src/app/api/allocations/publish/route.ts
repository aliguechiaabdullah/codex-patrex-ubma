import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { publishSemesterAllocations } from "@/lib/services/allocations";

const schema = z.object({
  semesterId: z.string().min(1),
  facultyId: z.string().min(1).optional(),
  reason: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid publish payload" }, { status: 400 });
  }

  const facultyId = parsed.data.facultyId || user.facultyId;
  if (!facultyId) {
    return NextResponse.json({ error: "Faculty ID is required" }, { status: 400 });
  }

  const result = await publishSemesterAllocations(user, {
    semesterId: parsed.data.semesterId,
    facultyId,
    reason: parsed.data.reason,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }
  return NextResponse.json(result);
}
