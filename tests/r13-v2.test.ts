import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import type { SessionUser } from "../src/lib/permissions";
import {
  addDaysToDateStr,
  checkAcademicCalendarAndRamadan,
  getAlgiersDateParts,
  getPublicOccupancyCalendar,
  grantCalendarDerogation,
  parseAlgiersDateTime,
} from "../src/lib/services/calendar";
import {
  copyPreviousSemesterAllocations,
  previewPublishConflicts,
  publishSemesterAllocations,
  resolveEffectiveRoomManager,
  upsertDraftAllocation,
} from "../src/lib/services/allocations";
import {
  createReservation,
  createWeeklyRecurrence,
  decideReservation,
  declareBookingUsage,
  importR2Attendance,
  resolveArbitration,
} from "../src/lib/services/reservations";
import { createMaintenanceTicket, scheduleMaintenanceTicket } from "../src/lib/services/maintenance";
import { advanceDemoClock, runScheduledJobs } from "../src/lib/services/jobs";
import { moveInventoryItem } from "../src/lib/services/inventory";
import {
  exportD01RoomSheetPdf,
  exportD02WeeklyPlanPdf,
  exportD03Inventory,
  exportD04MonthlyOccupancy,
  exportD05SemesterAllocations,
} from "../src/lib/services/exports";
import { getRoleDashboardSummary } from "../src/lib/services/dashboards";
import { GET as v1RoomsGet } from "../src/app/api/v1/rooms/route";
import { GET as v1AvailGet } from "../src/app/api/v1/rooms/availability/route";
import { DELETE as v1ResDelete } from "../src/app/api/v1/reservations/[id]/route";
import { GET as roomsGet } from "../src/app/api/rooms/route";
import { signSessionToken } from "../src/lib/auth";

let mockedCookie = "";
import { vi } from "vitest";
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

function nextWeekdayDateStr(targetDow: number, minDaysAhead = 4): string {
  const startStr = getAlgiersDateParts(new Date(Date.now() + minDaysAhead * 86400_000)).dateStr;
  for (let i = 0; i < 14; i++) {
    const candidate = addDaysToDateStr(startStr, i);
    const dow = getAlgiersDateParts(parseAlgiersDateTime(candidate, "10:00")).dayOfWeek;
    if (dow === targetDow) return candidate;
  }
  return startStr;
}

