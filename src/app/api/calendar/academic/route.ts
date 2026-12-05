import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AcademicCalendarType } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { grantCalendarDerogation } from "@/lib/services/calendar";
import { emitPatrexEvent } from "@/lib/events";

import { PRIVATE_NO_STORE_HEADERS, resolveUserScope, scopedRoomWhere } from "@/lib/policy";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const scope = await resolveUserScope(user);
  const canViewDerogations =
    user.role === "FACULTY" || user.role === "FACULTY_ROOM_MANAGER" || user.role === "RECTORATE";
  const scopedFaculty = scope.facultyId;

  const [entries, derogations, ramadanSlots, faculties, buildings, rooms] = await Promise.all([
    prisma.academicCalendarEntry.findMany({
      orderBy: { startDate: "asc" },
    }),
    canViewDerogations
      ? prisma.calendarDerogation.findMany({
          where: user.role === "RECTORATE" ? {} : scopedFaculty ? { facultyId: scopedFaculty } : { id: "__none__" },
          include: {
            faculty: { select: { code: true, name: true } },
            building: { select: { code: true, name: true } },
            room: { select: { code: true, name: true } },
            grantedBy: { select: { fullName: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 40,
        })
      : Promise.resolve([]),
    prisma.ramadanTimetableSlot.findMany({
      where:
        user.role === "TEACHER" || user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR"
          ? { OR: [{ unitId: null }, { unitId: { in: scope.activeUnitIds } }] }
          : {},
      include: { unit: { select: { code: true, name: true } } },
      orderBy: { standardStart: "asc" },
    }),
    user.role === "RECTORATE"
      ? prisma.faculty.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: "asc" } })
      : scopedFaculty
        ? prisma.faculty.findMany({ where: { id: scopedFaculty }, select: { id: true, code: true, name: true } })
        : Promise.resolve([]),
    user.role === "STUDENT"
      ? Promise.resolve([])
      : prisma.building.findMany({
          where:
            user.role === "RECTORATE"
              ? { ownerScope: "RECTORATE" }
              : scopedFaculty
                ? { ownerScope: "FACULTY", facultyId: scopedFaculty }
                : { id: "__none__" },
          select: { id: true, code: true, name: true, facultyId: true },
          orderBy: { code: "asc" },
        }),
    user.role === "STUDENT"
      ? Promise.resolve([])
      : prisma.room.findMany({
          where: scopedRoomWhere(scope),
          select: { id: true, code: true, name: true, buildingId: true, facultyId: true },
          orderBy: { code: "asc" },
        }),
  ]);

  return NextResponse.json(
    {
      entries,
      derogations,
      ramadanSlots,
      faculties,
      buildings,
      rooms,
      canGrantDerogation: user.role === "FACULTY" && Boolean(scopedFaculty),
      canManageCalendar: user.role === "RECTORATE" || user.role === "FACULTY",
    },
    { headers: PRIVATE_NO_STORE_HEADERS }
  );
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("DEROGATION"),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    facultyId: z.string().optional(),
    buildingId: z.string().nullable().optional(),
    roomId: z.string().nullable().optional(),
    calendarEntryId: z.string().nullable().optional(),
    reason: z.string().min(3).max(300),
  }),
  z.object({
    action: z.literal("CALENDAR_ENTRY"),
    code: z.string().min(2).max(40),
    title: z.string().min(2).max(160),
    titleEn: z.string().min(2).max(160).optional(),
    titleAr: z.string().min(2).max(160).optional(),
    type: z.nativeEnum(AcademicCalendarType),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    facultyId: z.string().nullable().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid academic calendar payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (parsed.data.action === "DEROGATION") {
    const targetFacultyId = parsed.data.facultyId || user.facultyId || "";
    const result = await grantCalendarDerogation(user, {
      date: parsed.data.date,
      facultyId: targetFacultyId,
      buildingId: parsed.data.buildingId,
      roomId: parsed.data.roomId,
      calendarEntryId: parsed.data.calendarEntryId,
      reason: parsed.data.reason,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.message }, { status: result.status });
    }
    return NextResponse.json({ derogation: result.derogation }, { status: 201 });
  }

  if (user.role !== "RECTORATE" && user.role !== "FACULTY") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const entryInput = parsed.data;
  const facultyId =
    user.role === "FACULTY" ? user.facultyId || "__none__" : entryInput.facultyId ?? null;

  const entry = await prisma.$transaction(async (tx) => {
    const created = await tx.academicCalendarEntry.create({
      data: {
        code: entryInput.code.trim(),
        title: entryInput.title.trim(),
        titleEn: entryInput.titleEn?.trim() || entryInput.title.trim(),
        titleAr: entryInput.titleAr?.trim() || entryInput.title.trim(),
        type: entryInput.type,
        startDate: entryInput.startDate,
        endDate: entryInput.endDate,
        facultyId,
        sourceSystem: "PATREX",
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        action: "ACADEMIC_CALENDAR_ENTRY_CREATED",
        entityType: "AcademicCalendarEntry",
        entityId: created.id,
        details: { code: created.code, type: created.type, startDate: created.startDate, endDate: created.endDate },
      },
    });
    return created;
  });

  emitPatrexEvent({ type: "calendar.updated" });
  return NextResponse.json({ entry }, { status: 201 });
}
