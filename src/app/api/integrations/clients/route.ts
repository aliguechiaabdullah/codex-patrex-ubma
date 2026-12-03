import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isDemoAccountsEnabled } from "@/lib/auth";
import { canAccessIntegrations } from "@/lib/permissions";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canAccessIntegrations(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const clients = await prisma.apiClient.findMany({
    select: {
      id: true,
      name: true,
      systemCode: true,
      keyPrefix: true,
      isActive: true,
      lastUsedAt: true,
      createdAt: true,
    },
    orderBy: { systemCode: "asc" },
  });

  return NextResponse.json({
    clients,
    demoKeys: isDemoAccountsEnabled()
      ? {
          R2: "patrex-r2-timetable-dev-key-2026",
          R6: "patrex-r6-events-dev-key-2026",
        }
      : null,
  });
}
