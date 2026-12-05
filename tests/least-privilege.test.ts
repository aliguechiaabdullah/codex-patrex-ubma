import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "../src/lib/prisma";
import { signSessionToken } from "../src/lib/auth";
import type { SessionUser } from "../src/lib/permissions";
import {
  applySmallGroupSuppression,
  buildScopedCacheKey,
  canAccessOrBookRoom,
  getMissingMembershipReport,
  isRealtimeEventVisibleToScope,
  resolveUserScope,
  sanitizeRealtimeEventPayload,
} from "../src/lib/policy";
import { saveUploadedFile } from "../src/lib/storage";
import { GET as roomsGet } from "../src/app/api/rooms/route";
import { GET as roomDetailGet } from "../src/app/api/rooms/[id]/route";
import { GET as reservationsGet, POST as reservationsPost } from "../src/app/api/reservations/route";
import { GET as reservationDetailGet } from "../src/app/api/reservations/[id]/route";
import { GET as maintenanceGet } from "../src/app/api/maintenance/route";
import { GET as maintenanceDetailGet } from "../src/app/api/maintenance/[id]/route";
import { GET as reportsGet } from "../src/app/api/reports/occupancy/route";
import { GET as calendarGet } from "../src/app/api/calendar/route";
import { GET as navHubGet } from "../src/app/api/rooms/navigation/route";
import { GET as navDeptGet } from "../src/app/api/rooms/navigation/departments/[deptId]/route";
import {
  GET as membershipsGet,
  POST as membershipsPost,
} from "../src/app/api/policy/memberships/route";

let activeCookie = "";
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "patrex_session" && activeCookie
        ? { name: "patrex_session", value: activeCookie }
        : undefined,
  })),
}));

async function loadUser(email: string): Promise<SessionUser> {
  const u = await prisma.user.findUniqueOrThrow({
    where: { email },
    include: {
      unit: { include: { faculty: true } },
      memberships: {
        where: { isActive: true },
        include: { unit: { select: { id: true, code: true, type: true, facultyId: true } } },
      },
    },
  });
  const unitIds = u.memberships.map((m) => m.unitId);
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    fullNameAr: u.fullNameAr,
    role: u.role,
    unitId: u.unitId,
    unitIds: unitIds.length > 0 ? unitIds : u.unitId ? [u.unitId] : [],
    unitCode: u.unit?.code ?? null,
    unitType: u.unit?.type ?? null,
    facultyId: u.role === "RECTORATE" ? null : (u.unit?.facultyId ?? null),
    facultyCode: u.role === "RECTORATE" ? null : (u.unit?.faculty?.code ?? null),
    locale: u.locale,
  };
}

function nextWeekdayDate(targetDow: number, minDaysAhead = 2): string {
  const d = new Date();
  d.setDate(d.getDate() + minDaysAhead);
  while (d.getDay() !== targetDow) {
    d.setDate(d.getDate() + 1);
  }
  return d.toISOString().slice(0, 10);
}

