import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import type { SessionUser } from "../src/lib/permissions";
import { signSessionToken } from "../src/lib/auth";
import { addDaysToDateStr, getAlgiersDateParts } from "../src/lib/services/calendar";
import {
  getCentralRectorateRooms,
  getDepartmentBuildingRooms,
  getDepartmentBuildings,
  getRoomsDepartmentsHub,
  getUnassignedFacultyRooms,
} from "../src/lib/services/rooms-navigation";
import { GET as navHubGet } from "../src/app/api/rooms/navigation/route";
import { GET as navDeptGet } from "../src/app/api/rooms/navigation/departments/[deptId]/route";
import { GET as navBldGet } from "../src/app/api/rooms/navigation/departments/[deptId]/buildings/[buildingId]/route";
import { GET as navUnassignedGet } from "../src/app/api/rooms/navigation/unassigned/route";
import { GET as navCentralGet } from "../src/app/api/rooms/navigation/central/route";
import { GET as roomDetailGet } from "../src/app/api/rooms/[id]/route";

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

function nextWeekdayDateStr(targetDow: number, minDaysAhead = 2): string {
  const today = getAlgiersDateParts(new Date()).dateStr;
  for (let d = minDaysAhead; d <= minDaysAhead + 14; d++) {
    const candidate = addDaysToDateStr(today, d);
    const dow = getAlgiersDateParts(new Date(`${candidate}T12:00:00+01:00`)).dayOfWeek;
    if (dow === targetDow) return candidate;
  }
  return today;
}

