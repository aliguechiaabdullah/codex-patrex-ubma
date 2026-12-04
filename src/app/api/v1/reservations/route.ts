import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { UsageType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { authenticateApiRequest } from "@/lib/api-auth";
import { createReservation } from "@/lib/services/reservations";

const apiReservationSchema = z.object({
  roomCode: z.string().optional(),
  roomId: z.string().optional(),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  purpose: z.string().min(2).max(300),
  usageType: z.nativeEnum(UsageType),
  isEmd: z.boolean().optional(),
  headcount: z.number().int().min(1),
  requiredEquipment: z.array(z.string()).default([]),
  wheelchairAccessRequired: z.boolean().optional(),
  idempotencyKey: z.string().optional(),
});

/**
 * AP-03 Single Reservation Create (PROVISIONAL — awaiting organizers' shared OpenAPI file).
 */
export async function POST(req: NextRequest) {
  const client = await authenticateApiRequest(req);
  if (!client) {
    return NextResponse.json({ error: "Unauthorized: invalid or missing X-API-Key" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = apiReservationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  let targetRoomId = parsed.data.roomId;
  if (!targetRoomId && parsed.data.roomCode) {
    const room = await prisma.room.findUnique({ where: { code: parsed.data.roomCode } });
    if (!room) {
      return NextResponse.json(
        { error: `Room '${parsed.data.roomCode}' not found`, code: "ROOM_NOT_FOUND" },
        { status: 404 }
      );
    }
    targetRoomId = room.id;
  }

  if (!targetRoomId) {
    return NextResponse.json({ error: "Either roomCode or roomId is required" }, { status: 400 });
  }

  const headerIdem = req.headers.get("idempotency-key") || undefined;
  const idempotencyKey = parsed.data.idempotencyKey || headerIdem;

  const result = await createReservation(
    client.actingUser,
    {
      roomId: targetRoomId,
      startTime: new Date(parsed.data.startTime),
      endTime: new Date(parsed.data.endTime),
      purpose: parsed.data.purpose,
      usageType: parsed.data.usageType,
      isEmd: parsed.data.isEmd,
      headcount: parsed.data.headcount,
      requiredEquipment: parsed.data.requiredEquipment,
      wheelchairAccessRequired: parsed.data.wheelchairAccessRequired,
      sourceSystem: client.systemCode,
      idempotencyKey,
    },
    { isApiClient: true }
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        provisional: true,
        error: result.message || result.code || "Reservation rejected",
        ruleId: result.ruleId ?? null,
        code: result.code,
        messageKey: result.messageKey,
        alternatives: result.alternatives || [],
        conflictingReservation: result.conflictingReservation,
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
