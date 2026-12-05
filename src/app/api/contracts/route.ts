import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ContractFrequency } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canManageContracts, canViewMaintenanceCosts, isWithinRoomScope } from "@/lib/permissions";
import { PRIVATE_NO_STORE_HEADERS, resolveUserScope, scopedRoomWhere } from "@/lib/policy";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewMaintenanceCosts(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const scope = await resolveUserScope(user);
  const roomScopeWhere = scopedRoomWhere(scope);

  const [contracts, rooms, tickets] = await Promise.all([
    prisma.maintenanceContract.findMany({
      where: {
        rooms: { some: { room: roomScopeWhere } },
      },
      include: {
        rooms: {
          include: {
            room: { select: { id: true, code: true, name: true, facultyId: true, responsibleUnitId: true } },
          },
        },
        inspections: { orderBy: { inspectedAt: "desc" }, take: 10 },
      },
      orderBy: { nextInspectionDate: "asc" },
    }),
    prisma.room.findMany({
      where: roomScopeWhere,
      select: { id: true, code: true, name: true, facultyId: true, responsibleUnitId: true, responsibleStaffId: true },
      orderBy: { code: "asc" },
    }),
    prisma.maintenanceTicket.findMany({
      where: {
        room: roomScopeWhere,
        status: { in: ["ACCEPTED", "CLOSED", "SCHEDULED", "IN_PROGRESS"] },
      },
      include: {
        room: { select: { id: true, code: true, name: true, facultyId: true, responsibleUnitId: true, responsibleStaffId: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  const scopedRooms = rooms.filter((r) => isWithinRoomScope(user, r));
  const scopedRoomIds = new Set(scopedRooms.map((r) => r.id));

  const costsByRoomMap = new Map<
    string,
    { roomId: string; code: string; name: string; totalActualCost: number; totalQuotedCost: number; interventions: number }
  >();

  for (const t of tickets) {
    if (!scopedRoomIds.has(t.roomId)) continue;
    const prev = costsByRoomMap.get(t.roomId) || {
      roomId: t.roomId,
      code: t.room.code,
      name: t.room.name,
      totalActualCost: 0,
      totalQuotedCost: 0,
      interventions: 0,
    };
    prev.totalActualCost += t.actualCost || 0;
    prev.totalQuotedCost += t.quoteAmount || 0;
    prev.interventions += 1;
    costsByRoomMap.set(t.roomId, prev);
  }

  const now = Date.now();
  const contractsWithDue = contracts.map((c) => {
    const dueThreshold = c.nextInspectionDate.getTime() - c.reminderDaysBefore * 86400000;
    return {
      ...c,
      isDueSoon: now >= dueThreshold,
      isOverdue: now > c.nextInspectionDate.getTime(),
    };
  });

  return NextResponse.json({
    contracts: contractsWithDue,
    costsByRoom: Array.from(costsByRoomMap.values()).sort((a, b) => b.totalActualCost - a.totalActualCost),
    rooms: scopedRooms,
    canManage: canManageContracts(user),
  });
}

const createContractSchema = z.object({
  title: z.string().min(3),
  providerName: z.string().min(2),
  providerContact: z.string().min(2),
  frequency: z.nativeEnum(ContractFrequency),
  annualCost: z.number().nonnegative(),
  startDate: z.string(),
  endDate: z.string(),
  nextInspectionDate: z.string(),
  roomIds: z.array(z.string()).min(1),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageContracts(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const parsed = createContractSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid contract" }, { status: 400 });

  const targetRooms = await prisma.room.findMany({
    where: { id: { in: parsed.data.roomIds } },
    select: { id: true, facultyId: true, responsibleUnitId: true, responsibleStaffId: true },
  });
  if (targetRooms.length !== parsed.data.roomIds.length || targetRooms.some((r) => !isWithinRoomScope(user, r))) {
    return NextResponse.json({ error: "Forbidden: cross-faculty contract room target" }, { status: 403 });
  }

  const code = `CTR-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const contract = await prisma.maintenanceContract.create({
    data: {
      contractCode: code,
      title: parsed.data.title,
      providerName: parsed.data.providerName,
      providerContact: parsed.data.providerContact,
      frequency: parsed.data.frequency,
      annualCost: parsed.data.annualCost,
      startDate: new Date(parsed.data.startDate),
      endDate: new Date(parsed.data.endDate),
      nextInspectionDate: new Date(parsed.data.nextInspectionDate),
      rooms: {
        create: parsed.data.roomIds.map((roomId) => ({ roomId })),
      },
    },
  });

  return NextResponse.json({ contract }, { status: 201 });
}
