import { beforeAll, afterAll, describe, expect, it } from "vitest";
import EmbeddedPostgres from "embedded-postgres";
import net from "node:net";
import path from "node:path";
import fs from "node:fs";
import { execSync } from "node:child_process";
import { prisma } from "../src/lib/prisma";
import {
  canApproveReservation,
  canCreateOrEditRoom,
  canEditPrioritySettings,
  canManageMaintenance,
  canRequestUsageType,
  canViewMaintenanceCosts,
  type SessionUser,
} from "../src/lib/permissions";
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
import { computeMonthlyOccupancyReport, generateOccupancyPdf } from "../src/lib/services/reports";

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
  unit: { code: string; type: SessionUser["unitType"] } | null;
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
    locale: u.locale,
  };
}

const TEST_DAY = "2027-03-15";
const TEST_DAY_2 = "2027-03-16";

describe("Patrex Core Services & PostgreSQL Constraints", () => {
  let student: SessionUser;
  let teacher: SessionUser;
  let teacherMeca: SessionUser;
  let atsService: SessionUser;
  let atsMeca: SessionUser;
  let deptInfo: SessionUser;
  let faculty: SessionUser;
  let rectorate: SessionUser;
  let labDir: SessionUser;

  let roomInfoFreeUseId: string;
  let roomInfoNoFreeUseId: string;
  let roomLabIaId: string;
  let roomMecaId: string;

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

    const users = await prisma.user.findMany({ include: { unit: true } });
    const byEmail = new Map(users.map((u) => [u.email, toSessionUser(u)]));
    student = byEmail.get("student@patrex.local")!;
    teacher = byEmail.get("teacher@patrex.local")!;
    teacherMeca = byEmail.get("teacher.meca@patrex.local")!;
    atsService = byEmail.get("ats@patrex.local")!;
    atsMeca = byEmail.get("ats.meca@patrex.local")!;
    deptInfo = byEmail.get("dept.info@patrex.local")!;
    faculty = byEmail.get("faculty@patrex.local")!;
    rectorate = byEmail.get("rectorate@patrex.local")!;
    labDir = byEmail.get("lab.dir@patrex.local")!;

    const r1 = await prisma.room.findUnique({ where: { code: "A1-101" } });
    const r2 = await prisma.room.findUnique({ where: { code: "AMPHI-A" } });
    const r3 = await prisma.room.findUnique({ where: { code: "B1-204" } });
    const r4 = await prisma.room.findUnique({ where: { code: "A2-204" } });
    roomInfoFreeUseId = r1!.id;
    roomInfoNoFreeUseId = r2!.id;
    roomLabIaId = r3!.id;
    roomMecaId = r4!.id;

    // Clean any leftovers on test dates 2027-03-*
    await prisma.reservation.deleteMany({
      where: { startTime: { gte: new Date("2027-03-01T00:00:00Z") } },
    });
    await prisma.maintenanceTicket.deleteMany({
      where: { description: { startsWith: "[TEST]" } },
    });
  });

  afterAll(async () => {
    await prisma.reservation.deleteMany({
      where: { startTime: { gte: new Date("2027-03-01T00:00:00Z") } },
    });
    await prisma.maintenanceTicket.deleteMany({
      where: { description: { startsWith: "[TEST]" } },
    });
    await prisma.$disconnect();
    if (embeddedPg) {
      await embeddedPg.stop();
    }
  });

  it("1. Enforces server-side RBAC & organizational scope across all 7 roles", async () => {
    const infoRoom = await prisma.room.findUniqueOrThrow({ where: { id: roomInfoFreeUseId } });
    const mecaRoom = await prisma.room.findUniqueOrThrow({ where: { id: roomMecaId } });
    const labRoom = await prisma.room.findUniqueOrThrow({ where: { id: roomLabIaId } });

    // Student & Teacher restrictions
    expect(canApproveReservation(student, infoRoom)).toBe(false);
    expect(canApproveReservation(teacher, infoRoom)).toBe(false);
    expect(canManageMaintenance(student, infoRoom)).toBe(false);
    expect(canManageMaintenance(teacher, infoRoom)).toBe(false);
    expect(canViewMaintenanceCosts(student, infoRoom)).toBe(false);
    expect(canViewMaintenanceCosts(teacher, infoRoom)).toBe(false);
    expect(canRequestUsageType(student, "EXAM", infoRoom).allowed).toBe(false);
    expect(canRequestUsageType(student, "FREE_USE", { freeUseEligible: false, responsibleUnitId: infoRoom.responsibleUnitId }).allowed).toBe(false);
    expect(canRequestUsageType(student, "FREE_USE", infoRoom).allowed).toBe(true);

    // Scoped ATS (atsMeca cannot manage Info room, can manage Meca room)
    expect(canCreateOrEditRoom(atsMeca, infoRoom)).toBe(false);
    expect(canManageMaintenance(atsMeca, infoRoom)).toBe(false);
    expect(canManageMaintenance(atsMeca, mecaRoom)).toBe(true);
    expect(canManageMaintenance(atsService, infoRoom)).toBe(true);

    // Dept Head scope
    expect(canApproveReservation(deptInfo, infoRoom)).toBe(true);
    expect(canApproveReservation(deptInfo, mecaRoom)).toBe(false);

    // Lab Director limited to own lab
    expect(canApproveReservation(labDir, labRoom)).toBe(true);
    expect(canApproveReservation(labDir, infoRoom)).toBe(false);
    expect(canViewMaintenanceCosts(labDir, labRoom)).toBe(true);
    expect(canViewMaintenanceCosts(labDir, infoRoom)).toBe(false);

    // Priority settings restricted to Rectorate
    expect(canEditPrioritySettings(faculty)).toBe(false);
    expect(canEditPrioritySettings(atsService)).toBe(false);
    expect(canEditPrioritySettings(rectorate)).toBe(true);

    // API rejection test: student requesting non-free-use room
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

  it("2. Validates capacity and required equipment on the server", async () => {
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
      roomId: roomInfoFreeUseId, // does not have lab_benches or videoconf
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

  it("3. Allows adjacent [09:00, 11:00) and [11:00, 13:00) slots and rejects overlapping with 3+ alternatives", async () => {
    const slot1 = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY}T09:00:00+01:00`),
      endTime: new Date(`${TEST_DAY}T11:00:00+01:00`),
      purpose: "Cours Mathématiques",
      usageType: "REGULAR_CLASS",
      headcount: 40,
      requiredEquipment: ["projector"],
    });
    expect(slot1.ok).toBe(true);
    expect((slot1.data!.reservation as { status: string }).status).toBe("CONFIRMED");

    // Adjacent slot starting at exact endTime 11:00 -> must succeed!
    const adjacent = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY}T11:00:00+01:00`),
      endTime: new Date(`${TEST_DAY}T13:00:00+01:00`),
      purpose: "Cours Adjacent 11h-13h",
      usageType: "REGULAR_CLASS",
      headcount: 40,
      requiredEquipment: ["projector"],
    });
    expect(adjacent.ok).toBe(true);

    // Overlapping student request -> must fail with 409 and >= 3 compatible alternatives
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

  it("4. Serializes two parallel confirmation requests (at most one succeeds)", async () => {
    const reqA = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date(`${TEST_DAY}T14:00:00+01:00`),
      endTime: new Date(`${TEST_DAY}T16:00:00+01:00`),
      purpose: "Parallel Req A",
      usageType: "MEETING", // requires manual confirmation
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

    const [resA, resB] = await Promise.all([
      decideReservation({ actor: faculty, reservationId: idA, decision: "CONFIRM" }),
      decideReservation({ actor: faculty, reservationId: idB, decision: "CONFIRM" }),
    ]);

    const okCount = [resA.ok, resB.ok].filter(Boolean).length;
    expect(okCount).toBe(1);
    const failed = resA.ok ? resB : resA;
    expect(failed.status).toBe(409);
  });

  it("5. Priority & Arbitration: Exam overlapping Meeting triggers Faculty arbitration & atomic displacement", async () => {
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
      actor: faculty,
      reservationId: meetingId,
      decision: "CONFIRM",
    });
    expect(confMeeting.ok).toBe(true);

    // Exam from Info Dept overlaps Meeting from Meca Dept -> must trigger arbitration, NOT silently cancel!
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
    // Meeting must STILL be CONFIRMED before Faculty resolves arbitration
    const meetingBefore = await prisma.reservation.findUniqueOrThrow({ where: { id: meetingId } });
    expect(meetingBefore.status).toBe("CONFIRMED");

    // Dept head cannot arbitrate cross-department FACULTY scope
    const examRow = await prisma.reservation.findUniqueOrThrow({ where: { id: examId } });
    expect(examRow.arbitrationScope).toBe("FACULTY");
    const unauthorizedArb = await resolveArbitration({
      actor: deptInfo,
      challengingReservationId: examId,
      decision: "DISPLACE",
    });
    expect(unauthorizedArb.ok).toBe(false);
    expect(unauthorizedArb.status).toBe(403);

    // Faculty resolves arbitration -> atomic displacement
    const resolved = await resolveArbitration({
      actor: faculty,
      challengingReservationId: examId,
      decision: "DISPLACE",
      reason: "Examen prioritaire",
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

  it("6. Maintenance scheduling blocks new bookings, flags affected booking, and enforces acceptance before close", async () => {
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

    const ticketRes = await createMaintenanceTicket(student, {
      roomId: roomInfoFreeUseId,
      description: "[TEST] Panne climatiseur salle A1-101",
      urgency: "HIGH",
    });
    expect(ticketRes.ok).toBe(true);
    const ticketId = (ticketRes.data as { id: string }).id;

    // Concurrent booking vs maintenance scheduling on overlapping slot
    const [schedResult, newBookingDuringMaint] = await Promise.all([
      scheduleMaintenanceTicket(atsService, ticketId, {
        scheduledStart: new Date(`${TEST_DAY_2}T14:30:00+01:00`),
        scheduledEnd: new Date(`${TEST_DAY_2}T17:00:00+01:00`),
        providerType: "EXTERNAL",
        providerName: "ClimTech",
        quoteAmount: 30000,
      }),
      createReservation(teacher, {
        roomId: roomInfoFreeUseId,
        startTime: new Date(`${TEST_DAY_2}T16:00:00+01:00`),
        endTime: new Date(`${TEST_DAY_2}T17:00:00+01:00`),
        purpose: "Should be blocked by maintenance",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        requiredEquipment: [],
      }),
    ]);

    expect(schedResult.ok).toBe(true);
    // Note: if newBookingDuringMaint ran before lock, it gets flagged; if after, it gets blocked (409). Verify affected reservation is preserved & flagged!
    const existingAfterSched = await prisma.reservation.findUniqueOrThrow({ where: { id: resId } });
    expect(existingAfterSched.status).toBe("CONFIRMED"); // NOT silently deleted!
    expect(existingAfterSched.affectedByMaintenanceId).toBe(ticketId);

    // Subsequent booking during repair window must be blocked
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

    // Cannot close before acceptance
    const prematureClose = await transitionMaintenanceTicket(atsService, ticketId, {
      status: "CLOSED",
    });
    expect(prematureClose.ok).toBe(false);
    expect((prematureClose as { code?: string }).code).toBe("ACCEPT_BEFORE_CLOSE");

    // Accept then close succeeds
    const accepted = await transitionMaintenanceTicket(atsService, ticketId, {
      status: "ACCEPTED",
      actualCost: 28000,
    });
    expect(accepted.ok).toBe(true);
    const closed = await transitionMaintenanceTicket(atsService, ticketId, {
      status: "CLOSED",
    });
    expect(closed.ok).toBe(true);
    void newBookingDuringMaint;
  });

  it("7. Idempotent API retries do not create duplicate reservations", async () => {
    const key = `test-idem-${Date.now()}`;
    const first = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date("2027-03-20T09:00:00+01:00"),
      endTime: new Date("2027-03-20T11:00:00+01:00"),
      purpose: "R2 Idempotent Sync",
      usageType: "REGULAR_CLASS",
      headcount: 35,
      requiredEquipment: ["projector"],
      sourceSystem: "R2",
      idempotencyKey: key,
    });
    expect(first.ok).toBe(true);
    expect(first.status).toBe(201);

    const retry = await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date("2027-03-20T09:00:00+01:00"),
      endTime: new Date("2027-03-20T11:00:00+01:00"),
      purpose: "R2 Idempotent Sync",
      usageType: "REGULAR_CLASS",
      headcount: 35,
      requiredEquipment: ["projector"],
      sourceSystem: "R2",
      idempotencyKey: key,
    });
    expect(retry.ok).toBe(true);
    expect(retry.status).toBe(200);
    expect((retry.data!.reservation as { id: string }).id).toBe(
      (first.data!.reservation as { id: string }).id
    );
  });

  it("8. Recurring booking partial success books compatible dates and lists conflicts", async () => {
    // Seed a conflict on week 2 (2027-03-29)
    await createReservation(teacher, {
      roomId: roomInfoFreeUseId,
      startTime: new Date("2027-03-29T09:00:00+01:00"),
      endTime: new Date("2027-03-29T11:00:00+01:00"),
      purpose: "Existing Exam Week 2",
      usageType: "REGULAR_CLASS",
      headcount: 30,
      requiredEquipment: [],
    });

    const rec = await createWeeklyRecurrence(teacher, {
      roomId: roomInfoFreeUseId,
      startDate: "2027-03-22",
      endDate: "2027-04-05", // 3 Mondays: 03-22, 03-29 (conflict), 04-05
      startTimeStr: "09:00",
      endTimeStr: "11:00",
      usageType: "REGULAR_CLASS",
      purpose: "Cours Semestriel Algo",
      headcount: 30,
      requiredEquipment: [],
    });

    expect(rec.ok).toBe(true);
    const data = rec.data as { booked: unknown[]; conflicts: Array<{ date: string }> };
    expect(data.booked.length).toBe(2);
    expect(data.conflicts.length).toBe(1);
    expect(data.conflicts[0].date).toBe("2027-03-29");
  });

  it("9. Computes real monthly occupancy report and generates readable Arabic PDF buffer", async () => {
    const report = await computeMonthlyOccupancyReport({ month: "2027-03" });
    expect(report.totalRooms).toBeGreaterThanOrEqual(38);
    const pdfAr = await generateOccupancyPdf(report, "ar");
    expect(pdfAr.subarray(0, 5).toString("utf8")).toBe("%PDF-");
    expect(pdfAr.byteLength).toBeGreaterThan(1500);
  });
});
