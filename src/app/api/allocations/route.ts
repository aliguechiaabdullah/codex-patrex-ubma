import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import {
  listSemesterAllocations,
  upsertDraftAllocation,
} from "@/lib/services/allocations";
import { prisma } from "@/lib/prisma";

import {
  logSecurityAudit,
  PRIVATE_NO_STORE_HEADERS,
  resolveUserScope,
} from "@/lib/policy";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (
    user.role !== "FACULTY" &&
    user.role !== "FACULTY_ROOM_MANAGER" &&
    user.role !== "DEPT_HEAD"
  ) {
    await logSecurityAudit({
      actorId: user.id,
      action: "ACCESS_DENIED",
      entityType: "SemesterAllocations",
      scopeSummary: user.role,
    });
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: PRIVATE_NO_STORE_HEADERS });
  }

  const scope = await resolveUserScope(user);
  const semesterId = req.nextUrl.searchParams.get("semesterId") || undefined;
  const scopedFacultyId = scope.facultyId || "__none__";
  const isDeptHead = user.role === "DEPT_HEAD";

  const [data, faculties, departments, rooms] = await Promise.all([
    listSemesterAllocations({ semesterId, facultyId: scopedFacultyId }),
    prisma.faculty.findMany({ where: { id: scopedFacultyId }, orderBy: { code: "asc" } }),
    prisma.organizationalUnit.findMany({
      where: {
        type: "DEPARTMENT",
        facultyId: scopedFacultyId,
        ...(isDeptHead ? { id: { in: scope.activeUnitIds.length > 0 ? scope.activeUnitIds : ["__none__"] } } : {}),
      },
      orderBy: { code: "asc" },
    }),
    prisma.room.findMany({
      where: {
        ownerScope: "FACULTY",
        status: { not: "INACTIVE" },
        facultyId: scopedFacultyId,
        ...(isDeptHead
          ? {
              OR: [
                { responsibleUnitId: { in: scope.activeUnitIds } },
                { sharedSlots: { some: { unitId: { in: scope.activeUnitIds }, semester: { status: "PUBLISHED" } } } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        code: true,
        name: true,
        nameEn: true,
        nameAr: true,
        type: true,
        facultyId: true,
        normalCapacity: true,
        examCapacity: true,
        responsibleUnitId: true,
        building: { select: { id: true, code: true, name: true } },
      },
      orderBy: { code: "asc" },
    }),
  ]);

  const scopedAllocations = isDeptHead
    ? data.allocations
        .filter(
          (a) =>
            a.status === "PUBLISHED" &&
            ((a.assignedUnitId && scope.activeUnitIds.includes(a.assignedUnitId)) ||
              a.sharedSlots.some((s) => scope.activeUnitIds.includes(s.unitId)))
        )
        .map((a) => ({
          ...a,
          preparedBy: null,
          validatedBy: null,
          sharedSlots: a.sharedSlots.filter((s) => scope.activeUnitIds.includes(s.unitId)),
        }))
    : data.allocations;

  return NextResponse.json(
    {
      ...data,
      semesters: isDeptHead ? data.semesters.filter((s) => s.status !== "DRAFT") : data.semesters,
      allocations: scopedAllocations,
      faculties,
      departments,
      rooms,
      canPrepareDraft:
        user.role === "FACULTY_ROOM_MANAGER" || user.role === "FACULTY",
      canPublish: user.role === "FACULTY",
    },
    { headers: PRIVATE_NO_STORE_HEADERS }
  );
}

const upsertSchema = z.object({
  semesterId: z.string().min(1),
  roomId: z.string().min(1),
  assignedUnitId: z.string().nullable(),
  isShared: z.boolean().default(false),
  sharedSlots: z
    .array(
      z.object({
        unitId: z.string().min(1),
        dayOfWeek: z.number().int().min(0).max(6),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        endTime: z.string().regex(/^\d{2}:\d{2}$/),
      })
    )
    .optional(),
  notes: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = upsertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid allocation payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const result = await upsertDraftAllocation(user, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }
  return NextResponse.json({ allocation: result.allocation });
}
