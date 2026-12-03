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
        referenceCode: res.referenceCode,
        status: res.status,
        roomCode: res.room.code,
        roomName: res.room.name,
        startTime: res.startTime,
        endTime: res.endTime,
      },
    });
  }

  const now = new Date();
  // Support optional test clock override only in non-prod if explicitly passed? Better: strictly check real time, and show exact window!
  if (now < res.startTime) {
    return NextResponse.json({
      valid: false,
      state: "NOT_YET_ACTIVE",
      reservation: {
        referenceCode: res.referenceCode,
        status: res.status,
        purpose: res.purpose,
        usageType: res.usageType,
        roomCode: res.room.code,
        roomName: res.room.name,
        buildingName: res.room.building.name,
        requesterName: res.requester.fullName,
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
        referenceCode: res.referenceCode,
        status: res.status,
        purpose: res.purpose,
        usageType: res.usageType,
        roomCode: res.room.code,
        roomName: res.room.name,
        buildingName: res.room.building.name,
        requesterName: res.requester.fullName,
        startTime: res.startTime,
        endTime: res.endTime,
      },
    });
  }

  return NextResponse.json({
    valid: true,
    state: "VALID",
    reservation: {
      referenceCode: res.referenceCode,
      status: res.status,
      purpose: res.purpose,
      usageType: res.usageType,
      roomCode: res.room.code,
      roomName: res.room.name,
      buildingName: res.room.building.name,
      requesterName: res.requester.fullName,
      startTime: res.startTime,
      endTime: res.endTime,
    },
  });
}
