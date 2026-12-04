import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { UsageType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { authenticateApiRequest } from "@/lib/api-auth";
import { createReservation } from "@/lib/services/reservations";

const bodySchema = z.object({
  roomId: z.string().optional(),
  roomCode: z.string().optional(),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  purpose: z.string().min(2).max(300),
  usageType: z.nativeEnum(UsageType),
  headcount: z.number().int().min(1),
  requiredEquipment: z.array(z.string()).default([]),
  idempotencyKey: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const client = await authenticateApiRequest(req);
  if (!client) {
    return NextResponse.json({ error: "Unauthorized: valid X-API-Key required" }, { status: 401 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request payload", details: parsed.error.flatten() }, { status: 400 });
  }

  let targetRoomId = parsed.data.roomId;
  if (!targetRoomId && parsed.data.roomCode) {
    const room = await prisma.room.findUnique({
      where: { code: parsed.data.roomCode.trim() },
      select: { id: true },
    });
    if (!room) {
      return NextResponse.json({ error: `Room '${parsed.data.roomCode}' not found` }, { status: 404 });
    }
    targetRoomId = room.id;
  }

  if (!targetRoomId) {
    return NextResponse.json({ error: "roomId or roomCode is required" }, { status: 400 });
  }

  const headerIdem = req.headers.get("idempotency-key")?.trim();
  const effectiveKey = headerIdem || parsed.data.idempotencyKey;
  const scopedKey = effectiveKey ? `${client.systemCode}:${effectiveKey}` : undefined;

  const result = await createReservation(
    client.actingUser,
    {
      roomId: targetRoomId,
      startTime: new Date(parsed.data.startTime),
      endTime: new Date(parsed.data.endTime),
      purpose: parsed.data.purpose,
      usageType: parsed.data.usageType,
      headcount: parsed.data.headcount,
      requiredEquipment: parsed.data.requiredEquipment,
      sourceSystem: client.systemCode,
      idempotencyKey: scopedKey,
    },
    { isApiClient: true }
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message || result.code,
        code: result.code,
        alternatives: result.alternatives || [],
      },
      { status: result.status }
    );
  }

  return NextResponse.json(
    {
      sourceSystem: client.systemCode,
      idempotentReplay: result.status === 200,
      ...(result.data as object),
    },
    { status: result.status }
  );
}