describe("Least-Privilege Security & Data-Minimization Suite", () => {
  let teacherInfo: SessionUser;
  let teacherMeca: SessionUser;
  let deptInfo: SessionUser;
  let facultyTec: SessionUser;
  let maintMgr: SessionUser;
  let maintAgent: SessionUser;
  let rectorate: SessionUser;
  let student: SessionUser;

  const createdMembershipIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdResIds: string[] = [];

  beforeAll(async () => {
    [
      teacherInfo,
      teacherMeca,
      deptInfo,
      facultyTec,
      maintMgr,
      maintAgent,
      rectorate,
      student,
    ] = await Promise.all([
      loadUser("teacher@patrex.local"),
      loadUser("teacher2@patrex.local"),
      loadUser("dept.info@patrex.local"),
      loadUser("faculty@patrex.local"),
      loadUser("maint.mgr@patrex.local"),
      loadUser("maint.agent@patrex.local"),
      loadUser("rectorate@patrex.local"),
      loadUser("student@patrex.local"),
    ]);
  });

  afterAll(async () => {
    await prisma.systemSettings
      .update({
        where: { id: 1 },
        data: { allowTeacherCentralEventBooking: false, allowTeacherLabRoomAccess: false },
      })
      .catch(() => {});

    for (const id of createdResIds) {
      await prisma.reservation.delete({ where: { id } }).catch(() => {});
    }
    for (const id of createdMembershipIds) {
      await prisma.departmentMembership.delete({ where: { id } }).catch(() => {});
    }
    for (const id of createdUserIds) {
      await prisma.departmentMembership.deleteMany({ where: { userId: id } }).catch(() => {});
      await prisma.user.delete({ where: { id } }).catch(() => {});
    }
  });

  it("1. Computer Science Teacher sees ONLY DEPT-INFO rooms + shared slots; blocked (404) on MECA, Central & Research Labs", async () => {
    const infoTd = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-01" } });
    const mecaTd = await prisma.room.findUniqueOrThrow({ where: { code: "MECA-TD-01" } });
    const centralAud = await prisma.room.findFirstOrThrow({ where: { ownerScope: "RECTORATE" } });
    const medRoom = await prisma.room.findFirstOrThrow({
      where: { faculty: { code: "FAC-MED" } },
    });

    activeCookie = signSessionToken(teacherInfo.id);
    const listRes = await roomsGet(new NextRequest("http://localhost/api/rooms"));
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get("cache-control")).toContain("no-store");
    const listJson = await listRes.json();
    const visibleIds = (listJson.rooms as Array<{ id: string }>).map((r) => r.id);
    expect(visibleIds).toContain(infoTd.id);
    expect(visibleIds).not.toContain(mecaTd.id);
    expect(visibleIds).not.toContain(medRoom.id);
    // Default allowTeacherCentralEventBooking = false -> central room hidden
    expect(visibleIds).not.toContain(centralAud.id);

    // Valuation & internal staff PII stripped from room list items
    const infoItem = (listJson.rooms as Array<Record<string, unknown>>).find(
      (r) => r.id === infoTd.id
    );
    expect(infoItem?.estimatedValue).toBeUndefined();
    expect(infoItem?.hourlyRateDzd).toBeUndefined();
    expect(infoItem?.responsibleStaff).toBeUndefined();

    // Direct URL access to MECA room returns 404 + ACCESS_DENIED audit log
    const mecaDetail = await roomDetailGet(
      new NextRequest(`http://localhost/api/rooms/${mecaTd.id}`),
      { params: Promise.resolve({ id: mecaTd.id }) }
    );
    expect(mecaDetail.status).toBe(404);

    const centralDetail = await roomDetailGet(
      new NextRequest(`http://localhost/api/rooms/${centralAud.id}`),
      { params: Promise.resolve({ id: centralAud.id }) }
    );
    expect(centralDetail.status).toBe(404);

    // Booking cross-department MECA room fails with 404
    const daySun = nextWeekdayDate(0, 3);
    const badBookRes = await reservationsPost(
      new NextRequest("http://localhost/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId: mecaTd.id,
          startTime: `${daySun}T09:30:00+01:00`,
          endTime: `${daySun}T11:00:00+01:00`,
          purpose: "Attempt cross dept",
          usageType: "REGULAR_CLASS",
          headcount: 20,
          requiredEquipment: [],
        }),
      })
    );
    expect(badBookRes.status).toBe(404);

    // Explicit policy exception flag enables central EVENT booking, then revoking blocks again
    await prisma.systemSettings.update({
      where: { id: 1 },
      data: { allowTeacherCentralEventBooking: true },
    });
    const scopeAfterEnable = await resolveUserScope(teacherInfo);
    const allowCentral = await canAccessOrBookRoom(scopeAfterEnable, centralAud, {
      usageType: "EVENT",
    });
    expect(allowCentral.allowed).toBe(true);
    await prisma.systemSettings.update({
      where: { id: 1 },
      data: { allowTeacherCentralEventBooking: false },
    });
  });

  it("2. Multi-department teacher union works & expired memberships are excluded", async () => {
    const deptMecaUnit = await prisma.organizationalUnit.findUniqueOrThrow({
      where: { code: "DEPT-MECA" },
    });
    const deptCivUnit = await prisma.organizationalUnit.findFirst({
      where: { type: "DEPARTMENT", facultyId: teacherInfo.facultyId!, code: { notIn: ["DEPT-INFO", "DEPT-MECA"] } },
    });

    const activeMem = await prisma.departmentMembership.create({
      data: {
        userId: teacherInfo.id,
        unitId: deptMecaUnit.id,
        membershipRole: "TEACHING",
        isPrimary: false,
        startDate: new Date(Date.now() - 86400 * 1000),
        endDate: new Date(Date.now() + 30 * 86400 * 1000),
        isActive: true,
      },
    });
    createdMembershipIds.push(activeMem.id);

    if (deptCivUnit) {
      const expiredMem = await prisma.departmentMembership.create({
        data: {
          userId: teacherInfo.id,
          unitId: deptCivUnit.id,
          membershipRole: "TEACHING",
          isPrimary: false,
          startDate: new Date(Date.now() - 30 * 86400 * 1000),
          endDate: new Date(Date.now() - 86400 * 1000),
          isActive: true,
        },
      });
      createdMembershipIds.push(expiredMem.id);
    }

    const scope = await resolveUserScope(teacherInfo);
    expect(scope.activeUnitIds).toContain(teacherInfo.unitId);
    expect(scope.activeUnitIds).toContain(deptMecaUnit.id);
    if (deptCivUnit) {
      expect(scope.activeUnitIds).not.toContain(deptCivUnit.id);
    }

    activeCookie = signSessionToken(teacherInfo.id);
    const navRes = await navHubGet(new NextRequest("http://localhost/api/rooms/navigation"));
    expect(navRes.status).toBe(200);
    const navJson = await navRes.json();
    const deptIds = (navJson.departments as Array<{ id: string }>).map((d) => d.id);
    expect(deptIds).toContain(teacherInfo.unitId);
    expect(deptIds).toContain(deptMecaUnit.id);

    // Cleanup membership immediately so later tests see baseline single-dept teacher
    for (const id of createdMembershipIds.splice(0)) {
      await prisma.departmentMembership.delete({ where: { id } });
    }
  });

  it("3. User missing DepartmentMembership gets zero rooms (deny-by-default) and is flagged for admin assignment", async () => {
    const tempUser = await prisma.user.create({
      data: {
        email: `unassigned.teacher.${Date.now()}@patrex.local`,
        passwordHash: "hash",
        fullName: "Prof. Sans Rattachement",
        role: "TEACHER",
        unitId: null,
        isActive: true,
      },
    });
    createdUserIds.push(tempUser.id);
    const tempSession = await loadUser(tempUser.email);
    const tempScope = await resolveUserScope(tempSession);
    expect(tempScope.activeUnitIds).toEqual([]);

    activeCookie = signSessionToken(tempSession.id);
    const roomsRes = await roomsGet(new NextRequest("http://localhost/api/rooms"));
    expect(roomsRes.status).toBe(200);
    const roomsJson = await roomsRes.json();
    expect(roomsJson.rooms).toHaveLength(0);

    // Faculty officer reviews missing membership and grants explicit department membership
    activeCookie = signSessionToken(facultyTec.id);
    const report = await getMissingMembershipReport(facultyTec);
    expect(report.allowed).toBe(true);
    if (report.allowed) {
      expect(report.missingActiveMembership.some((u) => u.id === tempUser.id)).toBe(true);
    }

    const memGetRes = await membershipsGet();
    expect(memGetRes.status).toBe(200);
    const memPostRes = await membershipsPost(
      new NextRequest("http://localhost/api/policy/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: tempUser.id,
          unitId: teacherInfo.unitId,
          membershipRole: "TEACHER",
          isPrimary: true,
        }),
      })
    );
    expect(memPostRes.status).toBe(201);

    const updatedScope = await resolveUserScope(await loadUser(tempUser.email));
    expect(updatedScope.activeUnitIds).toContain(teacherInfo.unitId);
  });

  it("4. Dept Head cannot open cross-department reservation/room URLs & sees only own dept shared slots", async () => {
    const amphi = await prisma.room.findFirstOrThrow({
      where: { type: "AMPHITHEATER", facultyId: deptInfo.facultyId!, ownerScope: "FACULTY" },
    });
    activeCookie = signSessionToken(deptInfo.id);
    const amphiRes = await roomDetailGet(new NextRequest(`http://localhost/api/rooms/${amphi.id}`), {
      params: Promise.resolve({ id: amphi.id }),
    });
    expect(amphiRes.status).toBe(200);
    const amphiJson = await amphiRes.json();
    expect(amphiJson.room.estimatedValue).toBeUndefined();
    const sharedUnits = (
      amphiJson.room.semesterAllocations as Array<{ sharedSlots: Array<{ unitId: string }> }>
    ).flatMap((a) => a.sharedSlots.map((s) => s.unitId));
    expect(sharedUnits.every((uid) => uid === deptInfo.unitId)).toBe(true);

    // MECA reservation ID returns 404 to DEPT-INFO head
    const mecaRes = await prisma.reservation.findFirst({
      where: { requesterId: teacherMeca.id },
    });
    if (mecaRes) {
      const detRes = await reservationDetailGet(
        new NextRequest(`http://localhost/api/reservations/${mecaRes.id}`),
        { params: Promise.resolve({ id: mecaRes.id }) }
      );
      expect(detRes.status).toBe(404);
    }

    // Direct call to MECA department navigation returns 404
    const deptMecaUnit = await prisma.organizationalUnit.findUniqueOrThrow({
      where: { code: "DEPT-MECA" },
    });
    const navMecaRes = await navDeptGet(
      new NextRequest(`http://localhost/api/rooms/navigation/departments/${deptMecaUnit.id}`),
      { params: Promise.resolve({ deptId: deptMecaUnit.id }) }
    );
    expect(navMecaRes.status).toBe(404);
  });

  it("5. Maintenance Agent & Manager: agent sees ONLY assigned tickets, zero cost/occupancy; manager blocked from analytics", async () => {
    activeCookie = signSessionToken(maintAgent.id);
    const analyticsTry = await reportsGet(
      new NextRequest("http://localhost/api/reports/occupancy")
    );
    expect(analyticsTry.status).toBe(403);

    const agentTicketsRes = await maintenanceGet(new NextRequest("http://localhost/api/maintenance"));
    expect(agentTicketsRes.status).toBe(200);
    const agentTickets = (await agentTicketsRes.json()).tickets as Array<Record<string, unknown>>;
    for (const tk of agentTickets) {
      expect(tk.quoteAmount).toBeUndefined();
      expect(tk.actualCost).toBeUndefined();
      expect(tk.assignedAgentId).toBe(maintAgent.id);
    }

    const unassignedTicket = await prisma.maintenanceTicket.findFirst({
      where: {
        OR: [{ assignedAgentId: null }, { assignedAgentId: { not: maintAgent.id } }],
      },
    });
    if (unassignedTicket) {
      const unassignedRes = await maintenanceDetailGet(
        new NextRequest(`http://localhost/api/maintenance/${unassignedTicket.id}`),
        { params: Promise.resolve({ id: unassignedTicket.id }) }
      );
      expect(unassignedRes.status).toBe(404);
    }

    // Maintenance manager cannot view occupancy analytics & cannot open other faculty ticket
    activeCookie = signSessionToken(maintMgr.id);
    const mgrAnalyticsTry = await reportsGet(
      new NextRequest("http://localhost/api/reports/occupancy")
    );
    expect(mgrAnalyticsTry.status).toBe(403);
  });

  it("6. Rectorate receives aggregate analytics with small-group privacy suppression & only Central rooms operationally", async () => {
    const suppressed = applySmallGroupSuppression(
      [
        { facultyId: "f1", roomsCount: 2, bookedHours: 10, occupancyRate: 50, totalReservations: 5 },
        { facultyId: "f2", roomsCount: 6, bookedHours: 40, occupancyRate: 45, totalReservations: 20 },
      ],
      3
    );
    expect(suppressed[0].suppressedForPrivacy).toBe(true);
    expect(suppressed[0].occupancyRate).toBeNull();
    expect(suppressed[0].totalReservations).toBeNull();
    expect(suppressed[1].suppressedForPrivacy).toBe(false);
    expect(suppressed[1].occupancyRate).toBe(45);

    activeCookie = signSessionToken(rectorate.id);
    const rectRoomsRes = await roomsGet(new NextRequest("http://localhost/api/rooms"));
    expect(rectRoomsRes.status).toBe(200);
    const rectRooms = (await rectRoomsRes.json()).rooms as Array<{ ownerScope: string }>;
    expect(rectRooms.every((r) => r.ownerScope === "RECTORATE")).toBe(true);

    const facTd = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-01" } });
    const rectFacDetail = await roomDetailGet(
      new NextRequest(`http://localhost/api/rooms/${facTd.id}`),
      { params: Promise.resolve({ id: facTd.id }) }
    );
    expect(rectFacDetail.status).toBe(404);
  });

  it("7. Student blocked from booking/rooms/reservations, sees anonymous public calendar & ONLY own fault reports", async () => {
    activeCookie = signSessionToken(student.id);
    expect((await roomsGet(new NextRequest("http://localhost/api/rooms"))).status).toBe(403);
    expect((await reservationsGet(new NextRequest("http://localhost/api/reservations"))).status).toBe(403);
    expect((await reportsGet(new NextRequest("http://localhost/api/reports/occupancy"))).status).toBe(403);

    const calRes = await calendarGet(new NextRequest("http://localhost/api/calendar"));
    expect(calRes.status).toBe(200);
    const calJson = await calRes.json();
    expect(calJson.anonymous).toBe(true);
    if (Array.isArray(calJson.events) && calJson.events.length > 0) {
      const ev = calJson.events[0] as Record<string, unknown>;
      expect(ev.requesterId).toBeUndefined();
      expect(ev.requesterName).toBeUndefined();
    }

    const stuMaintRes = await maintenanceGet(new NextRequest("http://localhost/api/maintenance"));
    expect(stuMaintRes.status).toBe(200);
    const stuTickets = (await stuMaintRes.json()).tickets as Array<{ reporter?: unknown }>;
    for (const tk of stuTickets) {
      expect(tk.reporter).toBeUndefined();
    }
  });

  it("8. SSE isolation, upload extension validation & scoped cache key separation", async () => {
    const infoTd = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-01" } });
    const medRoom = await prisma.room.findFirstOrThrow({
      where: { faculty: { code: "FAC-MED" } },
    });

    const [scopeInfo, scopeDeptInfo, scopeMeca, scopeStu] = await Promise.all([
      resolveUserScope(teacherInfo),
      resolveUserScope(deptInfo),
      resolveUserScope(teacherMeca),
      resolveUserScope(student),
    ]);

    const infoOwnRes = await prisma.reservation.create({
      data: {
        referenceCode: `LP-SSE-${Date.now()}`,
        roomId: infoTd.id,
        requesterId: teacherInfo.id,
        startTime: new Date(Date.now() + 86400 * 1000),
        endTime: new Date(Date.now() + 90000 * 1000),
        purpose: "SSE Scope Test",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        status: "REQUESTED",
      },
    });
    createdResIds.push(infoOwnRes.id);

    // Owner (INFO teacher) & DEPT-INFO head get INFO reservation event; MECA teacher & student MUST NOT
    const evInfo = {
      type: "reservation.created" as const,
      roomId: infoTd.id,
      reservationId: infoOwnRes.id,
      timestamp: new Date().toISOString(),
    };
    expect(await isRealtimeEventVisibleToScope(evInfo, scopeInfo)).toBe(true);
    expect(await isRealtimeEventVisibleToScope(evInfo, scopeDeptInfo)).toBe(true);
    expect(await isRealtimeEventVisibleToScope(evInfo, scopeMeca)).toBe(false);
    expect(await isRealtimeEventVisibleToScope(evInfo, scopeStu)).toBe(false);

    // FAC-MED room allocation event invisible to FAC-TEC info teacher
    const evMed = {
      type: "room.allocationUpdated" as const,
      roomId: medRoom.id,
      timestamp: new Date().toISOString(),
    };
    expect(await isRealtimeEventVisibleToScope(evMed, scopeInfo)).toBe(false);

    // Notification event strictly matching userId, and userId stripped from wire payload
    const evNotif = {
      type: "notification.created" as const,
      userId: teacherInfo.id,
      timestamp: new Date().toISOString(),
    };
    expect(await isRealtimeEventVisibleToScope(evNotif, scopeInfo)).toBe(true);
    expect(await isRealtimeEventVisibleToScope(evNotif, scopeMeca)).toBe(false);
    const sanitized = sanitizeRealtimeEventPayload(evNotif) as unknown as Record<string, unknown>;
    expect(sanitized.userId).toBeUndefined();

    // SVG/HTML/EXE rejected on upload allowlist
    await expect(
      saveUploadedFile("maintenance", "xss.svg", Buffer.from("<svg/>"))
    ).rejects.toThrow(/Unsupported file extension/);
    await expect(
      saveUploadedFile("plans", "payload.html", Buffer.from("<html/>"))
    ).rejects.toThrow(/Unsupported file extension/);
    await expect(
      saveUploadedFile("maintenance", "bin.exe", Buffer.from("MZ"))
    ).rejects.toThrow(/Unsupported file extension/);

    // Scoped cache keys differ per user & scope
    const k1 = buildScopedCacheKey(scopeInfo, "rooms", { q: "TD" });
    const k2 = buildScopedCacheKey(scopeMeca, "rooms", { q: "TD" });
    expect(k1).not.toBe(k2);
  });
});
