import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { authenticateApiRequest } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { dispatchUnavailabilityWebhook } from "@/lib/services/jobs";

/**
 * AP-04 Unavailability Webhook Delivery Logs & Manual Test Dispatch (PROVISIONAL).
 */
export async function GET(req: NextRequest) {
  const apiClient = await authenticateApiRequest(req);
  const user = apiClient ? null : await getSessionUser();
  if (!apiClient && !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user && user.role !== "RECTORATE" && user.role !== "FACULTY" && user.role !== "FACULTY_ROOM_MANAGER") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const [logs, settings] = await Promise.all([
    prisma.webhookDeliveryLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
    prisma.systemSettings.findUnique({ where: { id: 1 }, select: { webhookUrl: true } }),
  ]);

  return NextResponse.json({
    provisional: true,
    webhookUrl: settings?.webhookUrl ?? null,
    logs,
  });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || user.role !== "RECTORATE") {
    return NextResponse.json({ error: "Forbidden: Rectorate N3 required" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const log = await dispatchUnavailabilityWebhook("patrex.webhook_test", {
    triggeredBy: user.email,
    roomCode: body?.roomCode || "AMPHI-1",
    message: "AP-04 provisional unavailability webhook ping",
  });

  if (!log) {
    return NextResponse.json(
      { error: "No webhookUrl configured in SystemSettings" },
      { status: 400 }
    );
  }

  return NextResponse.json({ provisional: true, log });
}
