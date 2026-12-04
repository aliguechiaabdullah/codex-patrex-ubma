import { NextRequest } from "next/server";
import { prisma } from "./prisma";
import { hashApiKey } from "./auth";
import type { SessionUser } from "./permissions";

export interface AuthenticatedApiClient {
  clientId: string;
  systemCode: "R2" | "R6";
  name: string;
  actingUser: SessionUser;
}

export async function authenticateApiRequest(
  req: NextRequest
): Promise<AuthenticatedApiClient | null> {
  const headerKey =
    req.headers.get("x-api-key") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();

  if (!headerKey) return null;

  const keyHash = hashApiKey(headerKey);
  const client = await prisma.apiClient.findUnique({
    where: { keyHash },
    include: {
      defaultUser: { include: { unit: { include: { faculty: true } } } },
    },
  });

  if (!client || !client.isActive || !client.defaultUser.isActive) {
    return null;
  }

  await prisma.apiClient.update({
    where: { id: client.id },
    data: { lastUsedAt: new Date() },
  });

  const u = client.defaultUser;
  return {
    clientId: client.id,
    systemCode: client.systemCode === "R6" ? "R6" : "R2",
    name: client.name,
    actingUser: {
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      fullNameAr: u.fullNameAr,
      role: u.role,
      unitId: u.unitId,
      unitCode: u.unit?.code ?? null,
      unitType: u.unit?.type ?? null,
      facultyId: u.unit?.facultyId ?? null,
      facultyCode: u.unit?.faculty.code ?? null,
      locale: u.locale,
    },
  };
}
