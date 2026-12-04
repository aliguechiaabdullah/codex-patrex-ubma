import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import {
  listSemesterAllocations,
  upsertDraftAllocation,
} from "@/lib/services/allocations";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const semesterId = req.nextUrl.searchParams.get("semesterId") || undefined;
  const reqFacultyId = req.nextUrl.searchParams.get("facultyId") || undefined;

  const scopedFacultyId =
    user.role === "RECTORATE"
      ? reqFacultyId
      : user.facultyId || "__none__";

  const [data, faculties, departments, rooms] = await Promise.all([
    listSemesterAllocations({ semesterId, facultyId: scopedFacultyId }),
    prisma.faculty.findMany({ orderBy: { code: "asc" } }),
    prisma.organizationalUnit.findMany({
      where: {
        type: "DEPARTMENT",
        ...(scopedFacultyId ? { facultyId: scopedFacultyId } : {}),
      },
      orderBy: { code: "asc" },
    }),
    prisma.room.findMany({
      where: {
        ownerScope: "FACULTY",
        status: { not: "INACTIVE" },
        ...(scopedFacultyId ? { facultyId: scopedFacultyId } : {}),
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

  return NextResponse.json({
    ...data,
    faculties,
    departments,
    rooms,
    canPrepareDraft:
      user.role === "FACULTY_ROOM_MANAGER" || user.role === "FACULTY",
    canPublish: user.role === "FACULTY",
  });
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
