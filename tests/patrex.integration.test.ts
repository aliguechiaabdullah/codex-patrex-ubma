import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  canActAsResolvedRoomManager,
  canAllocateRoom,
  canArbitrateReservation,
  canApproveReservation,
  canManageMaintenance,
  canRequestUsageType,
  canScheduleMaintenance,
  canViewMaintenanceCosts,
  type SessionUser,
} from "../src/lib/permissions";
import { createReservation } from "../src/lib/services/reservations";
import { getAlgiersDateParts, addDaysToDateStr, parseAlgiersDateTime } from "../src/lib/services/calendar";
import { getCampusNow } from "../src/lib/clock";

const prisma = new PrismaClient();

async function loadSessionUser(email: string): Promise<SessionUser> {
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

function nextSundayDateStr(daysOffset = 5): string {
  const base = getAlgiersDateParts(new Date(Date.now() + daysOffset * 86400_000)).dateStr;
  for (let i = 0; i < 7; i++) {
    const dStr = addDaysToDateStr(base, i);
    const dow = getAlgiersDateParts(parseAlgiersDateTime(dStr, "10:00")).dayOfWeek;
    if (dow === 0) return dStr;
  }
  return base;
}

describe("Patrex R13 v2.0 Role Matrix & Concurrency Integration", () => {
  let student: SessionUser;
  let teacher: SessionUser;
  let deptInfo: SessionUser;
  let deptMeca: SessionUser;
  let facultyTec: SessionUser;
  let roomMgr: SessionUser;
  let maintMgr: SessionUser;
  let maintAgent: SessionUser;
  let rectorate: SessionUser;

  const createdResIds: string[] = [];

  beforeAll(async () => {
    student = await loadSessionUser("student@patrex.local");
    teacher = await loadSessionUser("teacher@patrex.local");
    deptInfo = await loadSessionUser("dept.info@patrex.local");
    deptMeca = await loadSessionUser("dept.meca@patrex.local");
    facultyTec = await loadSessionUser("faculty@patrex.local");
    roomMgr = await loadSessionUser("room.mgr@patrex.local");
    maintMgr = await loadSessionUser("maint.mgr@patrex.local");
    maintAgent = await loadSessionUser("maint.agent@patrex.local");
    rectorate = await loadSessionUser("rectorate@patrex.local");
  });

  afterAll(async () => {
    if (createdResIds.length > 0) {
      await prisma.reservation.deleteMany({ where: { id: { in: createdResIds } } });
    }
    await prisma.$disconnect();
  });

  it("1. Enforces R13 v2.0 RBAC split (A1/A2/A3/N1/N2/N3) & non-self-approval", async () => {
    const infoRoom = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-01" } });
    const mecaRoom = await prisma.room.findUniqueOrThrow({ where: { code: "MECA-TD-01" } });
    const poolRoom = await prisma.room.findUniqueOrThrow({ where: { code: "POOL-TEC-03" } });
    const centralRoom = await prisma.room.findUniqueOrThrow({ where: { code: "RECT-AUD-01" } });

    // A1 Student NEVER permitted to book
    expect(canRequestUsageType(student, "FREE_USE", infoRoom).allowed).toBe(false);
    expect(canRequestUsageType(student, "EXAM", infoRoom).allowed).toBe(false);

    // Maintenance roles NEVER book; only MAINTENANCE_MANAGER schedules
    expect(canRequestUsageType(maintMgr, "MEETING", infoRoom).allowed).toBe(false);
    expect(canScheduleMaintenance(maintMgr, infoRoom)).toBe(true);
    expect(canScheduleMaintenance(maintAgent, infoRoom)).toBe(false);
    expect(canScheduleMaintenance(roomMgr, infoRoom)).toBe(false);
    expect(canManageMaintenance(maintAgent, infoRoom)).toBe(true);
    expect(canViewMaintenanceCosts(student, infoRoom)).toBe(false);
    expect(canViewMaintenanceCosts(facultyTec, infoRoom)).toBe(true);

    // RG-03 Room manager routing
    expect(canApproveReservation(deptInfo, infoRoom, teacher.id)).toBe(true);
    expect(canApproveReservation(deptInfo, mecaRoom, teacher.id)).toBe(false);
    expect(canApproveReservation(deptInfo, infoRoom, deptInfo.id)).toBe(false); // Self-approval forbidden!
    expect(canApproveReservation(roomMgr, poolRoom, teacher.id)).toBe(true);
    expect(canApproveReservation(facultyTec, poolRoom, teacher.id)).toBe(false);
    expect(canApproveReservation(rectorate, centralRoom, teacher.id)).toBe(true);
    expect(canApproveReservation(rectorate, centralRoom, rectorate.id)).toBe(false);

    // Cross-department arbitration belongs exclusively to Faculty N2
    expect(canArbitrateReservation(facultyTec, "N2_CROSS_DEPT", infoRoom, teacher.id)).toBe(true);
    expect(canArbitrateReservation(deptInfo, "N2_CROSS_DEPT", infoRoom, teacher.id)).toBe(false);

    // Faculty cannot allocate another faculty's room
    const medRoom = await prisma.room.findUniqueOrThrow({ where: { code: "MED-TD-01" } });
    expect(canAllocateRoom(facultyTec, medRoom).allowed).toBe(false);
    expect(
      canActAsResolvedRoomManager(
        deptMeca,
        { kind: "DEPT_HEAD", unitId: deptInfo.unitId, facultyId: deptInfo.facultyId },
        teacher.id
      ).allowed
    ).toBe(false);
  });

  it("2. PostgreSQL advisory lock + EXCLUDE GIST blocks simultaneous overlapping CONFIRMED bookings", async () => {
    const sun = nextSundayDateStr(6);
    const infoRoom = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-05" } });
    const startTime = parseAlgiersDateTime(sun, "08:00");
    const endTime = parseAlgiersDateTime(sun, "09:30");

    // Two concurrent R2 trusted auto-confirmed creates on same room/slot: strictly 1 succeeds, 1 rejects 409!
    const [r1, r2] = await Promise.all([
      createReservation(
        teacher,
        {
          roomId: infoRoom.id,
          startTime,
          endTime,
          purpose: "Concurrency Test A",
          usageType: "REGULAR_CLASS",
          headcount: 25,
          requiredEquipment: [],
          sourceSystem: "R2",
          idempotencyKey: `conc-a-${Date.now()}`,
        },
        { isApiClient: true }
      ),
      createReservation(
        teacher,
        {
          roomId: infoRoom.id,
          startTime,
          endTime,
          purpose: "Concurrency Test B",
          usageType: "REGULAR_CLASS",
          headcount: 25,
          requiredEquipment: [],
          sourceSystem: "R2",
          idempotencyKey: `conc-b-${Date.now()}`,
        },
        { isApiClient: true }
      ),
    ]);

    if (r1.ok) createdResIds.push((r1.data!.reservation as { id: string }).id);
    if (r2.ok) createdResIds.push((r2.data!.reservation as { id: string }).id);

    expect([r1.ok, r2.ok].filter(Boolean).length).toBe(1);
    const failed = r1.ok ? r2 : r1;
    expect(failed.status).toBe(409);
  });

  it("3. Campus clock helper returns valid Date", async () => {
    const now = await getCampusNow();
    expect(now).toBeInstanceOf(Date);
    expect(Number.isNaN(now.getTime())).toBe(false);
  });
});
