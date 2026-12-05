import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { InspectionOutcome } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canManageContracts } from "@/lib/permissions";

const schema = z.object({
  roomId: z.string().nullable().optional(),
  inspectorName: z.string().min(2),
  outcome: z.nativeEnum(InspectionOutcome),
  notes: z.string().min(2),
  cost: z.number().nonnegative().nullable().optional(),
  nextInspectionDate: z.string().optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageContracts(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid inspection" }, { status: 400 });

  const { id } = await context.params;
  const contract = await prisma.maintenanceContract.findUnique({
    where: { id },
    include: { rooms: { include: { room: { select: { ownerScope: true, facultyId: true } } } } },
  });
  const contractInScope =
    contract &&
    (contract.rooms.length === 0 ||
      contract.rooms.some((cr) =>
        user.unitType === "RECTORATE"
          ? cr.room.ownerScope === "RECTORATE"
          : cr.room.ownerScope !== "RECTORATE" && cr.room.facultyId === user.facultyId
      ));
  if (!contractInScope) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (parsed.data.roomId) {
    const rm = await prisma.room.findUnique({
      where: { id: parsed.data.roomId },
      select: { ownerScope: true, facultyId: true },
    });
    if (
      !rm ||
      (user.unitType === "RECTORATE"
        ? rm.ownerScope !== "RECTORATE"
        : rm.ownerScope === "RECTORATE" || rm.facultyId !== user.facultyId)
    ) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  }
  const inspection = await prisma.$transaction(async (tx) => {
    const created = await tx.contractInspection.create({
      data: {
        contractId: id,
        roomId: parsed.data.roomId || null,
        inspectedAt: new Date(),
        inspectorName: parsed.data.inspectorName,
        outcome: parsed.data.outcome,
        notes: parsed.data.notes,
        cost: parsed.data.cost ?? null,
      },
    });
    if (parsed.data.nextInspectionDate) {
      await tx.maintenanceContract.update({
        where: { id },
        data: { nextInspectionDate: new Date(parsed.data.nextInspectionDate) },
      });
    }
    return created;
  });

  return NextResponse.json({ inspection }, { status: 201 });
}
