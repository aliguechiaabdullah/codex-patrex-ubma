import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token")?.trim();
  if (!token) {
    return NextResponse.json({ valid: false, state: "INVALID", reason: "Missing token" }, { status: 400 });
  }

  const res = await prisma.reservation.findUnique({
    where: { qrToken: token },
    include: {
      room: { include: { building: true } },
      requester: { select: { fullName: true, role: true } },
    },
  });

  if (!res) {
    return NextResponse.json({ valid: false, state: "INVALID", reason: "Token not found" });
  }

  if (res.status !== "CONFIRMED") {
    return NextResponse.json({
      valid: false,
      state: "CANCELLED",
      reservation: {
        status: res.status,
        roomCode: res.room.code,
        roomName: res.room.name,
        startTime: res.startTime,
        endTime: res.endTime,
      },
    });
  }

  const now = new Date();
  if (now < res.startTime) {
    return NextResponse.json({
      valid: false,
      state: "NOT_YET_ACTIVE",
      reservation: {
        status: res.status,
        roomCode: res.room.code,
        roomName: res.room.name,
        buildingName: res.room.building.name,
        startTime: res.startTime,
        endTime: res.endTime,
      },
    });
  }

  if (now >= res.endTime) {
    return NextResponse.json({
      valid: false,
      state: "EXPIRED",
      reservation: {
        status: res.status,
        roomCode: res.room.code,
        roomName: res.room.name,
        buildingName: res.room.building.name,
        startTime: res.startTime,
        endTime: res.endTime,
      },
    });
  }

  // Active valid slot: show room & usage badge only without personal requester names
  return NextResponse.json({
    valid: true,
    state: "VALID",
    reservation: {
      referenceCode: res.referenceCode,
      status: res.status,
      usageType: res.usageType,
      roomCode: res.room.code,
      roomName: res.room.name,
      buildingName: res.room.building.name,
      startTime: res.startTime,
      endTime: res.endTime,
    },
  });
}
