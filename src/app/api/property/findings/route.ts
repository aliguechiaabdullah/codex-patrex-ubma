import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { FindingCategory, UrgencyLevel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canManageProperty } from "@/lib/permissions";

const schema = z.object({
  reportId: z.string().min(1),
  buildingId: z.string().min(1),
  roomId: z.string().nullable().optional(),
  title: z.string().min(3),
  description: z.string().min(3),
  category: z.nativeEnum(FindingCategory).optional(),
  isMajor: z.boolean().optional(),
  priority: z.nativeEnum(UrgencyLevel),
  estimatedBudget: z.number().nonnegative(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageProperty(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid finding payload" }, { status: 400 });
  }

  const [report, building] = await Promise.all([
    prisma.conditionReport.findUnique({ where: { id: parsed.data.reportId }, select: { facultyId: true } }),
    prisma.building.findUnique({ where: { id: parsed.data.buildingId }, select: { facultyId: true } }),
  ]);
  if (
    !report ||
    !building ||
    (user.role !== "RECTORATE" &&
      (report.facultyId !== user.facultyId || building.facultyId !== user.facultyId))
  ) {
    return NextResponse.json({ error: "Forbidden: cross-faculty property target" }, { status: 403 });
  }

  const finding = await prisma.$transaction(async (tx) => {
    const created = await tx.conditionFinding.create({
      data: {
        reportId: parsed.data.reportId,
        buildingId: parsed.data.buildingId,
        roomId: parsed.data.roomId || null,
        title: parsed.data.title,
        description: parsed.data.description,
        category: parsed.data.category ?? "OTHER",
        isMajor: parsed.data.isMajor ?? (parsed.data.category === "SAFETY" || parsed.data.category === "ACCESSIBILITY"),
        priority: parsed.data.priority,
        estimatedBudget: parsed.data.estimatedBudget,
      },
    });
    const sumAgg = await tx.conditionFinding.aggregate({
      where: { reportId: parsed.data.reportId },
      _sum: { estimatedBudget: true },
    });
    await tx.conditionReport.update({
      where: { id: parsed.data.reportId },
      data: { totalBudget: sumAgg._sum.estimatedBudget ?? 0 },
    });
    return created;
  });

  return NextResponse.json({ finding }, { status: 201 });
}
