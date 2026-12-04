import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { advanceDemoClock } from "@/lib/services/jobs";

const schema = z.object({
  addHours: z.number().int().min(-720).max(720).default(24),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (
    user.role !== "RECTORATE" &&
    user.role !== "FACULTY" &&
    user.role !== "MAINTENANCE_MANAGER"
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid addHours parameter" }, { status: 400 });
  }

  const res = await advanceDemoClock(user, parsed.data.addHours);
  if (!res.ok) {
    return NextResponse.json({ error: res.message }, { status: res.status });
  }
  return NextResponse.json(res);
}
