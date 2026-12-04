import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "../src/lib/prisma";
import { signSessionToken } from "../src/lib/auth";
import type { SessionUser } from "../src/lib/permissions";
import {
  computeCampusAnalyticsDashboard,
  computeRatePct,
  computeVetusteMetrics,
  generateAnalyticsCsv,
  intersectIntervals,
  isRoomUnderused,
  mergeIntervals,
  subtractIntervals,
  sumMinutes,
} from "../src/lib/services/reports";
import { rankRoomsByCapacityFit } from "../src/lib/services/rooms";
import { createReservation, findCompatibleAlternatives, getSystemSettings } from "../src/lib/services/reservations";
import { GET as reportsGet } from "../src/app/api/reports/occupancy/route";

let activeCookieToken = "";
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "patrex_session" && activeCookieToken
        ? { name: "patrex_session", value: activeCookieToken }
        : undefined,
  })),
}));

async function loadSessionUser(email: string): Promise<SessionUser> {
  const u = await prisma.user.findUnique({
    where: { email },
    include: { unit: { include: { faculty: true } } },
  });
  if (!u) throw new Error(`Missing user ${email}`);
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

describe("Analytics, Occupancy, Maintenance, Valorization & Capacity-Fit Suite", () => {
  let facultyA: SessionUser;
  let deptInfo: SessionUser;
  let teacher: SessionUser;
  let atsFacA: SessionUser;
  let rectorate: SessionUser;

  let bldAId: string;
  let bldBId: string;
  let blockId: string;
  let floorId: string;
  let facultyId: string;
  let unitInfoId: string;

  const createdRoomIds: string[] = [];
  const createdResIds: string[] = [];
  const createdTicketIds: string[] = [];

  beforeAll(async () => {
    facultyA = await loadSessionUser("faculty@patrex.local");
    deptInfo = await loadSessionUser("dept.info@patrex.local");
    teacher = await loadSessionUser("teacher@patrex.local");
    atsFacA = await loadSessionUser("maint.mgr@patrex.local");
    rectorate = await loadSessionUser("rectorate@patrex.local");

    const sampleRoom = await prisma.room.findFirstOrThrow({
      where: { code: "INFO-TD-01" },
      include: { building: true },
    });
    bldAId = sampleRoom.buildingId;
    blockId = sampleRoom.blockId;
    floorId = sampleRoom.floorId;
    facultyId = sampleRoom.facultyId!;
    unitInfoId = deptInfo.unitId!;

    const bldB = await prisma.building.findFirstOrThrow({ where: { code: "BAT-MED" } });
    bldBId = bldB.id;

    // 4 synthetic test rooms tested strictly across week 2028-05-07 (Sun) .. 2028-05-11 (Thu) (5 days)
    const r1 = await prisma.room.create({
      data: {
        code: "AN-TEST-50",
        name: "Salle Analytics 50%",
        nameEn: "Analytics Room 50%",
        nameAr: "قاعة التحليل 50",
        type: "TD_TP",
        facultyId,
        buildingId: bldAId,
        blockId,
        floorId,
        normalCapacity: 40,
        maxCapacity: 48,
        facilities: ["projector", "wifi"],
        wheelchairAccess: true,
        freeUseEligible: true,
        responsibleUnitId: unitInfoId,
        areaSqm: 60,
        constructionYear: 2010,
        condition: "GOOD",
        estimatedValue: 8000000,
        externalRentEligible: true,
        hourlyRateDzd: 2000,
      },
    });
    createdRoomIds.push(r1.id);

    // 40 opening hours (Sun-Thu 08:00-16:00)
    await prisma.roomOpeningSchedule.createMany({
      data: [0, 1, 2, 3, 4].map((d) => ({
        roomId: r1.id,
        dayOfWeek: d,
        openTime: "08:00",
        closeTime: "16:00",
      })),
    });

    // External rental window 16:00-20:00 on Sun-Thu (20h total)
    await prisma.externalRentalWindow.createMany({
      data: [0, 1, 2, 3, 4].map((d) => ({
        roomId: r1.id,
        dayOfWeek: d,
        startTime: "16:00",
        endTime: "20:00",
        isEnabled: true,
      })),
    });

    // Seed 5 days * 4h = 20h CONFIRMED, plus 2h REQUESTED (must be ignored!)
    for (const dStr of ["2028-05-07", "2028-05-08", "2028-05-09", "2028-05-10", "2028-05-11"]) {
      const conf = await prisma.reservation.create({
        data: {
          referenceCode: `AN-CONF-${dStr}`,
          roomId: r1.id,
          requesterId: teacher.id,
          startTime: new Date(`${dStr}T08:00:00+01:00`),
          endTime: new Date(`${dStr}T12:00:00+01:00`),
          purpose: "Cours exact 4h",
          usageType: "REGULAR_CLASS",
          headcount: 30,
          requiredEquipment: [],
          status: "CONFIRMED",
        },
      });
      createdResIds.push(conf.id);
    }
    const reqIgnored = await prisma.reservation.create({
      data: {
        referenceCode: "AN-REQ-IGNORED",
        roomId: r1.id,
        requesterId: teacher.id,
        startTime: new Date("2028-05-07T13:00:00+01:00"),
        endTime: new Date("2028-05-07T15:00:00+01:00"),
        purpose: "Demande en attente (ne doit pas compter)",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        requiredEquipment: [],
        status: "REQUESTED",
      },
    });
    createdResIds.push(reqIgnored.id);

    // Maintenance block during evening external window 17:00-19:00 on 2028-05-07 (removes 2h from valorization, NOT from occupancy denominator!)
    // Also set quoteAmount=50000 and actualCost=28000 (CORRECTIVE)
    const maintTicket = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: "TCK-AN-2028-01",
        roomId: r1.id,
        reporterId: teacher.id,
        description: "Test maintenance valorization removal + actual vs quote",
        interventionType: "CORRECTIVE",
        category: "ELECTRICAL",
        urgency: "HIGH",
        status: "CLOSED",
        progressPercent: 100,
        scheduledStart: new Date("2028-05-07T17:00:00+01:00"),
        scheduledEnd: new Date("2028-05-07T19:00:00+01:00"),
        quoteAmount: 50000,
        actualCost: 28000,
        closedAt: new Date("2028-05-08T10:00:00+01:00"),
      },
    });
    createdTicketIds.push(maintTicket.id);

    // Room 2: AN-TEST-30 — 40h open, 07:30-08:30 (30 min clipped inside 08:00-16:00) + 11.5h = 12.0h (exact 30.0%)
    const r2 = await prisma.room.create({
      data: {
        code: "AN-TEST-30",
        name: "Salle Analytics 30% Exact",
        nameEn: "Analytics Room 30% Exact",
        nameAr: "قاعة التحليل 30",
        type: "TD_TP",
        facultyId,
        buildingId: bldAId,
        blockId,
        floorId,
        normalCapacity: 30,
        maxCapacity: 36,
        facilities: [],
        responsibleUnitId: unitInfoId,
        areaSqm: 50,
        constructionYear: null,
        condition: null,
        estimatedValue: null,
      },
    });
    createdRoomIds.push(r2.id);
    await prisma.roomOpeningSchedule.createMany({
      data: [0, 1, 2, 3, 4].map((d) => ({
        roomId: r2.id,
        dayOfWeek: d,
        openTime: "08:00",
        closeTime: "16:00",
      })),
    });

    const clipRes = await prisma.reservation.create({
      data: {
        referenceCode: "AN-CLIP-0730",
        roomId: r2.id,
        requesterId: teacher.id,
        startTime: new Date("2028-05-07T07:30:00+01:00"),
        endTime: new Date("2028-05-07T08:30:00+01:00"),
        purpose: "Clipped 07:30-08:30 -> 30 min",
        usageType: "REGULAR_CLASS",
        headcount: 15,
        requiredEquipment: [],
        status: "CONFIRMED",
      },
    });
    createdResIds.push(clipRes.id);

    const restRes1 = await prisma.reservation.create({
      data: {
        referenceCode: "AN-30-PART1",
        roomId: r2.id,
        requesterId: teacher.id,
        startTime: new Date("2028-05-08T08:00:00+01:00"),
        endTime: new Date("2028-05-08T16:00:00+01:00"), // 8h
        purpose: "8h",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        requiredEquipment: [],
        status: "CONFIRMED",
      },
    });
    createdResIds.push(restRes1.id);

    const restRes2 = await prisma.reservation.create({
      data: {
        referenceCode: "AN-30-PART2",
        roomId: r2.id,
        requesterId: teacher.id,
        startTime: new Date("2028-05-09T08:00:00+01:00"),
        endTime: new Date("2028-05-09T11:30:00+01:00"), // 3.5h => total 0.5 + 8 + 3.5 = 12.0h / 40h = 30.0%
        purpose: "3.5h",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        requiredEquipment: [],
        status: "CONFIRMED",
      },
    });
    createdResIds.push(restRes2.id);

    // Room 3: AN-TEST-NA — zero opening hours (closed across all days) -> N/A
    const r3 = await prisma.room.create({
      data: {
        code: "AN-TEST-NA",
        name: "Salle Sans Horaire N/A",
        nameEn: "No Schedule Room N/A",
        nameAr: "قاعة بدون توقيت",
        type: "MEETING_ROOM",
        facultyId,
        buildingId: bldBId,
        blockId,
        floorId,
        normalCapacity: 20,
        maxCapacity: 25,
        facilities: [],
        responsibleUnitId: unitInfoId,
        areaSqm: 40,
      },
    });
    await prisma.roomOpeningSchedule.createMany({
      data: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
        roomId: r3.id,
        dayOfWeek: d,
        openTime: "08:00",
        closeTime: "08:00",
        isClosed: true,
      })),
    });
    createdRoomIds.push(r3.id);

    // Ticket with ACCEPTED status and actualCost = null in BAT-B to verify missing-cost tracking & building filter
    const prevMissing = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: "TCK-AN-2028-02",
        roomId: r3.id,
        reporterId: teacher.id,
        description: "Inspection préventive sans coût saisi",
        interventionType: "PREVENTIVE",
        category: "SAFETY",
        urgency: "MEDIUM",
        status: "ACCEPTED",
        progressPercent: 100,
        quoteAmount: 90000,
        actualCost: null,
        acceptedAt: new Date("2028-05-09T12:00:00+01:00"),
      },
    });
    createdTicketIds.push(prevMissing.id);
  });

  afterAll(async () => {
    await prisma.maintenanceTicket.deleteMany({ where: { id: { in: createdTicketIds } } });
    await prisma.reservation.deleteMany({ where: { id: { in: createdResIds } } });
    await prisma.room.deleteMany({ where: { id: { in: createdRoomIds } } });
  });

  it("1. Interval algebra prevents overlapping inflation & clips strictly to opening windows", () => {
    const t0 = new Date("2028-05-07T07:30:00+01:00").getTime();
    const t1 = new Date("2028-05-07T08:30:00+01:00").getTime();
    const open0 = new Date("2028-05-07T08:00:00+01:00").getTime();
    const open1 = new Date("2028-05-07T16:00:00+01:00").getTime();

    // Duplicate overlaps must merge cleanly to 60 min before clipping -> 30 min inside [08:00, 16:00)
    const merged = mergeIntervals([
      { start: t0, end: t1 },
      { start: t0, end: t1 },
    ]);
    expect(sumMinutes(merged)).toBe(60);
    const clipped = intersectIntervals(merged, [{ start: open0, end: open1 }]);
    expect(sumMinutes(clipped)).toBe(30);

    // Subtracting maintenance removes blocked slot
    const afterMaint = subtractIntervals(
      [{ start: open0, end: open1 }],
      [{ start: new Date("2028-05-07T10:00:00+01:00").getTime(), end: new Date("2028-05-07T12:00:00+01:00").getTime() }]
    );
    expect(sumMinutes(afterMaint)).toBe(360);

    // Threshold rule: strictly below 30% -> 30.0 is NOT underused, 29.9 IS underused, null is N/A
    expect(computeRatePct(12 * 60, 40 * 60)).toBe(30);
    expect(isRoomUnderused(30, 30)).toBe(false);
    expect(isRoomUnderused(29.9, 30)).toBe(true);
    expect(computeRatePct(60, 0)).toBeNull();
    expect(isRoomUnderused(null, 30)).toBe(false);

    // Missing asset fields marked explicitly
    const vm = computeVetusteMetrics({ constructionYear: null, condition: null, estimatedValue: null }, 2026);
    expect(vm.vetusteScore).toBeNull();
    expect(vm.missingAssetFields).toEqual(["constructionYear", "condition", "estimatedValue"]);
  });

  it("2. Exact occupancy math (20/40=50%, 07:30-08:30=30min, 30% not flagged, 0 opening=N/A), maintenance & valorization", async () => {
    const dashA = await computeCampusAnalyticsDashboard({
      user: deptInfo,
      preset: "custom",
      from: "2028-05-07",
      to: "2028-05-11",
      buildingId: bldAId,
    });

    const row50 = dashA.rooms.find((r) => r.code === "AN-TEST-50")!;
    expect(row50).toBeDefined();
    expect(row50.openingHours).toBe(40);
    expect(row50.bookedHours).toBe(20); // 20h confirmed; 2h REQUESTED excluded
    expect(row50.occupancyRate).toBe(50);
    expect(row50.isUnderused).toBe(false);
    // 5 days * 4h evening (20h) minus 2h maintenance (17:00-19:00 on 2028-05-07) = 18h * 2000 DZD = 36,000 DZD
    expect(row50.eligibleRentHours).toBe(18);
    expect(row50.estimatedRevenueDzd).toBe(36000);

    const row30 = dashA.rooms.find((r) => r.code === "AN-TEST-30")!;
    expect(row30).toBeDefined();
    expect(row30.openingHours).toBe(40);
    expect(row30.bookedHours).toBe(12); // 0.5h (07:30-08:30 clipped) + 8h + 3.5h = 12h
    expect(row30.occupancyRate).toBe(30);
    expect(row30.isUnderused).toBe(false); // strictly < 30%, so exact 30% is NOT flagged!
    expect(row30.vetusteScore).toBeNull();
    expect(row30.missingAssetFields).toEqual(["constructionYear", "condition", "estimatedValue"]);

    // Actual cost uses actualCost (28,000 DZD) and NOT quoteAmount (50,000 DZD)
    const costMay = dashA.maintenance.monthlyFinalizedCosts.find((m) => m.month === "2028-05");
    expect(costMay?.correctiveDzd).toBe(28000);
    expect(costMay?.preventiveDzd).toBe(0);

    // Building B test room AN-TEST-NA -> zero opening hours produces null (N/A) + missing preventive cost tracked
    const dashB = await computeCampusAnalyticsDashboard({
      user: atsFacA,
      preset: "custom",
      from: "2028-05-07",
      to: "2028-05-11",
      buildingId: bldBId,
      roomType: "MEETING_ROOM",
    });
    const rowNA = dashB.rooms.find((r) => r.code === "AN-TEST-NA")!;
    expect(rowNA.openingHours).toBe(0);
    expect(rowNA.occupancyRate).toBeNull();
    expect(dashB.maintenance.monthlyFinalizedCosts[0].preventiveMissingCount).toBeGreaterThanOrEqual(1);
    expect(dashB.maintenance.canViewRoomCostHistory).toBe(true);

    // Building filter propagates cleanly into CSV
    const csv = generateAnalyticsCsv(dashB, "fr");
    expect(csv).toContain("AN-TEST-NA");
    expect(csv).toContain("N/A");
    expect(csv).not.toContain("AN-TEST-50");
  });

  it("3. Building filter updates heatmap & CSV; Rectorate stays strictly aggregate and blocks direct ?roomId drilldown", async () => {
    activeCookieToken = signSessionToken(rectorate.id);

    const blockedReq = new NextRequest(
      `http://localhost/api/reports/occupancy?preset=custom&from=2028-05-07&to=2028-05-11&roomId=${createdRoomIds[0]}`
    );
    const blockedRes = await reportsGet(blockedReq);
    expect(blockedRes.status).toBe(403);

    const aggReq = new NextRequest(
      `http://localhost/api/reports/occupancy?preset=custom&from=2028-05-07&to=2028-05-11&buildingId=${bldAId}`
    );
    const aggRes = await reportsGet(aggReq);
    expect(aggRes.status).toBe(200);
    const aggJson = await aggRes.json();
    expect(aggJson.dashboard.isAggregateOnly).toBe(true);
    expect(aggJson.dashboard.rooms).toEqual([]);
    expect(aggJson.dashboard.maintenance.roomCostHistory).toEqual([]);
    expect(aggJson.dashboard.assetCondition.workPriorityRooms).toEqual([]);
    expect(aggJson.dashboard.byBuilding.length).toBe(1);
    expect(aggJson.dashboard.byBuilding[0].buildingId).toBe(bldAId);

    const csvReq = new NextRequest(
      `http://localhost/api/reports/occupancy?preset=custom&from=2028-05-07&to=2028-05-11&buildingId=${bldAId}&format=csv&locale=fr`
    );
    const csvRes = await reportsGet(csvReq);
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain("TEC-INFO");
    expect(csvText).not.toContain("AN-TEST-50"); // Aggregate CSV omits individual rooms for Rectorate

    // Teacher cannot see room-level maintenance cost history; Faculty N2 can in v2.0
    const dashTeacher = await computeCampusAnalyticsDashboard({
      user: teacher,
      preset: "custom",
      from: "2028-05-07",
      to: "2028-05-11",
    });
    expect(dashTeacher.maintenance.canViewRoomCostHistory).toBe(false);
    expect(dashTeacher.maintenance.roomCostHistory).toEqual([]);
  });

  it("4. Capacity-fit ranking prefers fewest spare normalCapacity seats above overflow fits; EXTERNAL_RENTAL priority below FREE_USE", async () => {
    // Pure ranking test: headcount = 35
    const ranked = rankRoomsByCapacityFit(
      [
        { code: "R-OVERFLOW", normalCapacity: 30, maxCapacity: 40 }, // overflow under maxCap -> must rank BELOW normalCap fits!
        { code: "R-BIG", normalCapacity: 100, maxCapacity: 120 }, // spare = 65
        { code: "R-TIGHT", normalCapacity: 38, maxCapacity: 45 }, // spare = 3 -> #1
        { code: "R-TOO-SMALL", normalCapacity: 25, maxCapacity: 30 }, // excluded
      ],
      35
    );
    expect(ranked.map((r) => r.code)).toEqual(["R-TIGHT", "R-BIG", "R-OVERFLOW"]);

    // Integration alternatives check on live DB (SA-03/RE-03)
    const alts = await findCompatibleAlternatives({
      excludedRoomId: createdRoomIds[0],
      startTime: new Date("2028-06-12T09:00:00+01:00"),
      endTime: new Date("2028-06-12T11:00:00+01:00"),
      headcount: 30,
      requiredEquipment: [],
      requesterRole: "TEACHER",
    });
    const otherRooms = alts.filter((a) => a.kind === "OTHER_ROOM");
    expect(otherRooms.length).toBeGreaterThanOrEqual(1);
    expect(otherRooms.length).toBeLessThanOrEqual(3);
    expect(otherRooms[0].normalCapacity).toBeGreaterThanOrEqual(30);

    // Priority order places EXTERNAL_RENTAL below MEETING & API-exempt booking stays REQUESTED for R6
    const settings = await getSystemSettings();
    const meetingIdx = settings.priorityOrder.indexOf("MEETING");
    const extIdx = settings.priorityOrder.indexOf("EXTERNAL_RENTAL");
    expect(meetingIdx).toBeGreaterThanOrEqual(0);
    expect(extIdx).toBeGreaterThan(meetingIdx);

    const extBooking = await createReservation(
      teacher,
      {
        roomId: createdRoomIds[0],
        startTime: new Date("2028-05-14T13:00:00+01:00"),
        endTime: new Date("2028-05-14T15:00:00+01:00"),
        purpose: "Location externe partenaire test",
        usageType: "EXTERNAL_RENTAL",
        headcount: 25,
        requiredEquipment: [],
        sourceSystem: "R6",
      },
      { isApiClient: true }
    );
    expect(extBooking.ok).toBe(true);
    const created = (extBooking.data as { reservation: { id: string; status: string } }).reservation;
    createdResIds.push(created.id);
    expect(created.status).toBe("REQUESTED");
  });
});
