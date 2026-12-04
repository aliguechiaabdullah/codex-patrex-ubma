import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { UsageType } from "@prisma/client";
import { authenticateApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { createWeeklyRecurrence } from "@/lib/services/reservations";

const seriesSchema = z.object({
  roomCode: z.string().optional(),
  roomId: z.string().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTimeStr: z.string().regex(/^\d{2}:\d{2}$/),
  endTimeStr: z.string().regex(/^\d{2}:\d{2}$/),
  usageType: z.nativeEnum(UsageType).default("REGULAR_CLASS"),
  isEmd: z.boolean().optional(),
  purpose: z.string().min(2).max(300),
  headcount: z.number().int().min(1),
  requiredEquipment: z.array(z.string()).default([]),
  idempotencyKey: z.string().optional(),
});

/**
 * W4 / AP-03 R2 Weekly EDT Series Reservation (PROVISIONAL).
 * Auto-confirms eligible free slots in published semester, skips holidays without rollback,
 * returns per-occurrence conflict breakdown & supports idempotent retries.
 */
export async function POST(req: NextRequest) {
  const client = await authenticateApiRequest(req);
  if (!client) {
    return NextResponse.json({ error: "Unauthorized: invalid X-API-Key" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = seriesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid weekly series payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  let targetRoomId = parsed.data.roomId;
  if (!targetRoomId && parsed.data.roomCode) {
    const room = await prisma.room.findUnique({ where: { code: parsed.data.roomCode } });
    if (!room) {
      return NextResponse.json({ error: `Room '${parsed.data.roomCode}' not found` }, { status: 404 });
    }
    targetRoomId = room.id;
  }
  if (!targetRoomId) {
    return NextResponse.json({ error: "Either roomCode or roomId is required" }, { status: 400 });
  }

  const idempotencyKey =
    parsed.data.idempotencyKey || req.headers.get("idempotency-key") || undefined;

  const result = await createWeeklyRecurrence(
    client.actingUser,
    {
      roomId: targetRoomId,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      startTimeStr: parsed.data.startTimeStr,
      endTimeStr: parsed.data.endTimeStr,
      usageType: parsed.data.usageType,
      isEmd: parsed.data.isEmd,
      purpose: parsed.data.purpose,
      headcount: parsed.data.headcount,
      requiredEquipment: parsed.data.requiredEquipment,
      idempotencyKey,
    },
    { isApiClient: true, sourceSystem: client.systemCode }
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        provisional: true,
        error: result.message || result.messageKey || "Series rejected",
        ruleId: result.ruleId ?? null,
        code: result.code ?? null,
      },
      { status: result.status }
    );
  }

  return NextResponse.json(
    {
      provisional: true,
      client: client.systemCode,
      ...result.data,
    },
    { status: result.status }
  );
}
