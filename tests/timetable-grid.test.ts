import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import type { SessionUser } from "../src/lib/permissions";
import { signSessionToken } from "../src/lib/auth";
import { addDaysToDateStr, getAlgiersDateParts, parseAlgiersDateTime } from "../src/lib/services/calendar";
import { createReservation } from "../src/lib/services/reservations";
import { upsertDraftAllocation } from "../src/lib/services/allocations";
import {
  formatDateDDMMYYYY,
  getTeachingSlots,
  getWeekdayIndexAlgiers,
} from "../src/lib/timetable-slots";
import { getTimetableGridConfig } from "../src/lib/services/timetable-slots";
import {
  listLegacyTimetableMismatches,
  reviewLegacyTimetableMismatch,
  scanLegacyTimetableMismatches,
} from "../src/lib/services/timetable-migration";
import { GET as calendarGet } from "../src/app/api/calendar/route";
import { GET as publicCalendarGet } from "../src/app/api/calendar/public/route";

let mockedCookie = "";
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "patrex_session" && mockedCookie ? { value: mockedCookie } : undefined,
    set: () => {},
    delete: () => {},
  }),
}));

const prisma = new PrismaClient();

async function loadUser(email: string): Promise<SessionUser> {
  const u = await prisma.user.findUniqueOrThrow({
    where: { email },
    include: { unit: { include: { faculty: true } } },
  });
  return {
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
  };
}

function nextWeekdayDateStr(targetDow: number, minDaysAhead = 10): string {
  const today = getAlgiersDateParts(new Date()).dateStr;
  for (let d = minDaysAhead; d <= minDaysAhead + 14; d++) {
    const candidate = addDaysToDateStr(today, d);
    const dow = getAlgiersDateParts(new Date(`${candidate}T12:00:00+01:00`)).dayOfWeek;
    if (dow === targetDow) return candidate;
  }
  return today;
}

