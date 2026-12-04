import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApiRequest } from "@/lib/api-auth";
import { importR2Attendance } from "@/lib/services/reservations";
import { getSessionUser } from "@/lib/auth";

const importSchema = z.object({
  records: z
    .array(
      z.object({
        reservationId: z.string().optional(),
        referenceCode: z.string().optional(),
        attendanceOpened: z.boolean(),
        recordedAt: z.string().optional(),
      })
    )
    .min(1)
    .max(500),
});

/**
 * RG-11 / CA-04 R2 Attendance Signal Import (PROVISIONAL external contract).
 * Accepts either X-API-Key (R2) or authenticated RECTORATE / FACULTY / FACULTY_ROOM_MANAGER session.
 */
export async function POST(req: NextRequest) {
  const apiClient = await authenticateApiRequest(req);
  const sessionUser = apiClient ? null : await getSessionUser();

  const actor = apiClient?.actingUser ?? sessionUser;
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !apiClient &&
    actor.role !== "RECTORATE" &&
    actor.role !== "FACULTY" &&
    actor.role !== "FACULTY_ROOM_MANAGER"
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = importSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid attendance import payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const result = await importR2Attendance(
    actor,
    parsed.data.records.map((r) => ({
      reservationId: r.reservationId,
      referenceCode: r.referenceCode,
      attendanceOpened: r.attendanceOpened,
      recordedAt: r.recordedAt ? new Date(r.recordedAt) : undefined,
    }))
  );

  return NextResponse.json({
    provisional: true,
    ...result,
  });
}