describe("Hierarchical Rooms Navigation & Scoping Suite", () => {
  let deptInfoUser: SessionUser;
  let deptMecaUser: SessionUser;
  let facultyUser: SessionUser;
  let roomMgrUser: SessionUser;
  let maintUser: SessionUser;
  let rectorateUser: SessionUser;
  let teacherUser: SessionUser;
  let studentUser: SessionUser;

  let deptInfo: { id: string; facultyId: string };
  let deptMeca: { id: string; facultyId: string };
  let deptMed: { id: string; facultyId: string };
  let bldAmphi: { id: string };
  let bldInfo: { id: string };
  let bldMeca: { id: string };
  let amphi1: { id: string };
  let poolUnassigned3: { id: string };
  let infoTd1: { id: string };
  let mecaTd1: { id: string };
  let centralAud: { id: string };
  let draftSem: { id: string };
  let activeSem: { id: string };

  let tempInactiveRoomId = "";
  let tempDraftRoomId = "";

  beforeAll(async () => {
    [
      deptInfoUser,
      deptMecaUser,
      facultyUser,
      roomMgrUser,
      maintUser,
      rectorateUser,
      teacherUser,
      studentUser,
    ] = await Promise.all([
      loadUser("dept.info@patrex.local"),
      loadUser("dept.meca@patrex.local"),
      loadUser("faculty@patrex.local"),
      loadUser("room.mgr@patrex.local"),
      loadUser("maint.mgr@patrex.local"),
      loadUser("rectorate@patrex.local"),
      loadUser("teacher@patrex.local"),
      loadUser("student@patrex.local"),
    ]);

    deptInfo = await prisma.organizationalUnit.findUniqueOrThrow({ where: { code: "DEPT-INFO" } });
    deptMeca = await prisma.organizationalUnit.findUniqueOrThrow({ where: { code: "DEPT-MECA" } });
    deptMed = await prisma.organizationalUnit.findUniqueOrThrow({ where: { code: "DEPT-MED" } });

    bldAmphi = await prisma.building.findUniqueOrThrow({ where: { code: "TEC-AMPHI" } });
    bldInfo = await prisma.building.findUniqueOrThrow({ where: { code: "TEC-INFO" } });
    bldMeca = await prisma.building.findUniqueOrThrow({ where: { code: "TEC-MECA" } });

    amphi1 = await prisma.room.findUniqueOrThrow({ where: { code: "AMPHI-1" } });
    poolUnassigned3 = await prisma.room.findUniqueOrThrow({ where: { code: "POOL-TEC-03" } });
    infoTd1 = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-01" } });
    mecaTd1 = await prisma.room.findUniqueOrThrow({ where: { code: "MECA-TD-01" } });
    centralAud = await prisma.room.findUniqueOrThrow({ where: { code: "RECT-AUD-01" } });

    activeSem = await prisma.academicSemester.findUniqueOrThrow({ where: { code: "2026-S1" } });
    draftSem = await prisma.academicSemester.findUniqueOrThrow({ where: { code: "2026-S2" } });

    const infoBlock = await prisma.block.findFirstOrThrow({ where: { buildingId: bldInfo.id } });
    const infoFloor = await prisma.floor.findFirstOrThrow({ where: { blockId: infoBlock.id } });

    // Seed temporary INACTIVE room assigned to DEPT-INFO to verify Teacher cannot see unrequestable rooms
    const createdInactive = await prisma.room.create({
      data: {
        code: "NAV-INACT-99",
        name: "Salle Inactive Test Nav",
        nameEn: "Inactive Nav Test Room",
        nameAr: "قاعة اختبار غير نشطة",
        type: "TD_TP",
        ownerScope: "FACULTY",
        facultyId: deptInfo.facultyId,
        buildingId: bldInfo.id,
        blockId: infoBlock.id,
        floorId: infoFloor.id,
        normalCapacity: 30,
        maxCapacity: 30,
        examCapacity: 15,
        responsibleUnitId: deptInfo.id,
        status: "INACTIVE",
        areaSqm: 50,
      },
    });
    tempInactiveRoomId = createdInactive.id;

    await prisma.semesterRoomAllocation.create({
      data: {
        semesterId: activeSem.id,
        roomId: createdInactive.id,
        assignedUnitId: deptInfo.id,
        isShared: false,
        status: "PUBLISHED",
      },
    });

    // Seed temporary room with a DRAFT allocation to DEPT-INFO inside TEC-AMPHI -> must NOT appear under DEPT-INFO
    const amphiBlock = await prisma.block.findFirstOrThrow({ where: { buildingId: bldAmphi.id } });
    const amphiFloor = await prisma.floor.findFirstOrThrow({ where: { blockId: amphiBlock.id } });
    const createdDraftRoom = await prisma.room.create({
      data: {
        code: "NAV-DRAFT-98",
        name: "Salle Brouillon Test Nav",
        nameEn: "Draft Allocation Nav Test Room",
        nameAr: "قاعة مسودة للاختبار",
        type: "TD_TP",
        ownerScope: "FACULTY",
        facultyId: deptInfo.facultyId,
        buildingId: bldAmphi.id,
        blockId: amphiBlock.id,
        floorId: amphiFloor.id,
        normalCapacity: 35,
        maxCapacity: 40,
        examCapacity: 17,
        responsibleUnitId: null,
        status: "AVAILABLE",
        areaSqm: 55,
      },
    });
    tempDraftRoomId = createdDraftRoom.id;

    await prisma.semesterRoomAllocation.create({
      data: {
        semesterId: activeSem.id,
        roomId: createdDraftRoom.id,
        assignedUnitId: deptInfo.id,
        isShared: false,
        status: "DRAFT",
      },
    });
  });

  afterAll(async () => {
    if (tempInactiveRoomId) {
      await prisma.room.delete({ where: { id: tempInactiveRoomId } }).catch(() => {});
    }
    if (tempDraftRoomId) {
      await prisma.room.delete({ where: { id: tempDraftRoomId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it("1. Two departments, shared amphitheatre (dept-only slots), unassigned & central separation, draft exclusion", async () => {
    // Faculty N2 sees all FAC-TEC departments + Unassigned count, never Draft allocations and never Central
    const hub = await getRoomsDepartmentsHub(facultyUser);
    expect(hub.ok).toBe(true);
    expect(hub.data?.selectedSemester?.id).toBe(activeSem.id);
    expect(hub.data?.semesters.some((s) => s.id === draftSem.id)).toBe(false);
    expect(hub.data?.unassignedCount).toBeGreaterThanOrEqual(2);
    expect(hub.data?.centralCount).toBeNull();

    const infoCard = hub.data?.departments.find((d) => d.id === deptInfo.id);
    const mecaCard = hub.data?.departments.find((d) => d.id === deptMeca.id);
    expect(infoCard).toBeDefined();
    expect(mecaCard).toBeDefined();
    expect(infoCard!.sharedRoomCount).toBe(1);
    expect(mecaCard!.sharedRoomCount).toBe(1);

    // Direct draft semester request is strictly rejected (404)
    const draftTry = await getRoomsDepartmentsHub(facultyUser, draftSem.id);
    expect(draftTry.ok).toBe(false);
    expect(draftTry.status).toBe(404);

    // DEPT-INFO -> Buildings shows TEC-AMPHI (from shared AMPHI-1) and TEC-INFO, NOT draft POOL-TEC-01's draft assignment
    const infoBlds = await getDepartmentBuildings(facultyUser, deptInfo.id, activeSem.id);
    expect(infoBlds.ok).toBe(true);
    const bldIds = infoBlds.data?.buildings.map((b) => b.id) ?? [];
    expect(bldIds).toContain(bldAmphi.id);
    expect(bldIds).toContain(bldInfo.id);
    const tecAmphiCard = infoBlds.data?.buildings.find((b) => b.id === bldAmphi.id);
    expect(tecAmphiCard).toBeDefined();

    // Verify NAV-DRAFT-98 (with DRAFT allocation to DEPT-INFO) NEVER appears in DEPT-INFO's TEC-AMPHI rooms!
    const monDate = nextWeekdayDateStr(1, 2); // Monday = day 1 (belongs to MECA, NOT INFO)
    const infoAmphiMon = await getDepartmentBuildingRooms({
      user: facultyUser,
      deptId: deptInfo.id,
      buildingId: bldAmphi.id,
      semesterId: activeSem.id,
      date: monDate,
      startTime: "09:00",
      endTime: "11:00",
    });
    expect(infoAmphiMon.ok).toBe(true);
    expect(infoAmphiMon.data?.rooms.some((r) => r.id === tempDraftRoomId)).toBe(false);
    const amphiForInfo = infoAmphiMon.data!.rooms.find((r) => r.id === amphi1.id);
    expect(amphiForInfo).toBeDefined();
    expect(amphiForInfo!.deptSharedSlots.every((s) => s.dayOfWeek === 0 || s.dayOfWeek === 2)).toBe(true);
    expect(amphiForInfo!.deptSharedSlots.length).toBe(2);
    // Monday is MECA's slot -> server MUST NOT show it as available to DEPT-INFO!
    expect(amphiForInfo!.availability.available).toBe(false);
    expect(amphiForInfo!.availability.status).toBe("OUTSIDE_DEPT_SLOT");
    expect(amphiForInfo!.availability.ruleId).toBe("RG-02");

    // Sunday is INFO's slot -> server MUST NOT show it as available to DEPT-MECA!
    const sunDateForMeca = nextWeekdayDateStr(0, 2);
    const mecaAmphiSun = await getDepartmentBuildingRooms({
      user: deptMecaUser,
      deptId: deptMeca.id,
      buildingId: bldAmphi.id,
      semesterId: activeSem.id,
      date: sunDateForMeca,
      startTime: "09:00",
      endTime: "11:00",
    });
    expect(mecaAmphiSun.ok).toBe(true);
    expect(mecaAmphiSun.data!.rooms[0].deptSharedSlots.every((s) => s.dayOfWeek === 1 || s.dayOfWeek === 3)).toBe(true);
    expect(mecaAmphiSun.data!.rooms[0].availability.available).toBe(false);
    expect(mecaAmphiSun.data!.rooms[0].availability.status).toBe("OUTSIDE_DEPT_SLOT");

    // Draft NAV-DRAFT-98 & Unassigned POOL-TEC-03 appear in Unassigned faculty rooms, never merged into DEPT-INFO
    const unassignedRes = await getUnassignedFacultyRooms({
      user: facultyUser,
      semesterId: activeSem.id,
    });
    expect(unassignedRes.ok).toBe(true);
    const unassignedIds = unassignedRes.data!.rooms.map((r) => r.id);
    expect(unassignedIds).toContain(tempDraftRoomId);
    expect(unassignedIds).toContain(poolUnassigned3.id);
    expect(unassignedIds).not.toContain(centralAud.id);
    expect(unassignedIds).not.toContain(infoTd1.id);

    // Central Rectorate rooms are separate entry for Rectorate / Teacher
    const centralRes = await getCentralRectorateRooms({ user: rectorateUser });
    expect(centralRes.ok).toBe(true);
    const centralIds = centralRes.data!.rooms.map((r) => r.id);
    expect(centralIds).toContain(centralAud.id);
    expect(centralIds).not.toContain(poolUnassigned3.id);
  });

  it("2. Direct URL & API scoping enforced for Dept Head, Faculty N2, Room Mgr, Maint, Rectorate, Teacher, Student", async () => {
    // A. DEPT_HEAD (DEPT-INFO) sees ONLY DEPT-INFO; blocked from DEPT-MECA, Unassigned, Central, and MECA Room
    mockedCookie = signSessionToken(deptInfoUser.id);
    const deptHubRes = await navHubGet(new NextRequest("http://localhost/api/rooms/navigation"));
    expect(deptHubRes.status).toBe(200);
    const deptHubJson = await deptHubRes.json();
    expect(deptHubJson.departments).toHaveLength(1);
    expect(deptHubJson.departments[0].id).toBe(deptInfo.id);
    expect(deptHubJson.unassignedCount).toBeNull();
    expect(deptHubJson.centralCount).toBeNull();

    const otherDeptRes = await navDeptGet(
      new NextRequest(`http://localhost/api/rooms/navigation/departments/${deptMeca.id}`),
      { params: Promise.resolve({ deptId: deptMeca.id }) }
    );
    expect(otherDeptRes.status).toBe(404);

    const otherBldRes = await navBldGet(
      new NextRequest(
        `http://localhost/api/rooms/navigation/departments/${deptMeca.id}/buildings/${bldMeca.id}`
      ),
      { params: Promise.resolve({ deptId: deptMeca.id, buildingId: bldMeca.id }) }
    );
    expect(otherBldRes.status).toBe(404);

    const deptUnassignedRes = await navUnassignedGet(
      new NextRequest("http://localhost/api/rooms/navigation/unassigned")
    );
    expect(deptUnassignedRes.status).toBe(403);

    const deptCentralRes = await navCentralGet(
      new NextRequest("http://localhost/api/rooms/navigation/central")
    );
    expect(deptCentralRes.status).toBe(403);

    const deptMecaRoomDetail = await roomDetailGet(
      new NextRequest(`http://localhost/api/rooms/${mecaTd1.id}`),
      { params: Promise.resolve({ id: mecaTd1.id }) }
    );
    expect(deptMecaRoomDetail.status).toBe(404);

    // Own shared AMPHI-1 room detail allowed for DEPT-INFO, and hides DEPT-MECA shared slots
    const deptInfoAmphiDetail = await roomDetailGet(
      new NextRequest(`http://localhost/api/rooms/${amphi1.id}`),
      { params: Promise.resolve({ id: amphi1.id }) }
    );
    expect(deptInfoAmphiDetail.status).toBe(200);
    const amphiDetailJson = await deptInfoAmphiDetail.json();
    const returnedSlotUnits = amphiDetailJson.room.semesterAllocations.flatMap(
      (a: { sharedSlots: Array<{ unitId: string }> }) => a.sharedSlots.map((s) => s.unitId)
    );
    expect(returnedSlotUnits.every((u: string) => u === deptInfo.id)).toBe(true);

    // B. FACULTY (N2) & FACULTY_ROOM_MANAGER blocked from other faculty & central rooms
    mockedCookie = signSessionToken(facultyUser.id);
    const otherFacDept = await navDeptGet(
      new NextRequest(`http://localhost/api/rooms/navigation/departments/${deptMed.id}`),
      { params: Promise.resolve({ deptId: deptMed.id }) }
    );
    expect(otherFacDept.status).toBe(404);
    const facCentral = await navCentralGet(
      new NextRequest("http://localhost/api/rooms/navigation/central")
    );
    expect(facCentral.status).toBe(403);

    mockedCookie = signSessionToken(roomMgrUser.id);
    const mgrCentral = await navCentralGet(
      new NextRequest("http://localhost/api/rooms/navigation/central")
    );
    expect(mgrCentral.status).toBe(403);

    // C. MAINTENANCE_MANAGER (FAC-TEC) scoped to FAC-TEC and has canBookThisRoom = false
    mockedCookie = signSessionToken(maintUser.id);
    const maintCentral = await navCentralGet(
      new NextRequest("http://localhost/api/rooms/navigation/central")
    );
    expect(maintCentral.status).toBe(403);
    const maintUnassigned = await getUnassignedFacultyRooms({ user: maintUser });
    expect(maintUnassigned.ok).toBe(true);
    expect(maintUnassigned.data!.rooms.every((r) => !r.canBookThisRoom)).toBe(true);

    // D. RECTORATE (N3) sees ONLY Central Rectorate scope (blocked from private departments & unassigned)
    mockedCookie = signSessionToken(rectorateUser.id);
    const rectHubRes = await navHubGet(new NextRequest("http://localhost/api/rooms/navigation"));
    expect(rectHubRes.status).toBe(200);
    const rectHubJson = await rectHubRes.json();
    expect(rectHubJson.departments).toEqual([]);
    expect(rectHubJson.unassignedCount).toBeNull();
    expect(rectHubJson.centralCount).toBeGreaterThanOrEqual(2);

    const rectDeptTry = await navDeptGet(
      new NextRequest(`http://localhost/api/rooms/navigation/departments/${deptInfo.id}`),
      { params: Promise.resolve({ deptId: deptInfo.id }) }
    );
    expect(rectDeptTry.status).toBe(404);
    const rectCentralRes = await navCentralGet(
      new NextRequest("http://localhost/api/rooms/navigation/central")
    );
    expect(rectCentralRes.status).toBe(200);
    const rectFacRoomDetail = await roomDetailGet(
      new NextRequest(`http://localhost/api/rooms/${infoTd1.id}`),
      { params: Promise.resolve({ id: infoTd1.id }) }
    );
    expect(rectFacRoomDetail.status).toBe(404);
    const rectCentralRoomDetail = await roomDetailGet(
      new NextRequest(`http://localhost/api/rooms/${centralAud.id}`),
      { params: Promise.resolve({ id: centralAud.id }) }
    );
    expect(rectCentralRoomDetail.status).toBe(200);

    // E. TEACHER sees only requestable rooms (INACTIVE room hidden)
    const teacherInfoRooms = await getDepartmentBuildingRooms({
      user: teacherUser,
      deptId: deptInfo.id,
      buildingId: bldInfo.id,
      semesterId: activeSem.id,
    });
    expect(teacherInfoRooms.ok).toBe(true);
    expect(teacherInfoRooms.data!.rooms.some((r) => r.id === tempInactiveRoomId)).toBe(false);

    mockedCookie = signSessionToken(teacherUser.id);
    const teacherInactiveDetail = await roomDetailGet(
      new NextRequest(`http://localhost/api/rooms/${tempInactiveRoomId}`),
      { params: Promise.resolve({ id: tempInactiveRoomId }) }
    );
    expect(teacherInactiveDetail.status).toBe(404);

    // F. STUDENT blocked from all rooms navigation booking APIs & detail endpoints (RG-09)
    mockedCookie = signSessionToken(studentUser.id);
    expect((await navHubGet(new NextRequest("http://localhost/api/rooms/navigation"))).status).toBe(
      403
    );
    expect(
      (
        await navDeptGet(
          new NextRequest(`http://localhost/api/rooms/navigation/departments/${deptInfo.id}`),
          { params: Promise.resolve({ deptId: deptInfo.id }) }
        )
      ).status
    ).toBe(403);
    expect(
      (await navUnassignedGet(new NextRequest("http://localhost/api/rooms/navigation/unassigned")))
        .status
    ).toBe(403);
    expect(
      (await navCentralGet(new NextRequest("http://localhost/api/rooms/navigation/central"))).status
    ).toBe(403);
    expect(
      (
        await roomDetailGet(new NextRequest(`http://localhost/api/rooms/${infoTd1.id}`), {
          params: Promise.resolve({ id: infoTd1.id }),
        })
      ).status
    ).toBe(404);
  });

  it("3. Server-side date/time & type filters evaluate closed hours, holidays, maintenance & conflicts", async () => {
    const fridayDate = nextWeekdayDateStr(5, 1);
    const friRes = await getDepartmentBuildingRooms({
      user: deptInfoUser,
      deptId: deptInfo.id,
      buildingId: bldInfo.id,
      semesterId: activeSem.id,
      date: fridayDate,
      startTime: "09:00",
      endTime: "11:00",
      type: "TEACHING_LAB",
    });
    expect(friRes.ok).toBe(true);
    expect(friRes.data!.rooms.every((r) => r.type === "TEACHING_LAB")).toBe(true);
    expect(
      friRes.data!.rooms.every(
        (r) => !r.availability.available && r.availability.status === "CLOSED"
      )
    ).toBe(true);

    // Also test a seeded HOLIDAY if present or late opening hours (19:00-20:00 -> CLOSED / RG-05)
    const sunDate = nextWeekdayDateStr(0, 2);
    const lateRes = await getDepartmentBuildingRooms({
      user: deptInfoUser,
      deptId: deptInfo.id,
      buildingId: bldInfo.id,
      semesterId: activeSem.id,
      date: sunDate,
      startTime: "19:00",
      endTime: "20:00",
    });
    expect(lateRes.ok).toBe(true);
    expect(
      lateRes.data!.rooms
        .filter((r) => r.id !== tempInactiveRoomId)
        .every(
          (r) => !r.availability.available && r.availability.code === "OUTSIDE_OPENING_HOURS"
        )
    ).toBe(true);

    // Seeded blocking maintenance on INFO-LAB-04 (status = MAINTENANCE)
    const maintRoomRes = lateRes.data!.rooms.find((r) => r.code === "INFO-LAB-04");
    expect(maintRoomRes).toBeDefined();

    // Check normal daytime slot -> INFO-LAB-04 shows MAINTENANCE (RG-14)
    const dayRes = await getDepartmentBuildingRooms({
      user: deptInfoUser,
      deptId: deptInfo.id,
      buildingId: bldInfo.id,
      semesterId: activeSem.id,
      date: sunDate,
      startTime: "09:00",
      endTime: "11:00",
    });
    const lab4 = dayRes.data!.rooms.find((r) => r.code === "INFO-LAB-04");
    expect(lab4).toBeDefined();
    expect(["MAINTENANCE", "HOLIDAY"]).toContain(lab4!.availability.status);

    // Explicitly verify RG-04 Holiday & RG-08 Confirmed Booking Conflict
    const testTue = nextWeekdayDateStr(2, 4);
    const holId = `HOL-NAV-TEST-${Date.now()}`;
    const conflictId = `RES-NAV-TEST-${Date.now()}`;
    await prisma.academicCalendarEntry.create({
      data: {
        id: holId,
        code: holId,
        title: "Vacance Test Nav",
        titleEn: "Nav Test Holiday",
        titleAr: "عطلة اختبار",
        type: "HOLIDAY",
        startDate: testTue,
        endDate: testTue,
        facultyId: null,
      },
    });
    try {
      const holRes = await getDepartmentBuildingRooms({
        user: deptInfoUser,
        deptId: deptInfo.id,
        buildingId: bldInfo.id,
        semesterId: activeSem.id,
        date: testTue,
        startTime: "09:00",
        endTime: "11:00",
      });
      const td1Hol = holRes.data!.rooms.find((r) => r.id === infoTd1.id);
      expect(td1Hol?.availability.available).toBe(false);
      expect(td1Hol?.availability.status).toBe("HOLIDAY");
      expect(td1Hol?.availability.ruleId).toBe("RG-04");
    } finally {
      await prisma.academicCalendarEntry.delete({ where: { id: holId } }).catch(() => {});
    }

    const testWed = nextWeekdayDateStr(3, 5);
    await prisma.reservation.create({
      data: {
        id: conflictId,
        referenceCode: conflictId,
        roomId: infoTd1.id,
        requesterId: teacherUser.id,
        startTime: new Date(`${testWed}T09:00:00+01:00`),
        endTime: new Date(`${testWed}T11:00:00+01:00`),
        purpose: "Conflit Test Nav",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        status: "CONFIRMED",
      },
    });
    try {
      const confRes = await getDepartmentBuildingRooms({
        user: deptInfoUser,
        deptId: deptInfo.id,
        buildingId: bldInfo.id,
        semesterId: activeSem.id,
        date: testWed,
        startTime: "09:30",
        endTime: "10:30",
      });
      const td1Conf = confRes.data!.rooms.find((r) => r.id === infoTd1.id);
      expect(td1Conf?.availability.available).toBe(false);
      expect(td1Conf?.availability.status).toBe("BOOKED");
      expect(td1Conf?.availability.ruleId).toBe("RG-08");
    } finally {
      await prisma.reservation.delete({ where: { id: conflictId } }).catch(() => {});
    }
  });
});
