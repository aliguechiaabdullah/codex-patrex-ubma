import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import EmbeddedPostgres from "embedded-postgres";
import net from "node:net";
import path from "node:path";
import fs from "node:fs";
import { execSync } from "node:child_process";
import { NextRequest } from "next/server";
import { prisma } from "../src/lib/prisma";
import { signSessionToken } from "../src/lib/auth";
import {
  canAllocateRoom,
  canApproveReservation,
  canArbitrateReservation,
  canEditPrioritySettings,
  canEditRoomDetails,
  canManageMaintenance,
  canReadReservation,
  canRequestUsageType,
  canViewMaintenanceCosts,
  type SessionUser,
} from "../src/lib/permissions";
import { allocateRoom } from "../src/lib/services/rooms";
import {
  createReservation,
  createWeeklyRecurrence,
  decideReservation,
  resolveArbitration,
} from "../src/lib/services/reservations";
import {
  createMaintenanceTicket,
  scheduleMaintenanceTicket,
  transitionMaintenanceTicket,
} from "../src/lib/services/maintenance";
import {
  computeMonthlyOccupancyReport,
  computeRectorateAnalytics,
  generateOccupancyPdf,
} from "../src/lib/services/reports";

// Mock next/headers cookies so real Next.js App Router API route handlers can be invoked directly in Vitest
let activeCookieToken = "";
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "patrex_session" && activeCookieToken ? { value: activeCookieToken } : undefined,
    set: () => {},
    delete: () => {},
  }),
}));

let embeddedPg: EmbeddedPostgres | null = null;

function isPortOpen(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createConnection({ port, host });
    s.setTimeout(800);
    s.on("connect", () => {
      s.destroy();
      resolve(true);
    });
    s.on("error", () => resolve(false));
    s.on("timeout", () => {
      s.destroy();
      resolve(false);
    });
  });
}

