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
  const now = new Date();
  const client = await prisma.apiClient.findUnique({
    where: { keyHash },
    include: {
      defaultUser: {
        include: {
          unit: { include: { faculty: true } },
          memberships: {
            where: {
              isActive: true,
              AND: [
                { OR: [{ startDate: null }, { startDate: { lte: now } }] },
                { OR: [{ endDate: null }, { endDate: { gte: now } }] },
              ],
            },
            include: { unit: { include: { faculty: true } } },
            orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          },
        },
      },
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
  const isRectorateUnit = u.role === "RECTORATE" || u.unit?.type === "RECTORATE";
  const activeMemberships = u.memberships.map((m) => ({
    id: m.id,
    unitId: m.unitId,
    unitCode: m.unit.code,
    unitName: m.unit.name,
    unitType: m.unit.type,
    facultyId: m.unit.facultyId,
    facultyCode: m.unit.faculty.code,
    membershipRole: m.membershipRole,
    isPrimary: m.isPrimary,
    startDate: m.startDate ? m.startDate.toISOString() : null,
    endDate: m.endDate ? m.endDate.toISOString() : null,
  }));
  const unitIdSet = new Set<string>(activeMemberships.map((m) => m.unitId));
  if (u.unitId && u.role !== "STUDENT" && !isRectorateUnit) {
    unitIdSet.add(u.unitId);
  }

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
      facultyId: isRectorateUnit ? null : (u.unit?.facultyId ?? activeMemberships[0]?.facultyId ?? null),
      facultyCode: isRectorateUnit ? null : (u.unit?.faculty.code ?? activeMemberships[0]?.facultyCode ?? null),
      locale: u.locale,
      unitIds: Array.from(unitIdSet),
      memberships: activeMemberships,
    },
  };
}
