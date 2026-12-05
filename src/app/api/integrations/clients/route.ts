import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessIntegrations } from "@/lib/permissions";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/policy";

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

  // Never emit plaintext API keys in browser responses
  return NextResponse.json(
    {
      clients,
      demoKeys: null,
    },
    { headers: PRIVATE_NO_STORE_HEADERS }
  );
}
