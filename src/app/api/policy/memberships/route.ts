import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  getMissingMembershipReport,
  logSecurityAudit,
  PRIVATE_NO_STORE_HEADERS,
} from "@/lib/policy";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const report = await getMissingMembershipReport(user);
  if (!report.allowed) {
    await logSecurityAudit({
      actorId: user.id,
      action: "ACCESS_DENIED",
      entityType: "MembershipReport",
      scopeSummary: user.role,
    });
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const assignableUnits = await prisma.organizationalUnit.findMany({
    where: {
      type: { in: ["DEPARTMENT", "LAB"] },
      ...(user.role === "FACULTY" && user.facultyId ? { facultyId: user.facultyId } : {}),
    },
    orderBy: [{ code: "asc" }],
    select: { id: true, code: true, name: true, facultyId: true },
  });

  return NextResponse.json({ ...report, assignableUnits }, { headers: PRIVATE_NO_STORE_HEADERS });
}

const assignSchema = z.object({
  userId: z.string().min(1),
  unitId: z.string().min(1),
  membershipRole: z.enum(["TEACHER", "DEPT_HEAD", "LAB_MEMBER", "STAFF", "MANAGER"]).default("TEACHER"),
  isPrimary: z.boolean().default(false),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  isActive: z.boolean().default(true),
  notes: z.string().max(300).optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "FACULTY" && user.role !== "RECTORATE") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = assignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid membership payload" }, { status: 400 });
  }

  const [targetUser, unit] = await Promise.all([
    prisma.user.findUnique({ where: { id: parsed.data.userId }, select: { id: true, role: true } }),
    prisma.organizationalUnit.findUnique({ where: { id: parsed.data.unitId }, select: { id: true, facultyId: true, type: true } }),
  ]);
  if (!targetUser || targetUser.role === "STUDENT" || targetUser.role === "DEVELOPER" || !unit) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (user.role === "FACULTY" && unit.facultyId !== user.facultyId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const membership = await prisma.departmentMembership.upsert({
    where: {
      userId_unitId_membershipRole: {
        userId: parsed.data.userId,
        unitId: parsed.data.unitId,
        membershipRole: parsed.data.membershipRole,
      },
    },
    update: {
      isPrimary: parsed.data.isPrimary,
      startDate: parsed.data.startDate ? new Date(parsed.data.startDate) : null,
      endDate: parsed.data.endDate ? new Date(parsed.data.endDate) : null,
      isActive: parsed.data.isActive,
      grantedById: user.id,
      notes: parsed.data.notes ?? null,
    },
    create: {
      userId: parsed.data.userId,
      unitId: parsed.data.unitId,
      membershipRole: parsed.data.membershipRole,
      isPrimary: parsed.data.isPrimary,
      startDate: parsed.data.startDate ? new Date(parsed.data.startDate) : null,
      endDate: parsed.data.endDate ? new Date(parsed.data.endDate) : null,
      isActive: parsed.data.isActive,
      grantedById: user.id,
      notes: parsed.data.notes ?? null,
    },
  });

  await logSecurityAudit({
    actorId: user.id,
    action: parsed.data.isActive ? "MEMBERSHIP_GRANTED" : "MEMBERSHIP_REVOKED",
    entityType: "DepartmentMembership",
    entityId: membership.id,
    scopeSummary: `${user.role}->${unit.id}`,
  });

  return NextResponse.json({ membership }, { status: 201, headers: PRIVATE_NO_STORE_HEADERS });
}