function toSessionUser(u: {
  id: string;
  email: string;
  fullName: string;
  fullNameAr: string | null;
  role: SessionUser["role"];
  unitId: string | null;
  unit: { code: string; type: SessionUser["unitType"]; facultyId: string; faculty: { code: string } } | null;
  locale: string;
}): SessionUser {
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

function asUser(user: SessionUser) {
  activeCookieToken = signSessionToken(user.id);
}

const TEST_DAY = "2027-04-12";
const TEST_DAY_2 = "2027-04-13";
const TEST_DAY_POLICY = "2027-04-14";

describe("Patrex Governance Policy, Two-Faculty Isolation & PostgreSQL Constraints", () => {
  let student: SessionUser;
  let teacher: SessionUser;
  let teacherMeca: SessionUser;
  let teacherMath: SessionUser;
  let atsFacA: SessionUser;
  let atsMeca: SessionUser;
  let atsFacB: SessionUser;
  let deptInfo: SessionUser;
  let deptMeca: SessionUser;
  let deptMath: SessionUser;
  let facultyA: SessionUser;
  let facultyB: SessionUser;
  let rectorate: SessionUser;
  let labDir: SessionUser;

  let unitInfoId: string;
  let unitMathId: string;

  let roomInfoFreeUseId: string;
  let roomInfoNoFreeUseId: string;
  let roomB1204Id: string;
  let roomLabIaId: string;
  let roomMecaId: string;
  let roomUnallocatedC0AudId: string;

  beforeAll(async () => {
    const pgOpen = await isPortOpen(5432);
    if (!pgOpen) {
      const dataDir = path.resolve(process.cwd(), ".pgdata");
      const isNew = !fs.existsSync(path.join(dataDir, "PG_VERSION"));
      embeddedPg = new EmbeddedPostgres({
        databaseDir: dataDir,
        user: "patrex",
        password: "patrex",
        port: 5432,
        persistent: true,
        initdbFlags: ["--encoding=UTF8", "--no-locale"],
      });
      if (isNew) await embeddedPg.initialise();
      await embeddedPg.start();
      if (isNew) {
        await embeddedPg.createDatabase("patrex");
        execSync("npx prisma migrate deploy", { stdio: "inherit" });
        execSync("npx tsx prisma/seed.ts", { stdio: "inherit" });
      }
    }

    const users = await prisma.user.findMany({
      include: { unit: { include: { faculty: true } } },
    });
    const byEmail = new Map(users.map((u) => [u.email, toSessionUser(u)]));
    student = byEmail.get("student@patrex.local")!;
    teacher = byEmail.get("teacher@patrex.local")!;
    teacherMeca = byEmail.get("teacher.meca@patrex.local")!;
    teacherMath = byEmail.get("teacher.math@patrex.local")!;
    atsFacA = byEmail.get("ats@patrex.local")!;
    atsMeca = byEmail.get("ats.meca@patrex.local")!;
    atsFacB = byEmail.get("ats.b@patrex.local")!;
    deptInfo = byEmail.get("dept.info@patrex.local")!;
    deptMeca = byEmail.get("dept.meca@patrex.local")!;
    deptMath = byEmail.get("dept.math@patrex.local")!;
    facultyA = byEmail.get("faculty@patrex.local")!;
    facultyB = byEmail.get("faculty.b@patrex.local")!;
    rectorate = byEmail.get("rectorate@patrex.local")!;
    labDir = byEmail.get("lab.dir@patrex.local")!;

    const units = await prisma.organizationalUnit.findMany();
    const unitByCode = new Map(units.map((u) => [u.code, u]));
    unitInfoId = unitByCode.get("DEPT-INFO")!.id;
    unitMathId = unitByCode.get("DEPT-MATH")!.id;

    const r1 = await prisma.room.findUniqueOrThrow({ where: { code: "A1-101" } });
    const r2 = await prisma.room.findUniqueOrThrow({ where: { code: "AMPHI-A" } });
    const rB1204 = await prisma.room.findUniqueOrThrow({ where: { code: "B1-204" } });
    const rLab = await prisma.room.findUniqueOrThrow({ where: { code: "B2-101" } });
    const r4 = await prisma.room.findUniqueOrThrow({ where: { code: "A2-204" } });
    const rUnalloc = await prisma.room.findUniqueOrThrow({ where: { code: "C0-AUD" } });

    roomInfoFreeUseId = r1.id;
    roomInfoNoFreeUseId = r2.id;
    roomB1204Id = rB1204.id;
    roomLabIaId = rLab.id;
    roomMecaId = r4.id;
    roomUnallocatedC0AudId = rUnalloc.id;

    // Ensure clean state on test dates & reset B1-204 to unallocated before tests
    await prisma.reservation.deleteMany({
      where: {
        OR: [
          { startTime: { gte: new Date("2027-04-01T00:00:00Z") } },
          { roomId: roomB1204Id },
        ],
      },
    });
    await prisma.room.update({
      where: { id: roomB1204Id },
      data: { responsibleUnitId: null },
    });
    await prisma.maintenanceTicket.deleteMany({
      where: { description: { startsWith: "[TEST]" } },
    });
  });

  afterAll(async () => {
    await prisma.reservation.deleteMany({
      where: {
        OR: [
          { startTime: { gte: new Date("2027-04-01T00:00:00Z") } },
          { roomId: roomB1204Id },
        ],
      },
    });
    await prisma.room.update({
      where: { id: roomB1204Id },
      data: { responsibleUnitId: null },
    });
    await prisma.maintenanceTicket.deleteMany({
      where: { description: { startsWith: "[TEST]" } },
    });
    await prisma.$disconnect();
    if (embeddedPg) {
      await embeddedPg.stop();
    }
  });

  it("1. Enforces rebuilt Patrex role & scope policy across all roles", async () => {
    const infoRoom = await prisma.room.findUniqueOrThrow({ where: { id: roomInfoFreeUseId } });
    const mecaRoom = await prisma.room.findUniqueOrThrow({ where: { id: roomMecaId } });
    const labRoom = await prisma.room.findUniqueOrThrow({ where: { id: roomLabIaId } });
    const unallocRoom = await prisma.room.findUniqueOrThrow({ where: { id: roomUnallocatedC0AudId } });

    // Student & Teacher cannot approve/manage/view costs
    expect(canApproveReservation(student, infoRoom)).toBe(false);
    expect(canApproveReservation(teacher, infoRoom)).toBe(false);
    expect(canManageMaintenance(student, infoRoom)).toBe(false);
    expect(canManageMaintenance(teacher, infoRoom)).toBe(false);
    expect(canViewMaintenanceCosts(student, infoRoom)).toBe(false);
    expect(canViewMaintenanceCosts(teacher, infoRoom)).toBe(false);
    expect(canRequestUsageType(student, "EXAM", infoRoom).allowed).toBe(false);
    expect(canRequestUsageType(student, "FREE_USE", { freeUseEligible: false, responsibleUnitId: infoRoom.responsibleUnitId }).allowed).toBe(false);
    expect(canRequestUsageType(student, "FREE_USE", infoRoom).allowed).toBe(true);

    // Unallocated room is NOT requestable in normal booking flow
    expect(canRequestUsageType(teacher, "REGULAR_CLASS", unallocRoom).allowed).toBe(false);
    expect(canRequestUsageType(teacher, "REGULAR_CLASS", unallocRoom).code).toBe("ROOM_UNALLOCATED");

    // Faculty cannot book, approve, arbitrate, or manage maintenance
    expect(canApproveReservation(facultyA, infoRoom)).toBe(false);
    expect(canArbitrateReservation(facultyA, "DEPARTMENT", infoRoom)).toBe(false);
    expect(canManageMaintenance(facultyA, infoRoom)).toBe(false);
    expect(canRequestUsageType(facultyA, "EVENT", infoRoom).allowed).toBe(false);
    expect(canAllocateRoom(facultyA, infoRoom).allowed).toBe(true);
    expect(canAllocateRoom(facultyB, infoRoom).allowed).toBe(false);

    // Dept Head strictly owns its department's allocated rooms ONLY (not same-faculty Meca rooms!)
    expect(canApproveReservation(deptInfo, infoRoom)).toBe(true);
    expect(canApproveReservation(deptInfo, mecaRoom)).toBe(false);
    expect(canApproveReservation(deptMeca, infoRoom)).toBe(false);
    expect(canApproveReservation(deptMath, infoRoom)).toBe(false);
    expect(canEditRoomDetails(deptInfo, infoRoom)).toBe(true);
    expect(canEditRoomDetails(deptInfo, mecaRoom)).toBe(false);
    expect(canAllocateRoom(deptInfo, infoRoom).allowed).toBe(false);

    // ATS handles maintenance within its faculty/unit scope ONLY — never booking approvals
    expect(canManageMaintenance(atsMeca, infoRoom)).toBe(false);
    expect(canManageMaintenance(atsMeca, mecaRoom)).toBe(true);
    expect(canManageMaintenance(atsFacA, infoRoom)).toBe(true);
    expect(canManageMaintenance(atsFacB, infoRoom)).toBe(false);
    expect(canApproveReservation(atsFacA, infoRoom)).toBe(false);

    // Rectorate has NO management/edit/approval/priority-setting powers
    expect(canEditPrioritySettings(rectorate)).toBe(false);
    expect(canApproveReservation(rectorate, infoRoom)).toBe(false);
    expect(canManageMaintenance(rectorate, infoRoom)).toBe(false);
    expect(canAllocateRoom(rectorate, infoRoom).allowed).toBe(false);
    expect(canReadReservation(rectorate, { requesterId: teacher.id, status: "CONFIRMED", room: infoRoom })).toBe(false);

    // Lab Director read/cost restricted to own lab
    expect(canApproveReservation(labDir, labRoom)).toBe(false);
    expect(canViewMaintenanceCosts(labDir, labRoom)).toBe(true);
    expect(canViewMaintenanceCosts(labDir, infoRoom)).toBe(false);

    // Student blocked on non-free-use room
    const studentReject = await createReservation(student, {
      roomId: roomInfoNoFreeUseId,
      startTime: new Date(`${TEST_DAY}T08:00:00+01:00`),
      endTime: new Date(`${TEST_DAY}T10:00:00+01:00`),
      purpose: "Unauthorized Amphitheater request",
      usageType: "FREE_USE",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(studentReject.ok).toBe(false);
    expect(studentReject.status).toBe(403);
  });

  it("2. Two-Department & Two-Faculty End-to-End Policy Suite (B1-204, HTTP Routes, R2/R6 API & Analytics)", async () => {
    const allocRoute = await import("../src/app/api/rooms/[id]/allocation/route");
    const resListRoute = await import("../src/app/api/reservations/route");
    const resDetailRoute = await import("../src/app/api/reservations/[id]/route");
    const resDecisionRoute = await import("../src/app/api/reservations/[id]/decision/route");
    const settingsRoute = await import("../src/app/api/settings/route");
    const dashRoute = await import("../src/app/api/dashboard/route");
    const v1ResRoute = await import("../src/app/api/v1/reservations/route");

    // 2a. Unallocated B1-204 cannot be requested through normal booking flow
    const unallocAttempt = await createReservation(teacher, {
      roomId: roomB1204Id,
      startTime: new Date(`${TEST_DAY_POLICY}T09:00:00+01:00`),
      endTime: new Date(`${TEST_DAY_POLICY}T11:00:00+01:00`),
      purpose: "Attempt before allocation",
      usageType: "REGULAR_CLASS",
      headcount: 18,
      requiredEquipment: [],
    });
    expect(unallocAttempt.ok).toBe(false);
    expect(unallocAttempt.code).toBe("ROOM_UNALLOCATED");

    // 2b. Faculty A CANNOT allocate B1-204 to Mathematics (Faculty B)
    asUser(facultyA);
    const crossFacultyRes = await allocRoute.POST(
      new NextRequest(`http://localhost/api/rooms/${roomB1204Id}/allocation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId: unitMathId, reason: "Cross-faculty test" }),
      }),
      { params: Promise.resolve({ id: roomB1204Id }) }
    );
    expect(crossFacultyRes.status).toBe(403);
    const crossBody = await crossFacultyRes.json();
    expect(crossBody.code).toBe("CROSS_FACULTY_ALLOCATION");

    // 2c. Faculty B CANNOT allocate Faculty A's B1-204 either
    asUser(facultyB);
    const foreignFacAlloc = await allocRoute.POST(
      new NextRequest(`http://localhost/api/rooms/${roomB1204Id}/allocation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId: unitInfoId }),
      }),
      { params: Promise.resolve({ id: roomB1204Id }) }
    );
    expect(foreignFacAlloc.status).toBe(403);

    // 2d. Faculty A assigns B1-204 to Computer Science (DEPT-INFO) -> 200 OK + allocation history logged
    asUser(facultyA);
    const assignOk = await allocRoute.POST(
      new NextRequest(`http://localhost/api/rooms/${roomB1204Id}/allocation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId: unitInfoId, reason: "Assigned to CS for capstone labs" }),
      }),
      { params: Promise.resolve({ id: roomB1204Id }) }
    );
    expect(assignOk.status).toBe(200);
    const allocHistoryCount = await prisma.roomAllocationHistory.count({
      where: { roomId: roomB1204Id, toUnitId: unitInfoId },
    });
    expect(allocHistoryCount).toBeGreaterThanOrEqual(1);

    // 2e. Eligible teacher from another dept (Mechanical Eng) requests B1-204 -> starts as REQUESTED (no auto-approval)
    asUser(teacherMeca);
    const createReq = await resListRoute.POST(
      new NextRequest("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId: roomB1204Id,
          startTime: `${TEST_DAY_POLICY}T09:00:00+01:00`,
          endTime: `${TEST_DAY_POLICY}T11:00:00+01:00`,
          purpose: "Cross-dept robotics lab on B1-204",
          usageType: "REGULAR_CLASS",
          headcount: 16,
          requiredEquipment: ["projector"],
        }),
      })
    );
    expect(createReq.status).toBe(201);
    const createdJson = await createReq.json();
    const requestId = createdJson.reservation.id as string;
    expect(createdJson.reservation.status).toBe("REQUESTED");

    // 2f. Reallocation / deallocation is BLOCKED while pending request exists, with clear explanation
    const reallocWhilePending = await allocateRoom({
      actor: facultyA,
      roomId: roomB1204Id,
      targetUnitId: null,
      reason: "Try deallocate while pending",
    });
    expect(reallocWhilePending.ok).toBe(false);
    expect(reallocWhilePending.status).toBe(409);
    expect(reallocWhilePending.code).toBe("ROOM_ALLOCATION_BLOCKED_ACTIVE_BOOKINGS");
    expect(reallocWhilePending.details?.pendingCount).toBeGreaterThanOrEqual(1);

    // 2g. Mathematics Head (deptMath) & Mech Head (deptMeca) CANNOT see or approve that request via API URLs
    asUser(deptMath);
    const mathRead = await resDetailRoute.GET(
      new NextRequest(`http://localhost/api/reservations/${requestId}`),
      { params: Promise.resolve({ id: requestId }) }
    );
    expect(mathRead.status).toBe(403);

    const mathQueue = await resListRoute.GET(
      new NextRequest("http://localhost/api/reservations?scope=approvals")
    );
    const mathQueueJson = await mathQueue.json();
    expect((mathQueueJson.reservations || []).some((r: { id: string }) => r.id === requestId)).toBe(false);

    const mathDecide = await resDecisionRoute.POST(
      new NextRequest(`http://localhost/api/reservations/${requestId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "CONFIRM" }),
      }),
      { params: Promise.resolve({ id: requestId }) }
    );
    expect(mathDecide.status).toBe(403);

    // 2h. Faculty A can READ the request (canApprove=false) but CANNOT approve/refuse it; Faculty B CANNOT read it
    asUser(facultyA);
    const facARead = await resDetailRoute.GET(
      new NextRequest(`http://localhost/api/reservations/${requestId}`),
      { params: Promise.resolve({ id: requestId }) }
    );
    expect(facARead.status).toBe(200);
    const facAReadJson = await facARead.json();
    expect(facAReadJson.canApprove).toBe(false);
    expect(facAReadJson.canCancel).toBe(false);

    const facADecide = await resDecisionRoute.POST(
      new NextRequest(`http://localhost/api/reservations/${requestId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "CONFIRM" }),
      }),
      { params: Promise.resolve({ id: requestId }) }
    );
    expect(facADecide.status).toBe(403);

    asUser(facultyB);
    const facBRead = await resDetailRoute.GET(
      new NextRequest(`http://localhost/api/reservations/${requestId}`),
      { params: Promise.resolve({ id: requestId }) }
    );
    expect(facBRead.status).toBe(403);

    // 2i. ATS CANNOT approve the request, CAN schedule maintenance in its faculty scope
    asUser(atsFacA);
    const atsDecide = await resDecisionRoute.POST(
      new NextRequest(`http://localhost/api/reservations/${requestId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "CONFIRM" }),
      }),
      { params: Promise.resolve({ id: requestId }) }
    );
    expect(atsDecide.status).toBe(403);

    const maintTicket = await createMaintenanceTicket(teacher, {
      roomId: roomB1204Id,
      description: "[TEST] Calibration alimentation B1-204",
      urgency: "MEDIUM",
    });
    expect(maintTicket.ok).toBe(true);
    const maintSched = await scheduleMaintenanceTicket(atsFacA, (maintTicket.data as { id: string }).id, {
      scheduledStart: new Date(`${TEST_DAY_POLICY}T14:00:00+01:00`),
      scheduledEnd: new Date(`${TEST_DAY_POLICY}T16:00:00+01:00`),
      providerType: "INTERNAL",
      providerName: "Équipe Électrique",
    });
    expect(maintSched.ok).toBe(true);

    // 2j. Rectorate loads strictly aggregate analytics, CANNOT open individual request or modify priority settings
    asUser(rectorate);
    const recDash = await dashRoute.GET();
    expect(recDash.status).toBe(200);
    const recDashJson = await recDash.json();
    expect(recDashJson.roleView).toBe("RECTORATE_ANALYTICS");
    expect(recDashJson.analytics.byFaculty.length).toBeGreaterThanOrEqual(2);
    expect(recDashJson.analytics.byBuilding.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(recDashJson)).not.toContain(teacherMeca.fullName);

    const recRead = await resDetailRoute.GET(
      new NextRequest(`http://localhost/api/reservations/${requestId}`),
      { params: Promise.resolve({ id: requestId }) }
    );
    expect(recRead.status).toBe(403);

    const recDecide = await resDecisionRoute.POST(
      new NextRequest(`http://localhost/api/reservations/${requestId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "CONFIRM" }),
      }),
      { params: Promise.resolve({ id: requestId }) }
    );
    expect(recDecide.status).toBe(403);

    const recSettingsPatch = await settingsRoute.PATCH(
      new NextRequest("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          priorityOrder: ["EXAM", "REGULAR_CLASS", "EVENT", "MEETING", "FREE_USE"],
          autoApproveUsageTypes: [],
          openingHour: "07:30",
          closingHour: "21:00",
          enforceOpeningHours: true,
        }),
      })
    );
    expect(recSettingsPatch.status).toBe(403);

    // 2k. Computer Science Head (deptInfo) approves B1-204 request -> 200 CONFIRMED
    asUser(deptInfo);
    const csApprove = await resDecisionRoute.POST(
      new NextRequest(`http://localhost/api/reservations/${requestId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "CONFIRM", reason: "Approved by CS Dept Head" }),
      }),
      { params: Promise.resolve({ id: requestId }) }
    );
    expect(csApprove.status).toBe(200);
    const approvedRow = await prisma.reservation.findUniqueOrThrow({ where: { id: requestId } });
    expect(approvedRow.status).toBe("CONFIRMED");
    expect(approvedRow.decidedById).toBe(deptInfo.id);

    // 2l. Attempted reallocation while future CONFIRMED booking exists is also BLOCKED
    const reallocWithConfirmed = await allocateRoom({
      actor: facultyA,
      roomId: roomB1204Id,
      targetUnitId: null,
    });
    expect(reallocWithConfirmed.ok).toBe(false);
    expect(reallocWithConfirmed.status).toBe(409);
    expect(reallocWithConfirmed.details?.futureConfirmedCount).toBeGreaterThanOrEqual(1);

    // 2m. R2 API-created request on B1-204 remains REQUESTED (no API bypass) until CS Head approves
    const r2ApiRes = await v1ResRoute.POST(
      new NextRequest("http://localhost/api/v1/reservations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": "patrex-r2-timetable-dev-key-2026",
          "Idempotency-Key": `policy-r2-${Date.now()}`,
        },
        body: JSON.stringify({
          roomCode: "B1-204",
          startTime: `${TEST_DAY_POLICY}T11:30:00+01:00`,
          endTime: `${TEST_DAY_POLICY}T13:00:00+01:00`,
          purpose: "R2 Synced Lecture",
          usageType: "REGULAR_CLASS",
          headcount: 15,
          requiredEquipment: [],
        }),
      })
    );
    expect(r2ApiRes.status).toBe(201);
    const r2Json = await r2ApiRes.json();
    expect(r2Json.reservation.status).toBe("REQUESTED");
    const r2Confirmed = await decideReservation({
      actor: deptInfo,
      reservationId: r2Json.reservation.id,
      decision: "CONFIRM",
    });
    expect(r2Confirmed.ok).toBe(true);
  });

  it("3. Validates capacity and required equipment on the server", async () => {
    const overCap = await createReservation(teacher, {
      roomId: roomInfoFreeUseId, // maxCapacity 48
      startTime: new Date(`${TEST_DAY}T08:00:00+01:00`),
      endTime: new Date(`${TEST_DAY}T10:00:00+01:00`),
      purpose: "Too many students",
      usageType: "REGULAR_CLASS",
      headcount: 200,
      requiredEquipment: ["projector"],
    });
    expect(overCap.ok).toBe(false);
    expect(overCap.code).toBe("CAPACITY_EXCEEDED");

    const missingEq = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY}T08:00:00+01:00`),
      endTime: new Date(`${TEST_DAY}T10:00:00+01:00`),
      purpose: "Needs videoconf",
      usageType: "REGULAR_CLASS",
      headcount: 20,
      requiredEquipment: ["videoconf"],
    });
    expect(missingEq.ok).toBe(false);
    expect(missingEq.code).toBe("MISSING_EQUIPMENT");
  });

  it("4. Allows adjacent [09:00, 11:00) and [11:00, 13:00) slots after head confirmation and returns 3+ alternatives on conflict", async () => {
    const slot1Req = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY}T09:00:00+01:00`),
      endTime: new Date(`${TEST_DAY}T11:00:00+01:00`),
      purpose: "Cours Mathématiques",
      usageType: "REGULAR_CLASS",
      headcount: 40,
      requiredEquipment: ["projector"],
    });
    expect(slot1Req.ok).toBe(true);
    expect((slot1Req.data!.reservation as { status: string }).status).toBe("REQUESTED");

    const slot1Confirm = await decideReservation({
      actor: deptInfo,
      reservationId: (slot1Req.data!.reservation as { id: string }).id,
      decision: "CONFIRM",
    });
    expect(slot1Confirm.ok).toBe(true);

    // Adjacent slot starting at exact endTime 11:00 -> must succeed!
    const adjacentReq = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY}T11:00:00+01:00`),
      endTime: new Date(`${TEST_DAY}T13:00:00+01:00`),
      purpose: "Cours Adjacent 11h-13h",
      usageType: "REGULAR_CLASS",
      headcount: 40,
      requiredEquipment: ["projector"],
    });
    expect(adjacentReq.ok).toBe(true);
    const adjConfirm = await decideReservation({
      actor: deptInfo,
      reservationId: (adjacentReq.data!.reservation as { id: string }).id,
      decision: "CONFIRM",
    });
    expect(adjConfirm.ok).toBe(true);

    // Overlapping student request -> must fail with 409 and >= 3 compatible alternatives (all allocated)
    const overlapStudent = await createReservation(student, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY}T09:30:00+01:00`),
      endTime: new Date(`${TEST_DAY}T10:30:00+01:00`),
      purpose: "Révision club étudiant",
      usageType: "FREE_USE",
      headcount: 25,
      requiredEquipment: ["projector"],
    });
    expect(overlapStudent.ok).toBe(false);
    expect(overlapStudent.status).toBe(409);
    expect((overlapStudent.alternatives || []).length).toBeGreaterThanOrEqual(3);
  });

  it("5. Serializes two simultaneous confirmations for the same room and slot (at most one succeeds)", async () => {
    const reqA = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY}T14:00:00+01:00`),
      endTime: new Date(`${TEST_DAY}T16:00:00+01:00`),
      purpose: "Parallel Req A",
      usageType: "MEETING",
      headcount: 15,
      requiredEquipment: [],
    });
    const reqB = await createReservation(teacherMeca, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY}T14:00:00+01:00`),
      endTime: new Date(`${TEST_DAY}T16:00:00+01:00`),
      purpose: "Parallel Req B",
      usageType: "MEETING",
      headcount: 15,
      requiredEquipment: [],
    });
    expect(reqA.ok).toBe(true);
    expect(reqB.ok).toBe(true);

    const idA = (reqA.data!.reservation as { id: string }).id;
    const idB = (reqB.data!.reservation as { id: string }).id;

    // Only assigned Dept Head (deptInfo) decides both concurrently
    const [resA, resB] = await Promise.all([
      decideReservation({ actor: deptInfo, reservationId: idA, decision: "CONFIRM" }),
      decideReservation({ actor: deptInfo, reservationId: idB, decision: "CONFIRM" }),
    ]);

    const okCount = [resA.ok, resB.ok].filter(Boolean).length;
    expect(okCount).toBe(1);
    const failed = resA.ok ? resB : resA;
    expect(failed.status).toBe(409);
  });

  it("6. Higher-priority conflict flags assigned Dept Head (never Faculty/Rectorate) and displaces atomically", async () => {
    const meeting = await createReservation(teacherMeca, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY_2}T10:00:00+01:00`),
      endTime: new Date(`${TEST_DAY_2}T12:00:00+01:00`),
      purpose: "Réunion Département Mécanique",
      usageType: "MEETING",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(meeting.ok).toBe(true);
    const meetingId = (meeting.data!.reservation as { id: string }).id;
    const confMeeting = await decideReservation({
      actor: deptInfo,
      reservationId: meetingId,
      decision: "CONFIRM",
    });
    expect(confMeeting.ok).toBe(true);

    // Exam overlaps confirmed Meeting -> flagged for CS Dept Head ONLY (no silent cancel, no Faculty escalation)
    const exam = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY_2}T10:00:00+01:00`),
      endTime: new Date(`${TEST_DAY_2}T12:00:00+01:00`),
      purpose: "Examen Final Algo",
      usageType: "EXAM",
      headcount: 40,
      requiredEquipment: ["projector"],
    });
    expect(exam.ok).toBe(true);
    expect(exam.data!.arbitrationTriggered).toBe(true);

    const examId = (exam.data!.reservation as { id: string }).id;
    const examRow = await prisma.reservation.findUniqueOrThrow({ where: { id: examId } });
    expect(examRow.arbitrationScope).toBe("DEPARTMENT");

    // Meeting must STILL be CONFIRMED before CS Dept Head resolves conflict
    const meetingBefore = await prisma.reservation.findUniqueOrThrow({ where: { id: meetingId } });
    expect(meetingBefore.status).toBe("CONFIRMED");

    // Faculty, Rectorate & Math Head CANNOT arbitrate
    const facTry = await resolveArbitration({ actor: facultyA, challengingReservationId: examId, decision: "DISPLACE" });
    const recTry = await resolveArbitration({ actor: rectorate, challengingReservationId: examId, decision: "DISPLACE" });
    const mathTry = await resolveArbitration({ actor: deptMath, challengingReservationId: examId, decision: "DISPLACE" });
    expect(facTry.status).toBe(403);
    expect(recTry.status).toBe(403);
    expect(mathTry.status).toBe(403);

    // CS Dept Head resolves conflict -> atomic displacement
    const resolved = await resolveArbitration({
      actor: deptInfo,
      challengingReservationId: examId,
      decision: "DISPLACE",
      reason: "Examen prioritaire validé par chef de département",
    });
    expect(resolved.ok).toBe(true);

    const [meetingAfter, examAfter] = await Promise.all([
      prisma.reservation.findUniqueOrThrow({ where: { id: meetingId } }),
      prisma.reservation.findUniqueOrThrow({ where: { id: examId } }),
    ]);
    expect(meetingAfter.status).toBe("CANCELLED");
    expect(meetingAfter.displacedById).toBe(examId);
    expect(examAfter.status).toBe("CONFIRMED");
    expect(examAfter.arbitrationStatus).toBe("RESOLVED_DISPLACED");
  });

  it("7. Maintenance scheduling blocks new bookings, flags affected booking, and enforces acceptance before close", async () => {
    const resOnSlot = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY_2}T14:00:00+01:00`),
      endTime: new Date(`${TEST_DAY_2}T16:00:00+01:00`),
      purpose: "Cours avant panne clim",
      usageType: "REGULAR_CLASS",
      headcount: 35,
      requiredEquipment: ["projector"],
    });
    expect(resOnSlot.ok).toBe(true);
    const resId = (resOnSlot.data!.reservation as { id: string }).id;
    await decideReservation({ actor: deptInfo, reservationId: resId, decision: "CONFIRM" });

    const ticketRes = await createMaintenanceTicket(student, {
      roomId: roomInfoFreeUseId,
      description: "[TEST] Panne climatiseur salle A1-101",
      urgency: "HIGH",
    });
    expect(ticketRes.ok).toBe(true);
    const ticketId = (ticketRes.data as { id: string }).id;

    // Cross-faculty ATS & Faculty A cannot schedule Faculty A maintenance
    const crossAts = await scheduleMaintenanceTicket(atsFacB, ticketId, {
      scheduledStart: new Date(`${TEST_DAY_2}T14:30:00+01:00`),
      scheduledEnd: new Date(`${TEST_DAY_2}T17:00:00+01:00`),
      providerType: "EXTERNAL",
      providerName: "ClimTech",
    });
    expect(crossAts.status).toBe(403);

    const schedResult = await scheduleMaintenanceTicket(atsFacA, ticketId, {
      scheduledStart: new Date(`${TEST_DAY_2}T14:30:00+01:00`),
      scheduledEnd: new Date(`${TEST_DAY_2}T17:00:00+01:00`),
      providerType: "EXTERNAL",
      providerName: "ClimTech",
      quoteAmount: 30000,
    });
    expect(schedResult.ok).toBe(true);

    const existingAfterSched = await prisma.reservation.findUniqueOrThrow({ where: { id: resId } });
    expect(existingAfterSched.status).toBe("CONFIRMED");
    expect(existingAfterSched.affectedByMaintenanceId).toBe(ticketId);

    const blockedAfter = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY_2}T15:00:00+01:00`),
      endTime: new Date(`${TEST_DAY_2}T16:30:00+01:00`),
      purpose: "Blocked during repair",
      usageType: "REGULAR_CLASS",
      headcount: 20,
      requiredEquipment: [],
    });
    expect(blockedAfter.ok).toBe(false);
    expect(blockedAfter.code).toBe("MAINTENANCE_OVERLAP");

    const prematureClose = await transitionMaintenanceTicket(atsFacA, ticketId, {
      status: "CLOSED",
    });
    expect(prematureClose.ok).toBe(false);

    const accepted = await transitionMaintenanceTicket(atsFacA, ticketId, {
      status: "ACCEPTED",
      actualCost: 28000,
    });
    expect(accepted.ok).toBe(true);
    const closed = await transitionMaintenanceTicket(atsFacA, ticketId, { status: "CLOSED" });
    expect(closed.ok).toBe(true);
  });

  it("8. Idempotent API retries, recurring partial success & aggregate analytics reports work accurately", async () => {
    const key = `test-idem-${Date.now()}`;
    const first = await createReservation(
      teacher,
      {
        roomId: roomInfoFreeUseId,
        startTime: new Date("2027-04-20T09:00:00+01:00"),
        endTime: new Date("2027-04-20T11:00:00+01:00"),
        purpose: "R2 Idempotent Sync",
        usageType: "REGULAR_CLASS",
        headcount: 35,
        requiredEquipment: ["projector"],
        sourceSystem: "R2",
        idempotencyKey: key,
      },
      { isApiClient: true }
    );
    expect(first.ok).toBe(true);
    expect(first.status).toBe(201);
    expect((first.data!.reservation as { status: string }).status).toBe("REQUESTED");

    const retry = await createReservation(
      teacher,
      {
        roomId: roomInfoFreeUseId,
        startTime: new Date("2027-04-20T09:00:00+01:00"),
        endTime: new Date("2027-04-20T11:00:00+01:00"),
        purpose: "R2 Idempotent Sync",
        usageType: "REGULAR_CLASS",
        headcount: 35,
        requiredEquipment: ["projector"],
        sourceSystem: "R2",
        idempotencyKey: key,
      },
      { isApiClient: true }
    );
    expect(retry.ok).toBe(true);
    expect(retry.status).toBe(200);

    // Recurrence conflict test
    const conflictReq = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date("2027-04-26T09:00:00+01:00"),
      endTime: new Date("2027-04-26T11:00:00+01:00"),
      purpose: "Confirmed Conflict Week 2",
      usageType: "REGULAR_CLASS",
      headcount: 30,
      requiredEquipment: [],
    });
    await decideReservation({
      actor: deptInfo,
      reservationId: (conflictReq.data!.reservation as { id: string }).id,
      decision: "CONFIRM",
    });

    const rec = await createWeeklyRecurrence(teacher, {
      roomId: roomInfoFreeUseId,
      startDate: "2027-04-19",
      endDate: "2027-05-03",
      startTimeStr: "09:00",
      endTimeStr: "11:00",
      usageType: "REGULAR_CLASS",
      purpose: "Cours Semestriel Algo",
      headcount: 30,
      requiredEquipment: [],
    });
    expect(rec.ok).toBe(true);
    const data = rec.data as { booked: Array<{ status: string }>; conflicts: Array<{ date: string }> };
    expect(data.booked.length).toBe(2);
    expect(data.booked.every((b) => b.status === "REQUESTED")).toBe(true);
    expect(data.conflicts.length).toBe(1);
    expect(data.conflicts[0].date).toBe("2027-04-26");

    // Monthly occupancy & Rectorate university aggregates
    const report = await computeMonthlyOccupancyReport({ month: "2027-04" });
    expect(report.totalRooms).toBeGreaterThanOrEqual(40);
    const analytics = await computeRectorateAnalytics("2027-04");
    expect(analytics.totalFaculties).toBeGreaterThanOrEqual(2);
    const pdfAr = await generateOccupancyPdf(report, "ar");
    expect(pdfAr.subarray(0, 5).toString("utf8")).toBe("%PDF-");
  });
});