describe("Fixed UBMA Timetable Grid, Break, Opening Hours, Dates & Legacy Migration", () => {
  let teacherInfo: SessionUser;
  let roomMgr: SessionUser;
  let facultyTec: SessionUser;
  let student: SessionUser;

  let tdRoom: { id: string; code: string; buildingId: string; facultyId: string | null; responsibleUnitId: string | null };
  let amphi1: { id: string; code: string; buildingId: string; facultyId: string | null };
  let semActive: { id: string; startDate: Date; endDate: Date };
  let semDraft: { id: string };
  let unitInfo: { id: string };

  const cleanupResIds: string[] = [];
  const cleanupMigIds: string[] = [];

  beforeAll(async () => {
    [teacherInfo, roomMgr, facultyTec, student] = await Promise.all([
      loadUser("teacher@patrex.local"),
      loadUser("room.mgr@patrex.local"),
      loadUser("faculty@patrex.local"),
      loadUser("student@patrex.local"),
    ]);
    tdRoom = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-09" } });
    amphi1 = await prisma.room.findUniqueOrThrow({ where: { code: "AMPHI-1" } });
    semActive = await prisma.academicSemester.findUniqueOrThrow({ where: { code: "2026-S1" } });
    semDraft = await prisma.academicSemester.findUniqueOrThrow({ where: { code: "2026-S2" } });
    unitInfo = await prisma.organizationalUnit.findUniqueOrThrow({ where: { code: "DEPT-INFO" } });
  });

  afterAll(async () => {
    for (const id of cleanupMigIds) {
      await prisma.timetableSlotMigrationItem.delete({ where: { id } }).catch(() => {});
    }
    for (const id of cleanupResIds) {
      await prisma.reservation.delete({ where: { id } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it("1. Shared DB config defines exact 6 teaching slots + 12:30-13:00 break ending at 17:30, and allows zero-gap consecutive classes", async () => {
    const cfg = await getTimetableGridConfig();
    const teaching = getTeachingSlots(cfg.slots);
    expect(teaching.map((s) => `${s.startTime}-${s.endTime}`)).toEqual([
      "08:00-09:30",
      "09:30-11:00",
      "11:00-12:30",
      "13:00-14:30",
      "14:30-16:00",
      "16:00-17:30",
    ]);
    expect(cfg.breakSlots.map((b) => `${b.startTime}-${b.endTime}`)).toEqual(["12:30-13:00"]);
    expect(cfg.endBoundary).toBe("17:30");

    // Back-to-back consecutive classes (08:00-09:30 & 09:30-11:00 & ending at 17:30 16:00-17:30)
    const sun = nextWeekdayDateStr(0, 14);
    const s1 = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(sun, "08:00"),
      endTime: parseAlgiersDateTime(sun, "09:30"),
      purpose: "Cours Algorithmique Slot 1",
      usageType: "REGULAR_CLASS",
      headcount: 25,
      requiredEquipment: [],
    });
    expect(s1.ok).toBe(true);
    const s1Id = (s1.data!.reservation as { id: string }).id;
    cleanupResIds.push(s1Id);

    const s2 = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(sun, "09:30"),
      endTime: parseAlgiersDateTime(sun, "11:00"),
      purpose: "Cours Base de Données Slot 2 (consécutif)",
      usageType: "REGULAR_CLASS",
      headcount: 25,
      requiredEquipment: [],
    });
    expect(s2.ok).toBe(true);
    const s2Id = (s2.data!.reservation as { id: string }).id;
    cleanupResIds.push(s2Id);

    // Session ending exactly at 17:30 (16:00-17:30) succeeds
    const s6 = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(sun, "16:00"),
      endTime: parseAlgiersDateTime(sun, "17:30"),
      purpose: "Cours Fin de Journée 17:30",
      usageType: "REGULAR_CLASS",
      headcount: 25,
      requiredEquipment: [],
    });
    expect(s6.ok).toBe(true);
    const s6Id = (s6.data!.reservation as { id: string }).id;
    cleanupResIds.push(s6Id);

    // Conflict rule RG-08 still works against confirmed 09:30-11:00
    await prisma.reservation.update({ where: { id: s2Id }, data: { status: "CONFIRMED" } });
    const conflictTry = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(sun, "09:30"),
      endTime: parseAlgiersDateTime(sun, "11:00"),
      purpose: "Doublon conflit Slot 2",
      usageType: "REGULAR_CLASS",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(conflictTry.ok).toBe(false);
    expect(conflictTry.status).toBe(409);
    expect(conflictTry.code).toBe("OVERLAP_CONFLICT");
    expect(conflictTry.conflictingReservation?.id).toBe(s2Id);
  });

  it("2. Blocks break overlaps & off-grid classes (including 17:30 start), preserves non-academic bookings, and respects building opening hours", async () => {
    const mon = nextWeekdayDateStr(1, 15);

    // Inside break 12:30-13:00 -> RG-TIMETABLE-BREAK
    const inBreak = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(mon, "12:30"),
      endTime: parseAlgiersDateTime(mon, "13:00"),
      purpose: "Cours pendant pause",
      usageType: "REGULAR_CLASS",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(inBreak.ok).toBe(false);
    expect(inBreak.ruleId).toBe("RG-TIMETABLE-BREAK");
    expect(inBreak.message).toContain("RG-TIMETABLE-BREAK");

    // Overlapping break 12:00-13:30 -> RG-TIMETABLE-BREAK
    const overlapBreak = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(mon, "12:00"),
      endTime: parseAlgiersDateTime(mon, "13:30"),
      purpose: "Cours chevauchant pause",
      usageType: "REGULAR_CLASS",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(overlapBreak.ok).toBe(false);
    expect(overlapBreak.ruleId).toBe("RG-TIMETABLE-BREAK");

    // Old gap slot 09:45-11:15 -> RG-TIMETABLE-GRID
    const oldGap = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(mon, "09:45"),
      endTime: parseAlgiersDateTime(mon, "11:15"),
      purpose: "Ancien créneau 09:45-11:15",
      usageType: "REGULAR_CLASS",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(oldGap.ok).toBe(false);
    expect(oldGap.ruleId).toBe("RG-TIMETABLE-GRID");

    // Session starting at 17:30 (17:30-18:30 within building opening 07:30-18:30) -> rejected RG-TIMETABLE-GRID
    const startAt1730 = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(mon, "17:30"),
      endTime: parseAlgiersDateTime(mon, "18:30"),
      purpose: "Cours commençant à 17:30",
      usageType: "REGULAR_CLASS",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(startAt1730.ok).toBe(false);
    expect(startAt1730.ruleId).toBe("RG-TIMETABLE-GRID");

    // Session 17:30-19:00 -> exceeds building closing 18:30 -> RG-05
    const pastClosing = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(mon, "17:30"),
      endTime: parseAlgiersDateTime(mon, "19:00"),
      purpose: "Cours au-delà fermeture bâtiment",
      usageType: "REGULAR_CLASS",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(pastClosing.ok).toBe(false);
    expect(pastClosing.ruleId).toBe("RG-05");

    // Non-academic booking (MEETING) during 12:30-14:00 is NOT blocked by academic timetable break rule!
    const nonAcademic = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(mon, "12:30"),
      endTime: parseAlgiersDateTime(mon, "14:00"),
      purpose: "Réunion pédagogique midi",
      usageType: "MEETING",
      headcount: 10,
      requiredEquipment: [],
    });
    expect(nonAcademic.ok).toBe(true);
    cleanupResIds.push((nonAcademic.data!.reservation as { id: string }).id);

    // Building custom early closing (16:00 on Tue) blocks 16:00-17:30 with RG-05
    const tue = nextWeekdayDateStr(2, 16);
    const monSched = await prisma.buildingOpeningSchedule.findUnique({
      where: { buildingId_dayOfWeek: { buildingId: tdRoom.buildingId, dayOfWeek: 2 } },
    });
    await prisma.buildingOpeningSchedule.upsert({
      where: { buildingId_dayOfWeek: { buildingId: tdRoom.buildingId, dayOfWeek: 2 } },
      update: { closeTime: "16:00" },
      create: { buildingId: tdRoom.buildingId, dayOfWeek: 2, openTime: "07:30", closeTime: "16:00", isClosed: false },
    });
    try {
      const earlyCloseTry = await createReservation(teacherInfo, {
        roomId: tdRoom.id,
        startTime: parseAlgiersDateTime(tue, "16:00"),
        endTime: parseAlgiersDateTime(tue, "17:30"),
        purpose: "Cours au-delà fermeture 16:00",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        requiredEquipment: [],
      });
      expect(earlyCloseTry.ok).toBe(false);
      expect(earlyCloseTry.ruleId).toBe("RG-05");
    } finally {
      if (monSched) {
        await prisma.buildingOpeningSchedule.update({
          where: { id: monSched.id },
          data: { closeTime: monSched.closeTime },
        });
      }
    }

    // Timetable assignment permission & break/hours enforcement (upsertDraftAllocation)
    const stuEdit = await upsertDraftAllocation(student, {
      semesterId: semDraft.id,
      roomId: amphi1.id,
      assignedUnitId: null,
      isShared: true,
      sharedSlots: [{ unitId: unitInfo.id, dayOfWeek: 0, startTime: "08:00", endTime: "09:30" }],
    });
    expect(stuEdit.ok).toBe(false);
    expect(stuEdit.status).toBe(403);

    const draftBreakTry = await upsertDraftAllocation(roomMgr, {
      semesterId: semDraft.id,
      roomId: amphi1.id,
      assignedUnitId: null,
      isShared: true,
      sharedSlots: [{ unitId: unitInfo.id, dayOfWeek: 0, startTime: "11:00", endTime: "14:00" }],
    });
    expect(draftBreakTry.ok).toBe(false);
    expect(draftBreakTry.message).toContain("RG-TIMETABLE-BREAK");
  });

  it("3. Verifies 2026 weekday/dd-mm-yyyy date accuracy, Africa/Algiers timezone, semester boundaries, and reversible legacy slot migration", async () => {
    // Saturday Dec 5, 2026 MUST be Saturday (dayOfWeek = 6) & dd/mm/yyyy = 05/12/2026
    expect(getWeekdayIndexAlgiers("2026-12-05")).toBe(6);
    expect(formatDateDDMMYYYY("2026-12-05")).toBe("05/12/2026");

    // Calendar API: out-of-semester query omits REGULAR_CLASS sessions while keeping activeSemester metadata
    mockedCookie = signSessionToken(facultyTec.id);
    const farFutureFrom = new Date("2028-05-07T00:00:00+01:00").toISOString();
    const farFutureTo = new Date("2028-05-14T00:00:00+01:00").toISOString();
    const outCalRes = await calendarGet(
      new NextRequest(
        `http://localhost/api/calendar?from=${encodeURIComponent(farFutureFrom)}&to=${encodeURIComponent(farFutureTo)}&semesterId=${semActive.id}`
      )
    );
    expect(outCalRes.status).toBe(200);
    const outCalJson = await outCalRes.json();
    expect(outCalJson.timetableSlots).toHaveLength(7);
    expect(
      (outCalJson.events as Array<{ usageType: string }>).some((e) => e.usageType === "REGULAR_CLASS")
    ).toBe(false);

    const pubCalRes = await publicCalendarGet(
      new NextRequest(
        `http://localhost/api/calendar/public?from=${encodeURIComponent(farFutureFrom)}&to=${encodeURIComponent(farFutureTo)}&semesterId=${semActive.id}`
      )
    );
    expect(pubCalRes.status).toBe(200);
    const pubCalJson = await pubCalRes.json();
    expect(pubCalJson.timetableSlots).toHaveLength(7);

    // Reversible legacy slot migration test:
    const legDate = nextWeekdayDateStr(3, 18);
    const legacyRes = await prisma.reservation.create({
      data: {
        referenceCode: `LEG-NAV-${Date.now()}`,
        roomId: tdRoom.id,
        requesterId: teacherInfo.id,
        startTime: parseAlgiersDateTime(legDate, "09:45"),
        endTime: parseAlgiersDateTime(legDate, "11:15"),
        purpose: "Ancienne séance 09:45-11:15 à revoir",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        status: "CONFIRMED",
      },
    });
    cleanupResIds.push(legacyRes.id);

    await scanLegacyTimetableMismatches();
    const listRes = await listLegacyTimetableMismatches(facultyTec);
    expect(listRes.ok).toBe(true);
    const flagged = listRes.items!.find((i) => i.entityId === legacyRes.id);
    expect(flagged).toBeDefined();
    cleanupMigIds.push(flagged!.id);
    expect(flagged!.status).toBe("PENDING_REVIEW");
    expect(flagged!.originalStartTime).toBe("09:45");
    expect(flagged!.originalEndTime).toBe("11:15");

    // Unauthorized role (student / teacher) cannot review migration
    const unauthTry = await reviewLegacyTimetableMismatch(student, {
      itemId: flagged!.id,
      action: "REMAP",
      targetStartTime: "09:30",
      targetEndTime: "11:00",
    });
    expect(unauthTry.ok).toBe(false);
    expect(unauthTry.status).toBe(403);

    // Authorized Faculty N2 remaps to 09:30-11:00
    const remapRes = await reviewLegacyTimetableMismatch(facultyTec, {
      itemId: flagged!.id,
      action: "REMAP",
      targetStartTime: "09:30",
      targetEndTime: "11:00",
    });
    expect(remapRes.ok).toBe(true);
    const afterRemap = await prisma.reservation.findUniqueOrThrow({ where: { id: legacyRes.id } });
    expect(getAlgiersDateParts(afterRemap.startTime).timeStr).toBe("09:30");
    expect(getAlgiersDateParts(afterRemap.endTime).timeStr).toBe("11:00");

    // Revert back to original 09:45-11:15 cleanly
    const revertRes = await reviewLegacyTimetableMismatch(facultyTec, {
      itemId: flagged!.id,
      action: "REVERT",
    });
    expect(revertRes.ok).toBe(true);
    const afterRevert = await prisma.reservation.findUniqueOrThrow({ where: { id: legacyRes.id } });
    expect(getAlgiersDateParts(afterRevert.startTime).timeStr).toBe("09:45");
    expect(getAlgiersDateParts(afterRevert.endTime).timeStr).toBe("11:15");
  });
});