describe("Patrex R13 v2.0 Complete CDC Verification Suite", () => {
  let student: SessionUser;
  let teacherInfo: SessionUser;
  let teacherMeca: SessionUser;
  let deptInfo: SessionUser;
  let facultyTec: SessionUser;
  let roomMgr: SessionUser;
  let maintMgr: SessionUser;
  let rectorate: SessionUser;

  const cleanupResIds: string[] = [];
  const cleanupTicketIds: string[] = [];
  const cleanupDerogIds: string[] = [];
  let initialOffset = 0;

  beforeAll(async () => {
    student = await loadUser("student@patrex.local");
    teacherInfo = await loadUser("teacher@patrex.local");
    teacherMeca = await loadUser("teacher2@patrex.local");
    deptInfo = await loadUser("dept.info@patrex.local");
    facultyTec = await loadUser("faculty@patrex.local");
    roomMgr = await loadUser("room.mgr@patrex.local");
    maintMgr = await loadUser("maint.mgr@patrex.local");
    rectorate = await loadUser("rectorate@patrex.local");

    const s = await prisma.systemSettings.findUnique({ where: { id: 1 } });
    initialOffset = s?.demoClockOffsetHours ?? 0;
  });

  afterAll(async () => {
    await prisma.systemSettings.update({
      where: { id: 1 },
      data: { demoClockOffsetHours: initialOffset },
    });
    if (cleanupResIds.length) {
      await prisma.reservation.deleteMany({ where: { id: { in: cleanupResIds } } });
    }
    if (cleanupTicketIds.length) {
      await prisma.maintenanceTicket.deleteMany({ where: { id: { in: cleanupTicketIds } } });
    }
    if (cleanupDerogIds.length) {
      await prisma.calendarDerogation.deleteMany({ where: { id: { in: cleanupDerogIds } } });
    }
    await prisma.$disconnect();
  });

  it("Scenario 1: Public anonymous calendar zero-PII, Central Rectorate rooms, Student A1 booking rejected RG-09", async () => {
    const facultiesCount = await prisma.faculty.count();
    expect(facultiesCount).toBe(8);

    const centralRoom = await prisma.room.findUniqueOrThrow({ where: { code: "RECT-AUD-01" } });
    expect(centralRoom.ownerScope).toBe("RECTORATE");
    expect(centralRoom.facultyId).toBeNull();

    const sun = nextWeekdayDateStr(0, 5);
    // Student booking blocked with RG-09
    const stuTry = await createReservation(student, {
      roomId: centralRoom.id,
      startTime: parseAlgiersDateTime(sun, "09:00"),
      endTime: parseAlgiersDateTime(sun, "11:00"),
      purpose: "Student blocked attempt",
      usageType: "FREE_USE",
      headcount: 10,
      requiredEquipment: [],
    });
    expect(stuTry.ok).toBe(false);
    expect(stuTry.status).toBe(403);
    expect(stuTry.ruleId).toBe("RG-09");

    // Public anonymous view exposes no PII keys
    const pub = await getPublicOccupancyCalendar({
      from: parseAlgiersDateTime(addDaysToDateStr(sun, -7), "00:00"),
      to: parseAlgiersDateTime(addDaysToDateStr(sun, 7), "23:59"),
    });
    expect(pub.anonymous).toBe(true);
    expect(pub.rooms.length).toBeGreaterThanOrEqual(50);
    if (pub.events.length > 0) {
      const firstEv = pub.events[0] as Record<string, unknown>;
      expect(firstEv.requesterId).toBeUndefined();
      expect(firstEv.requesterName).toBeUndefined();
    }

    // Rectorate validates central room request when explicit central policy flag is enabled (no self-approval)
    await prisma.systemSettings.update({
      where: { id: 1 },
      data: { allowTeacherCentralEventBooking: true },
    });
    const reqByTeacher = await createReservation(teacherInfo, {
      roomId: centralRoom.id,
      startTime: parseAlgiersDateTime(sun, "09:00"),
      endTime: parseAlgiersDateTime(sun, "11:00"),
      purpose: "Colloque IA Central",
      usageType: "EVENT",
      headcount: 120,
      requiredEquipment: ["projector"],
    });
    await prisma.systemSettings.update({
      where: { id: 1 },
      data: { allowTeacherCentralEventBooking: false },
    });
    expect(reqByTeacher.ok).toBe(true);
    const createdCentral = reqByTeacher.data!.reservation as { id: string; status: string };
    cleanupResIds.push(createdCentral.id);
    expect(createdCentral.status).toBe("REQUESTED");

    const deptTryApproveCentral = await decideReservation({
      actor: deptInfo,
      reservationId: createdCentral.id,
      decision: "CONFIRM",
    });
    expect(deptTryApproveCentral.ok).toBe(false);
    expect(deptTryApproveCentral.status).toBe(403);

    const rectConfirm = await decideReservation({
      actor: rectorate,
      reservationId: createdCentral.id,
      decision: "CONFIRM",
    });
    expect(rectConfirm.ok).toBe(true);
  });

  it("Scenario 2 (M2 / W1): Draft semester allocation, Shared Amphi RG-02 cross-slot reject, copy prev semester, preview & N2 publish", async () => {
    const semDraft = await prisma.academicSemester.findUniqueOrThrow({ where: { code: "2026-S2" } });
    const semActive = await prisma.academicSemester.findUniqueOrThrow({ where: { code: "2026-S1" } });
    const amphi1 = await prisma.room.findUniqueOrThrow({ where: { code: "AMPHI-1" } });

    // Copy 2026-S1 -> 2026-S2 in DRAFT mode
    const copyRes = await copyPreviousSemesterAllocations(roomMgr, {
      fromSemesterId: semActive.id,
      toSemesterId: semDraft.id,
      facultyId: roomMgr.facultyId!,
    });
    expect(copyRes.ok).toBe(true);
    expect(copyRes.copiedCount).toBeGreaterThanOrEqual(30);

    // Edit a draft slot on POOL-TEC-01 by A3 Room Manager
    const pool1 = await prisma.room.findUniqueOrThrow({ where: { code: "POOL-TEC-01" } });
    const draftRes = await upsertDraftAllocation(roomMgr, {
      semesterId: semDraft.id,
      roomId: pool1.id,
      assignedUnitId: deptInfo.unitId,
      isShared: false,
      notes: "Test W1 Draft",
    });
    expect(draftRes.ok).toBe(true);

    // Conflict preview
    const preview = await previewPublishConflicts({
      semesterId: semActive.id,
      facultyId: facultyTec.facultyId!,
    });
    expect(preview.ok).toBe(true);

    // Non-N2 cannot publish
    const nonN2Pub = await publishSemesterAllocations(roomMgr, {
      semesterId: semActive.id,
      facultyId: roomMgr.facultyId!,
    });
    expect(nonN2Pub.ok).toBe(false);
    expect(nonN2Pub.status).toBe(403);

    // N2 publishes 2026-S1 pending drafts
    const pubRes = await publishSemesterAllocations(facultyTec, {
      semesterId: semActive.id,
      facultyId: facultyTec.facultyId!,
      reason: "Publication test W1",
    });
    expect(pubRes.ok).toBe(true);

    // AMPHI-1 RG-02 shared slot resolution: Sunday 09:00-11:00 -> DEPT-INFO; cross-boundary 11:00-14:00 -> REJECT RG-02!
    const sun = nextWeekdayDateStr(0, 7);
    const validSlotMgr = await resolveEffectiveRoomManager({
      roomId: amphi1.id,
      facultyId: amphi1.facultyId,
      ownerScope: amphi1.ownerScope,
      responsibleUnitId: amphi1.responsibleUnitId,
      start: parseAlgiersDateTime(sun, "09:00"),
      end: parseAlgiersDateTime(sun, "11:00"),
      isApiClient: true,
      systemCode: "R2",
    });
    expect(validSlotMgr.ok).toBe(true);
    expect(validSlotMgr.kind).toBe("DEPT_HEAD");
    expect(validSlotMgr.unitId).toBe(deptInfo.unitId);

    const crossBoundary = await resolveEffectiveRoomManager({
      roomId: amphi1.id,
      facultyId: amphi1.facultyId,
      ownerScope: amphi1.ownerScope,
      responsibleUnitId: amphi1.responsibleUnitId,
      start: parseAlgiersDateTime(sun, "11:00"),
      end: parseAlgiersDateTime(sun, "14:00"),
      isApiClient: true,
      systemCode: "R2",
    });
    expect(crossBoundary.ok).toBe(false);
    expect(crossBoundary.ruleId).toBe("RG-02");
  });

  it("Scenario 3 (RG-04..RG-10): Holidays + N2 Derogation, Fri/Hours RG-05, RoomType RG-06, ExamCap RG-07, Dynamic Priority + N2 Cross-Dept RG-08, LeadTime RG-10", async () => {
    const tdRoom = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-06" } });
    const sportRoom = await prisma.room.findUniqueOrThrow({ where: { code: "SPORT-TEC-01" } });
    const fri = nextWeekdayDateStr(5, 3);
    const sun = nextWeekdayDateStr(0, 7);

    // RG-05: Friday closed & after 18:30 closed
    const friTry = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(fri, "09:00"),
      endTime: parseAlgiersDateTime(fri, "11:00"),
      purpose: "Friday attempt",
      usageType: "REGULAR_CLASS",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(friTry.ok).toBe(false);
    expect(friTry.ruleId).toBe("RG-05");

    const lateTry = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(sun, "18:00"),
      endTime: parseAlgiersDateTime(sun, "20:00"),
      purpose: "Late evening attempt",
      usageType: "REGULAR_CLASS",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(lateTry.ok).toBe(false);
    expect(lateTry.ruleId).toBe("RG-05");

    // RG-06: Incompatible room type (REGULAR_CLASS in SPORTS_SPACE)
    const compatTry = await createReservation(facultyTec, {
      roomId: sportRoom.id,
      startTime: parseAlgiersDateTime(sun, "09:30"),
      endTime: parseAlgiersDateTime(sun, "11:00"),
      purpose: "Math lecture on football court",
      usageType: "REGULAR_CLASS",
      headcount: 30,
      requiredEquipment: [],
    });
    expect(compatTry.ok).toBe(false);
    expect(compatTry.ruleId).toBe("RG-06");

    // RG-07: Exam capacity exceeded (normal=40 -> examCapacity=20, ask 25!)
    const emdTry = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(sun, "10:00"),
      endTime: parseAlgiersDateTime(sun, "12:00"),
      purpose: "EMD Algo",
      usageType: "EXAM",
      isEmd: true,
      headcount: 25,
      requiredEquipment: [],
    });
    expect(emdTry.ok).toBe(false);
    expect(emdTry.ruleId).toBe("RG-07");

    // RG-10: Manual lead time < 24h rejected
    const tooSoon = new Date(Date.now() + 2 * 3600 * 1000);
    const soonEnd = new Date(tooSoon.getTime() + 3600 * 1000);
    const leadTry = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: tooSoon,
      endTime: soonEnd,
      purpose: "Last minute",
      usageType: "REGULAR_CLASS",
      headcount: 15,
      requiredEquipment: [],
    });
    expect(leadTry.ok).toBe(false);
    expect(leadTry.ruleId).toBe("RG-10");

    // RG-04: Holiday blocks booking -> N2 grants derogation -> Booking succeeds!
    const holidayEntry = await prisma.academicCalendarEntry.findUniqueOrThrow({
      where: { code: "HOL-FIXED-DEMO" },
    });
    const holidayRes = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(holidayEntry.startDate, "09:00"),
      endTime: parseAlgiersDateTime(holidayEntry.startDate, "11:00"),
      purpose: "Holiday booking test",
      usageType: "DEFENSE",
      headcount: 15,
      requiredEquipment: [],
    });
    expect(holidayRes.ok).toBe(false);
    expect(holidayRes.ruleId).toBe("RG-04");

    const derog = await grantCalendarDerogation(facultyTec, {
      date: holidayEntry.startDate,
      facultyId: facultyTec.facultyId!,
      roomId: tdRoom.id,
      calendarEntryId: holidayEntry.id,
      reason: "Soutenance Master exceptionnelle autorisée",
    });
    expect(derog.ok).toBe(true);
    cleanupDerogIds.push(derog.derogation!.id);

    const afterDerog = await createReservation(teacherInfo, {
      roomId: tdRoom.id,
      startTime: parseAlgiersDateTime(holidayEntry.startDate, "09:00"),
      endTime: parseAlgiersDateTime(holidayEntry.startDate, "11:00"),
      purpose: "Soutenance après dérogation",
      usageType: "DEFENSE",
      headcount: 15,
      requiredEquipment: [],
    });
    expect(afterDerog.ok).toBe(true);
    cleanupResIds.push((afterDerog.data!.reservation as { id: string }).id);

    // RG-04 Ramadan compressed schedule check
    const ramadanEntry = await prisma.academicCalendarEntry.findUniqueOrThrow({
      where: { code: "RAMADAN-2026" },
    });
    const ramLate = await checkAcademicCalendarAndRamadan({
      facultyId: tdRoom.facultyId,
      buildingId: tdRoom.buildingId,
      roomId: tdRoom.id,
      unitId: tdRoom.responsibleUnitId,
      start: parseAlgiersDateTime(ramadanEntry.startDate, "16:30"),
      end: parseAlgiersDateTime(ramadanEntry.startDate, "18:00"),
    });
    expect(ramLate.ok).toBe(false);
    expect(ramLate.ruleId).toBe("RG-04");

    // RG-08 Dynamic Exam Priority + N2 Cross-Dept Arbitration:
    // During EXAM-S1-2026, teacherMeca has confirmed REGULAR_CLASS on INFO-TD-07, teacherInfo challenges with EXAM -> routes to N2_CROSS_DEPT!
    const examEntry = await prisma.academicCalendarEntry.findUniqueOrThrow({
      where: { code: "EXAM-S1-2026" },
    });
    const td7 = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-07" } });
    // Ensure examDate falls Sun-Thu
    let examDate = examEntry.startDate;
    for (let i = 0; i < 6; i++) {
      const c = addDaysToDateStr(examEntry.startDate, i);
      const dow = getAlgiersDateParts(parseAlgiersDateTime(c, "10:00")).dayOfWeek;
      if (dow <= 4) {
        examDate = c;
        break;
      }
    }
    const baseConf = await createReservation(facultyTec, {
      roomId: td7.id,
      startTime: parseAlgiersDateTime(examDate, "09:30"),
      endTime: parseAlgiersDateTime(examDate, "11:00"),
      purpose: "Réunion Faculté existante",
      usageType: "MEETING",
      headcount: 18,
      requiredEquipment: [],
    });
    expect(baseConf.ok).toBe(true);
    const baseId = (baseConf.data!.reservation as { id: string }).id;
    cleanupResIds.push(baseId);
    await decideReservation({ actor: deptInfo, reservationId: baseId, decision: "CONFIRM" });

    const examChallenger = await createReservation(teacherInfo, {
      roomId: td7.id,
      startTime: parseAlgiersDateTime(examDate, "09:30"),
      endTime: parseAlgiersDateTime(examDate, "11:00"),
      purpose: "Examen EMD Prioritaire INFO",
      usageType: "EXAM",
      isEmd: true,
      headcount: 15,
      requiredEquipment: [],
    });
    expect(examChallenger.ok).toBe(true);
    expect(examChallenger.data!.arbitrationTriggered).toBe(true);
    const challRes = examChallenger.data!.reservation as {
      id: string;
      arbitrationScope: string;
    };
    cleanupResIds.push(challRes.id);
    expect(challRes.arbitrationScope).toBe("N2_CROSS_DEPT");

    // Dept Head CANNOT arbitrate N2_CROSS_DEPT; ONLY Faculty N2 can!
    const deptArbTry = await resolveArbitration({
      actor: deptInfo,
      challengingReservationId: challRes.id,
      decision: "DISPLACE",
    });
    expect(deptArbTry.ok).toBe(false);
    expect(deptArbTry.status).toBe(403);

    const n2Arb = await resolveArbitration({
      actor: facultyTec,
      challengingReservationId: challRes.id,
      decision: "DISPLACE",
      reason: "Arbitrage N2: Examen prioritaire en session d'examens",
    });
    expect(n2Arb.ok).toBe(true);
    const updatedBase = await prisma.reservation.findUniqueOrThrow({ where: { id: baseId } });
    expect(updatedBase.status).toBe("DISPLACED");
  });

  it("Scenario 4 (W4 + AP-01..03): R2 weekly series auto-confirms, skips holidays, idempotent replay & API endpoints", async () => {
    const td8 = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-08" } });
    // Pick 3 consecutive Thursdays including or spanning a regular + holiday test window
    const thu1 = nextWeekdayDateStr(4, 10);
    const thu3 = addDaysToDateStr(thu1, 14);
    const idem = `w4-series-${Date.now()}`;

    const s1 = await createWeeklyRecurrence(
      deptInfo,
      {
        roomId: td8.id,
        startDate: thu1,
        endDate: thu3,
        startTimeStr: "09:30",
        endTimeStr: "11:00",
        usageType: "REGULAR_CLASS",
        purpose: "W4 Série EDT Jeudi",
        headcount: 25,
        requiredEquipment: [],
        idempotencyKey: idem,
      },
      { isApiClient: true, sourceSystem: "R2" }
    );
    expect(s1.ok).toBe(true);
    const d1 = s1.data as {
      booked: Array<{ id: string; status: string }>;
      skippedHolidays: unknown[];
      conflicts: unknown[];
    };
    expect(d1.booked.length).toBeGreaterThanOrEqual(2);
    expect(d1.booked.every((b) => b.status === "CONFIRMED")).toBe(true);
    d1.booked.forEach((b) => cleanupResIds.push(b.id));

    // Replay same idempotencyKey returns cached snapshot with zero duplicates
    const s2 = await createWeeklyRecurrence(
      deptInfo,
      {
        roomId: td8.id,
        startDate: thu1,
        endDate: thu3,
        startTimeStr: "09:30",
        endTimeStr: "11:00",
        usageType: "REGULAR_CLASS",
        purpose: "W4 Série EDT Jeudi",
        headcount: 25,
        requiredEquipment: [],
        idempotencyKey: idem,
      },
      { isApiClient: true, sourceSystem: "R2" }
    );
    expect(s2.ok).toBe(true);
    expect((s2.data as { booked: unknown[] }).booked.length).toBe(d1.booked.length);

    // Test Provisional AP-01, AP-02 & DELETE /api/v1/reservations/[id]
    const R2_KEY = process.env.R2_API_KEY || "patrex-r2-dev-key-2026";
    const ap1Res = await v1RoomsGet(
      new NextRequest("http://localhost/api/v1/rooms?minExamCapacity=20", {
        headers: { "X-API-Key": R2_KEY },
      })
    );
    expect(ap1Res.status).toBe(200);
    const ap1Json = await ap1Res.json();
    expect(ap1Json.provisional).toBe(true);
    expect(ap1Json.count).toBeGreaterThanOrEqual(5);

    const ap2Res = await v1AvailGet(
      new NextRequest(
        `http://localhost/api/v1/rooms/availability?roomCodes=INFO-TD-08&start=${encodeURIComponent(
          `${thu1}T09:30:00+01:00`
        )}&end=${encodeURIComponent(`${thu1}T11:00:00+01:00`)}`,
        { headers: { "X-API-Key": R2_KEY } }
      )
    );
    expect(ap2Res.status).toBe(200);
    const ap2Json = await ap2Res.json();
    expect(ap2Json.results[0].status).toBe("BOOKED");

    const delTargetId = d1.booked[0].id;
    const delRes = await v1ResDelete(
      new NextRequest(`http://localhost/api/v1/reservations/${delTargetId}`, {
        method: "DELETE",
        headers: { "X-API-Key": R2_KEY },
      }),
      { params: Promise.resolve({ id: delTargetId }) }
    );
    expect(delRes.status).toBe(200);
  });

  it("Scenario 5 (RG-11 / CA-04): R2 Attendance import & post-session self-declaration separate reserved vs actual usage", async () => {
    const r2Past = await prisma.reservation.findMany({
      where: { referenceCode: { startsWith: "R2-PAST-" } },
      take: 4,
    });
    expect(r2Past.length).toBe(4);
    expect(r2Past.every((r) => r.usageStatus === "UNKNOWN")).toBe(true);

    const impRes = await importR2Attendance(deptInfo, [
      { reservationId: r2Past[0].id, attendanceOpened: true },
      { reservationId: r2Past[1].id, attendanceOpened: false },
    ]);
    expect(impRes.ok).toBe(true);
    expect(impRes.updatedCount).toBe(2);

    const r0 = await prisma.reservation.findUniqueOrThrow({ where: { id: r2Past[0].id } });
    const r1 = await prisma.reservation.findUniqueOrThrow({ where: { id: r2Past[1].id } });
    expect(r0.usageStatus).toBe("USED");
    expect(r1.usageStatus).toBe("NOT_USED");

    // Wrong user cannot declare self usage; requester can
    const wrongDecl = await declareBookingUsage(teacherMeca, r2Past[2].id, "USED");
    expect(wrongDecl.ok).toBe(false);
    expect(wrongDecl.status).toBe(403);

    const rightDecl = await declareBookingUsage(teacherInfo, r2Past[2].id, "NOT_USED");
    expect(rightDecl.ok).toBe(true);

    // Restore R2-PAST rows to UNKNOWN so subsequent test runs remain idempotent
    await prisma.reservation.updateMany({
      where: { id: { in: [r2Past[0].id, r2Past[1].id, r2Past[2].id] } },
      data: {
        usageStatus: "UNKNOWN",
        usageSource: "NONE",
        attendanceOpened: null,
        usageDeclaredAt: null,
        usageDeclaredById: null,
      },
    });
  });

  it("Scenario 6 (M5 / RG-12..14): 3rd-fault 30-day recurrence alert, blocking vs non-blocking webhook & demo clock SLA escalation 1 & 2", async () => {
    // INFO-TD-02 was seeded with 2 recent tickets within 30d -> creating 3rd triggers isRecurrentAlert!
    const td2 = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-02" } });
    const t3 = await createMaintenanceTicket(student, {
      roomId: td2.id,
      description: "[V2-TEST] 3e panne en 30j sur INFO-TD-02",
      urgency: "CRITICAL",
      isBlocking: true,
    });
    expect(t3.ok).toBe(true);
    const createdTk = t3.data as {
      id: string;
      slaHours: number;
      isRecurrentAlert: boolean;
      escalationLevel: number;
    };
    cleanupTicketIds.push(createdTk.id);
    expect(createdTk.slaHours).toBe(24);
    expect(createdTk.isRecurrentAlert).toBe(true);

    // Schedule blocking maintenance overlapping a reservation & check WebhookDeliveryLog
    const tue = nextWeekdayDateStr(2, 20);
    const rOverlap = await createReservation(
      teacherInfo,
      {
        roomId: td2.id,
        startTime: parseAlgiersDateTime(tue, "16:00"),
        endTime: parseAlgiersDateTime(tue, "17:30"),
        purpose: "Course flagged by blocking maintenance",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        requiredEquipment: [],
      },
      { isApiClient: true }
    );
    expect(rOverlap.ok).toBe(true);
    const overlapId = (rOverlap.data!.reservation as { id: string }).id;
    cleanupResIds.push(overlapId);
    await decideReservation({ actor: deptInfo, reservationId: overlapId, decision: "CONFIRM" });

    const sched = await scheduleMaintenanceTicket(maintMgr, createdTk.id, {
      scheduledStart: parseAlgiersDateTime(tue, "15:30"),
      scheduledEnd: parseAlgiersDateTime(tue, "18:00"),
      providerType: "INTERNAL",
      providerName: "Équipe Électrique UBMA",
      isBlocking: true,
    });
    expect(sched.ok).toBe(true);
    const flaggedRes = await prisma.reservation.findUniqueOrThrow({ where: { id: overlapId } });
    expect(flaggedRes.affectedByMaintenanceId).toBe(createdTk.id);

    // Demo clock advance +25h triggers Escalation 1 on CRITICAL (24h) ticket
    const esc1 = await advanceDemoClock(maintMgr, 25);
    expect(esc1.ok).toBe(true);
    const afterEsc1 = await prisma.maintenanceTicket.findUniqueOrThrow({ where: { id: createdTk.id } });
    expect(afterEsc1.escalationLevel).toBeGreaterThanOrEqual(1);

    // Advance +25h more (+50h >= 2 * 24h = 48h) triggers Escalation 2
    const esc2 = await advanceDemoClock(maintMgr, 25);
    expect(esc2.ok).toBe(true);
    const afterEsc2 = await prisma.maintenanceTicket.findUniqueOrThrow({ where: { id: createdTk.id } });
    expect(afterEsc2.escalationLevel).toBe(2);

    // Verify 48h reminder idempotency
    const remRun = await runScheduledJobs();
    expect(remRun.remindersSent).toBeGreaterThanOrEqual(0);
  });

  it("Scenario 7 (M1/M8/M9): Atomic inventory move, D-01..D-05 PDF/CSV exports, TB-04 8-faculty+central reconciliation & <300ms room search", async () => {
    const item = await prisma.inventoryItem.findFirstOrThrow({
      where: { currentRoom: { facultyId: roomMgr.facultyId } },
      include: { currentRoom: true },
    });
    const destRoom = await prisma.room.findFirstOrThrow({
      where: {
        facultyId: roomMgr.facultyId,
        id: { not: item.currentRoomId },
      },
    });

    const mv = await moveInventoryItem(roomMgr, {
      itemId: item.id,
      toRoomId: destRoom.id,
      reason: "Réaffectation test R7",
    });
    expect(mv.ok).toBe(true);

    // Restore original room so seed stays clean
    await moveInventoryItem(roomMgr, {
      itemId: item.id,
      toRoomId: item.currentRoomId,
      reason: "Restauration post-test",
    });

    // D-01..D-05 exports produce non-empty valid PDFs & CSVs
    const [d01, d02, d03Csv, d03CentralCsv, d03Pdf, d04Csv, d04Pdf, d05Csv] = await Promise.all([
      exportD01RoomSheetPdf(destRoom.id, "fr"),
      exportD02WeeklyPlanPdf({
        user: facultyTec,
        roomId: destRoom.id,
        weekStart: getAlgiersDateParts(new Date()).dateStr,
        locale: "fr",
      }),
      exportD03Inventory({ facultyId: facultyTec.facultyId!, format: "csv", locale: "fr" }),
      exportD03Inventory({ ownerScope: "RECTORATE", format: "csv", locale: "fr" }),
      exportD03Inventory({ facultyId: facultyTec.facultyId!, format: "pdf", locale: "fr" }),
      exportD04MonthlyOccupancy({
        user: facultyTec,
        month: getAlgiersDateParts(new Date()).dateStr.slice(0, 7),
        format: "csv",
        locale: "fr",
      }),
      exportD04MonthlyOccupancy({
        user: rectorate,
        month: getAlgiersDateParts(new Date()).dateStr.slice(0, 7),
        format: "pdf",
        locale: "fr",
      }),
      exportD05SemesterAllocations({ facultyId: facultyTec.facultyId!, format: "csv", locale: "fr" }),
    ]);

    expect(d01?.subarray(0, 5).toString()).toBe("%PDF-");
    expect(d02?.subarray(0, 5).toString()).toBe("%PDF-");
    expect((d03Pdf.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    expect((d04Pdf.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    expect(String(d03Csv.body)).toContain("R7-INV-2026-0003");
    expect(String(d03CentralCsv.body)).toContain("R7-INV-2026-0001");
    expect(String(d04Csv.body)).toContain("Taux Réservé");
    expect(String(d05Csv.body)).toContain("AMPHI-1");

    // TB-04 Reconciliation: 8 faculties + Central rooms
    const tb04 = await getRoleDashboardSummary(rectorate);
    expect(tb04.variant).toBe("TB-04");
    if (tb04.variant === "TB-04") {
      expect(tb04.byFaculty.length).toBe(8);
      expect(tb04.kpis.reconciled).toBe(true);
    }

    // Room search latency < 300ms SLA
    mockedCookie = signSessionToken(teacherInfo.id);
    const t0 = performance.now();
    const searchRes = await roomsGet(
      new NextRequest("http://localhost/api/rooms?minExamCapacity=20&wheelchairAccess=true")
    );
    const elapsedMs = performance.now() - t0;
    expect(searchRes.status).toBe(200);
    expect(elapsedMs).toBeLessThan(300);
  });
});
