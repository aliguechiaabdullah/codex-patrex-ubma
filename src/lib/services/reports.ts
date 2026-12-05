import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import {
  FindingCategory,
  MaintenanceStatus,
  RoomCondition,
  RoomType,
  TicketCategory,
  UrgencyLevel,
  UserRole,
} from "@prisma/client";
import { prisma } from "../prisma";
import { canViewMaintenanceCosts, type SessionUser } from "../permissions";
import { t } from "../i18n/translations";
import type { Locale } from "../i18n/types";
import { getDateKeyInZone, getSystemSettings } from "./reservations";
import { getActiveUnitIdsFromUser } from "../policy";

export interface TimeInterval {
  start: number;
  end: number;
}

export type DateRangePreset = "week" | "month" | "custom";

export interface DateRangeResolution {
  preset: DateRangePreset;
  month: string;
  fromDate: string; // YYYY-MM-DD (Africa/Algiers)
  toDate: string; // YYYY-MM-DD (Africa/Algiers, inclusive)
  periodStart: Date;
  periodEndExclusive: Date;
  dates: string[];
  includesFutureDates: boolean;
}

export interface RoomOccupancyRow {
  roomId: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  buildingName: string;
  type: string;
  bookedHours: number;
  maintenanceHours: number;
  availableHours: number;
  occupancyRate: number | null;
}

export interface FacultyAggregateRow {
  facultyId: string | null;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  totalRooms: number;
  allocatedRooms: number;
  unallocatedRooms: number;
  bookedHours: number;
  availableHours: number;
  occupancyRate: number | null;
}

export interface BuildingAggregateRow {
  buildingId: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  facultyCode: string;
  totalRooms: number;
  bookedHours: number;
  availableHours: number;
  occupancyRate: number | null;
}

export interface RectorateAnalyticsSummary {
  month: string;
  totalFaculties: number;
  totalBuildings: number;
  totalRooms: number;
  allocatedRooms: number;
  unallocatedRooms: number;
  averageOccupancyRate: number;
  byFaculty: FacultyAggregateRow[];
  byBuilding: BuildingAggregateRow[];
  usageBreakdown: Array<{ usageType: string; bookingsCount: number; hours: number }>;
  monthlyTrend: Array<{ month: string; confirmedCount: number; hours: number }>;
  maintenanceCounts: {
    total: number;
    REPORTED: number;
    SCHEDULED: number;
    IN_PROGRESS: number;
    ACCEPTED: number;
    CLOSED: number;
  };
}

export interface MonthlyOccupancyReport {
  month: string; // YYYY-MM
  buildingId: string | null;
  operationalDays: number;
  dailyOperationalHours: number;
  formulaNote: Record<Locale, string>;
  totalRooms: number;
  averageOccupancyRate: number;
  rooms: RoomOccupancyRow[];
  underusedRooms: RoomOccupancyRow[];
  peakHours: Array<{ hour: string; bookedRoomHours: number }>;
  aggregateSummary?: RectorateAnalyticsSummary;
}

export interface OccupancyTrendPoint {
  key: string;
  label: string;
  fromDate: string;
  toDate: string;
  bookedHours: number;
  openingHours: number;
  usedHours: number;
  maintenanceHours: number;
  occupancyRate: number | null;
  actualOccupancyRate: number | null;
}

export interface HeatmapCell {
  dayOfWeek: number; // 0 = Sun .. 6 = Sat
  hour: number; // 8 .. 17
  bookedMinutes: number;
  openMinutes: number;
  isClosed: boolean;
  occupancyRate: number | null;
}

export interface RoomAnalyticsRow {
  roomId: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  buildingId: string;
  buildingCode: string;
  buildingName: string;
  buildingNameEn: string;
  buildingNameAr: string;
  facultyId: string | null;
  facultyCode: string;
  type: RoomType;
  normalCapacity: number;
  maxCapacity: number;
  bookedHours: number;
  usedHours: number;
  notUsedHours: number;
  unknownUsageHours: number;
  openingHours: number;
  maintenanceHours: number;
  occupancyRate: number | null;
  actualOccupancyRate: number | null;
  isUnderused: boolean;
  externalRentEligible: boolean;
  eligibleRentHours: number;
  applicableRateDzd: number | null;
  rateMissing: boolean;
  estimatedRevenueDzd: number | null;
  constructionYear: number | null;
  condition: RoomCondition | null;
  estimatedValue: number | null;
  vetusteScore: number | null;
  ageScore: number | null;
  conditionScore: number | null;
  missingAssetFields: string[];
  confirmedBookingsCount: number;
  avgDeclaredHeadcount: number | null;
  plannedSeatUsePercent: number | null;
  avgSpareSeats: number | null;
  overflowBookingsCount: number;
}

export interface RoomTypeCapacityFitRow {
  roomType: RoomType;
  confirmedBookingsCount: number;
  totalHeadcount: number;
  totalNormalCapacitySeats: number;
  plannedSeatUsePercent: number | null;
  avgSpareSeats: number | null;
  overflowBookingsCount: number;
}

export interface CampusAnalyticsDashboard {
  role: UserRole;
  isAggregateOnly: boolean;
  range: {
    preset: DateRangePreset;
    month: string;
    fromDate: string;
    toDate: string;
    includesFutureDates: boolean;
    dayCount: number;
  };
  filters: {
    facultyId: string | null;
    buildingId: string | null;
    roomType: RoomType | null;
    availableFaculties: Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string }>;
    availableBuildings: Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string; facultyId: string | null }>;
    roomTypes: RoomType[];
  };
  formulaNote: Record<Locale, string>;
  underusedThresholdPercent: number;
  kpis: {
    totalRooms: number;
    roomsWithScheduleCount: number;
    occupancyRate: number | null;
    actualOccupancyRate: number | null;
    declaredCoveragePercent: number | null;
    totalBookedHours: number;
    totalUsedHours: number;
    totalNotUsedHours: number;
    totalUnknownUsageHours: number;
    totalOpeningHours: number;
    totalMaintenanceDowntimeHours: number;
    underusedRoomsCount: number;
    openMaintenanceTicketsNow: number;
    roomsInMaintenanceToday: number;
    estimatedValorizationDzd: number | null;
    valorizationHasMissingTariff: boolean;
    includesFutureDates: boolean;
  };
  trendGranularity: "day" | "week";
  trend: OccupancyTrendPoint[];
  heatmap: {
    hours: number[];
    days: number[];
    cells: HeatmapCell[];
    busiestSlots: HeatmapCell[];
  };
  byFaculty: FacultyAggregateRow[];
  centralAggregate: FacultyAggregateRow | null;
  byBuilding: BuildingAggregateRow[];
  occupancyDistribution: Array<{ bucket: string; count: number }>;
  rooms: RoomAnalyticsRow[];
  capacityFitByRoomType: RoomTypeCapacityFitRow[];
  capacityFitRooms: RoomAnalyticsRow[];
  maintenance: {
    basisNote: Record<Locale, string>;
    openTicketsNow: number;
    roomsInMaintenanceToday: number;
    totalCreatedInPeriod: number;
    byStatusAndType: Array<{
      status: MaintenanceStatus;
      corrective: number;
      preventive: number;
      total: number;
    }>;
    byCategory: Array<{
      category: TicketCategory;
      count: number;
      corrective: number;
      preventive: number;
    }>;
    monthlyFinalizedCosts: Array<{
      month: string;
      correctiveDzd: number;
      preventiveDzd: number;
      correctiveMissingCount: number;
      preventiveMissingCount: number;
    }>;
    costComparisonDisclaimer: Record<Locale, string>;
    canViewRoomCostHistory: boolean;
    roomCostHistory: Array<{
      roomId: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
      correctiveDzd: number;
      preventiveDzd: number;
      finalizedCount: number;
      missingCostCount: number;
    }>;
    preventiveContractsSummary: {
      activeContractsCount: number;
      dueSoonCount: number;
      overdueCount: number;
    };
  };
  assetCondition: {
    conditionDistribution: Array<{ condition: RoomCondition | "MISSING"; count: number }>;
    byBuilding: Array<{
      buildingId: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
      roomCount: number;
      scoredCount: number;
      missingDataCount: number;
      avgVetusteScore: number | null;
      totalBudgetExposureDzd: number;
      missingBudgetCount: number;
      majorFindingsCount: number;
    }>;
    workPriorityRooms: RoomAnalyticsRow[];
    majorSafetyAccessibilityFindings: Array<{
      id: string;
      title: string;
      description: string;
      category: FindingCategory;
      priority: UrgencyLevel;
      isMajor: boolean;
      buildingCode: string;
      buildingName: string;
      buildingNameEn: string;
      buildingNameAr: string;
      roomCode: string | null;
      estimatedBudget: number;
      status: string;
    }>;
  };
  valorization: {
    label: Record<Locale, string>;
    projectionLabel: Record<Locale, string> | null;
    includesFutureDates: boolean;
    totalEligibleRooms: number;
    totalEligibleHours: number;
    hoursWithTariff: number;
    hoursWithMissingTariff: number;
    estimatedRevenueDzd: number | null;
    hasMissingTariff: boolean;
    excludedMaintenanceHours: number;
    excludedBookedHours: number;
    byBuilding: Array<{
      buildingId: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
      eligibleRoomsCount: number;
      eligibleHours: number;
      missingTariffHours: number;
      estimatedRevenueDzd: number | null;
    }>;
    byRoomType: Array<{
      roomType: RoomType;
      hourlyRateDzd: number | null;
      rateMissing: boolean;
      eligibleRoomsCount: number;
      eligibleHours: number;
      missingTariffHours: number;
      estimatedRevenueDzd: number | null;
      excludedMaintenanceHours: number;
      excludedBookedHours: number;
    }>;
  };
}

// ---------- Pure Africa/Algiers Date & Interval Algebra Helpers ----------

export function algiersMidnightMs(dateStr: string): number {
  return new Date(`${dateStr}T00:00:00+01:00`).getTime();
}

export function algiersTimeMs(dateStr: string, hhmm: string): number {
  if (hhmm === "24:00") {
    return algiersMidnightMs(dateStr) + 86400000;
  }
  return new Date(`${dateStr}T${hhmm}:00+01:00`).getTime();
}

export function algiersDayOfWeek(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00+01:00`).getUTCDay();
}

export function addDaysDateStr(dateStr: string, deltaDays: number): string {
  const dt = new Date(`${dateStr}T12:00:00+01:00`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return getDateKeyInZone(dt);
}

export function listDateRange(fromDate: string, toDate: string): string[] {
  const out: string[] = [];
  let cur = fromDate;
  for (let i = 0; i < 400 && cur <= toDate; i++) {
    out.push(cur);
    cur = addDaysDateStr(cur, 1);
  }
  return out;
}

export function resolveDateRange(params: {
  preset?: string | null;
  month?: string | null;
  from?: string | null;
  to?: string | null;
}): DateRangeResolution {
  const todayStr = getDateKeyInZone(new Date());
  const defaultMonth = todayStr.slice(0, 7);
  const preset: DateRangePreset =
    params.preset === "week" || params.preset === "custom" ? params.preset : "month";

  let fromDate: string;
  let toDate: string;
  let month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : defaultMonth;

  if (preset === "custom" && params.from && params.to && /^\d{4}-\d{2}-\d{2}$/.test(params.from) && /^\d{4}-\d{2}-\d{2}$/.test(params.to)) {
    fromDate = params.from <= params.to ? params.from : params.to;
    toDate = params.from <= params.to ? params.to : params.from;
    month = fromDate.slice(0, 7);
  } else if (preset === "week") {
    const anchor = params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : todayStr;
    const dow = algiersDayOfWeek(anchor); // 0 = Sun
    fromDate = addDaysDateStr(anchor, -dow);
    toDate = addDaysDateStr(fromDate, 6);
    month = fromDate.slice(0, 7);
  } else {
    const [yStr, mStr] = month.split("-");
    const year = Number(yStr) || Number(defaultMonth.slice(0, 4));
    const mon = Number(mStr) || Number(defaultMonth.slice(5, 7));
    const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
    fromDate = `${year}-${String(mon).padStart(2, "0")}-01`;
    toDate = `${year}-${String(mon).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  }

  const periodStart = new Date(algiersMidnightMs(fromDate));
  const periodEndExclusive = new Date(algiersMidnightMs(toDate) + 86400000);
  const dates = listDateRange(fromDate, toDate);
  const includesFutureDates = periodEndExclusive.getTime() > Date.now();

  return {
    preset,
    month,
    fromDate,
    toDate,
    periodStart,
    periodEndExclusive,
    dates,
    includesFutureDates,
  };
}

/** Merge overlapping or adjacent half-open intervals [start, end). */
export function mergeIntervals(intervals: TimeInterval[]): TimeInterval[] {
  const valid = intervals
    .filter((i) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start)
    .sort((a, b) => a.start - b.start);
  if (valid.length === 0) return [];
  const merged: TimeInterval[] = [{ ...valid[0] }];
  for (let i = 1; i < valid.length; i++) {
    const last = merged[merged.length - 1];
    if (valid[i].start <= last.end) {
      last.end = Math.max(last.end, valid[i].end);
    } else {
      merged.push({ ...valid[i] });
    }
  }
  return merged;
}

/** Return intersection of two merged/unmerged interval sets. */
export function intersectIntervals(a: TimeInterval[], b: TimeInterval[]): TimeInterval[] {
  const ma = mergeIntervals(a);
  const mb = mergeIntervals(b);
  const out: TimeInterval[] = [];
  let i = 0;
  let j = 0;
  while (i < ma.length && j < mb.length) {
    const s = Math.max(ma[i].start, mb[j].start);
    const e = Math.min(ma[i].end, mb[j].end);
    if (e > s) out.push({ start: s, end: e });
    if (ma[i].end < mb[j].end) i++;
    else j++;
  }
  return out;
}

/** Subtract cutters from base intervals: returns parts of base not covered by cutters. */
export function subtractIntervals(base: TimeInterval[], cutters: TimeInterval[]): TimeInterval[] {
  let result = mergeIntervals(base);
  const cut = mergeIntervals(cutters);
  if (result.length === 0 || cut.length === 0) return result;

  for (const c of cut) {
    const next: TimeInterval[] = [];
    for (const r of result) {
      if (c.end <= r.start || c.start >= r.end) {
        next.push(r);
      } else {
        if (c.start > r.start) next.push({ start: r.start, end: c.start });
        if (c.end < r.end) next.push({ start: c.end, end: r.end });
      }
    }
    result = next;
  }
  return result;
}

export function sumMinutes(intervals: TimeInterval[]): number {
  let ms = 0;
  for (const iv of intervals) {
    if (iv.end > iv.start) ms += iv.end - iv.start;
  }
  return ms / 60000;
}

export function computeRatePct(bookedMinutes: number, openMinutes: number): number | null {
  if (openMinutes <= 0) return null;
  return Math.min(100, Number(((bookedMinutes / openMinutes) * 100).toFixed(1)));
}

export function isRoomUnderused(occupancyRate: number | null, thresholdPercent: number): boolean {
  return occupancyRate !== null && occupancyRate < thresholdPercent;
}

const CONDITION_POINTS: Record<RoomCondition, number> = {
  EXCELLENT: 0,
  GOOD: 15,
  FAIR: 35,
  POOR: 50,
  CRITICAL: 60,
};

export function computeVetusteMetrics(room: {
  constructionYear: number | null;
  condition: RoomCondition | null;
  estimatedValue: number | null;
}, referenceYear = new Date().getFullYear()) {
  const missingAssetFields: string[] = [];
  if (room.constructionYear === null || room.constructionYear === undefined) {
    missingAssetFields.push("constructionYear");
  }
  if (!room.condition) {
    missingAssetFields.push("condition");
  }
  if (room.estimatedValue === null || room.estimatedValue === undefined) {
    missingAssetFields.push("estimatedValue");
  }

  const ageScore =
    room.constructionYear !== null && room.constructionYear !== undefined
      ? Math.min(40, Math.max(0, referenceYear - room.constructionYear))
      : null;
  const conditionScore = room.condition ? CONDITION_POINTS[room.condition] : null;
  const vetusteScore =
    ageScore !== null && conditionScore !== null ? ageScore + conditionScore : null;

  return { vetusteScore, ageScore, conditionScore, missingAssetFields };
}

function resolveOpeningWindowsForDay(
  room: {
    id: string;
    buildingId: string;
    facultyId: string | null;
    openingSchedules: Array<{ dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean }>;
    building: {
      openingSchedules?: Array<{ dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean }>;
    };
  },
  dateStr: string,
  exceptionsByDate: Map<
    string,
    Array<{
      roomId: string | null;
      buildingId: string | null;
      facultyId: string | null;
      isClosed: boolean;
      openTime: string | null;
      closeTime: string | null;
    }>
  >
): { windows: TimeInterval[]; closedByException: boolean } {
  const dayExceptions = exceptionsByDate.get(dateStr) || [];
  const ex =
    dayExceptions.find((e) => e.roomId === room.id) ||
    dayExceptions.find((e) => !e.roomId && e.buildingId === room.buildingId) ||
    dayExceptions.find((e) => !e.roomId && !e.buildingId && room.facultyId !== null && e.facultyId === room.facultyId) ||
    dayExceptions.find((e) => !e.roomId && !e.buildingId && !e.facultyId);

  if (ex) {
    if (ex.isClosed || !ex.openTime || !ex.closeTime) {
      return { windows: [], closedByException: true };
    }
    const s = algiersTimeMs(dateStr, ex.openTime);
    const e = algiersTimeMs(dateStr, ex.closeTime);
    return { windows: e > s ? [{ start: s, end: e }] : [], closedByException: false };
  }

  const dow = algiersDayOfWeek(dateStr);
  const sched =
    room.openingSchedules.find((s) => s.dayOfWeek === dow) ??
    room.building.openingSchedules?.find((s) => s.dayOfWeek === dow);

  if (sched) {
    if (sched.isClosed) return { windows: [], closedByException: false };
    const s = algiersTimeMs(dateStr, sched.openTime);
    const e = algiersTimeMs(dateStr, sched.closeTime);
    return { windows: e > s ? [{ start: s, end: e }] : [], closedByException: false };
  }

  // Default RG-05 campus fallback: Sun-Thu 07:30-18:30, Fri/Sat closed
  if (dow === 5 || dow === 6) {
    return { windows: [], closedByException: false };
  }
  const s = algiersTimeMs(dateStr, "07:30");
  const e = algiersTimeMs(dateStr, "18:30");
  return { windows: [{ start: s, end: e }], closedByException: false };
}

// ---------- Main Dashboard Engine (All Filters, Scopes & Sections A-F) ----------

const HEATMAP_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
const HEATMAP_DAYS = [0, 1, 2, 3, 4, 5, 6]; // Sun..Sat

export async function computeCampusAnalyticsDashboard(params: {
  user: SessionUser;
  preset?: string | null;
  month?: string | null;
  from?: string | null;
  to?: string | null;
  facultyId?: string | null;
  buildingId?: string | null;
  roomType?: RoomType | null;
  granularity?: "day" | "week" | null;
  systemWideAggregate?: boolean;
}): Promise<CampusAnalyticsDashboard> {
  const { user } = params;
  const isAggregateOnly = user.role === "RECTORATE";
  const range = resolveDateRange({
    preset: params.preset,
    month: params.month,
    from: params.from,
    to: params.to,
  });

  const settings = await getSystemSettings();
  const underusedThresholdPercent = settings.underusedThresholdPercent ?? 30;

  // Enforce strict server-side RBAC scope
  const isFacultyScopedRole =
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "MAINTENANCE_MANAGER" ||
    user.role === "MAINTENANCE_AGENT" ||
    user.role === "ATS_STAFF";

  const forcedFacultyId = params.systemWideAggregate
    ? params.facultyId || null
    : isFacultyScopedRole
      ? user.facultyId || "__none__"
      : params.facultyId || null;
  const activeUnitIds =
    !params.systemWideAggregate && (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR")
      ? getActiveUnitIdsFromUser(user)
      : [];
  const forcedUnitId =
    !params.systemWideAggregate && (user.role === "DEPT_HEAD" || user.role === "LAB_DIRECTOR")
      ? activeUnitIds[0] || "__none__"
      : null;

  const [allFaculties, allBuildings, tariffs] = await Promise.all([
    prisma.faculty.findMany({
      where: forcedFacultyId ? { id: forcedFacultyId } : {},
      orderBy: { code: "asc" },
    }),
    prisma.building.findMany({
      where: {
        ...(forcedFacultyId ? { facultyId: forcedFacultyId } : {}),
        ...(forcedUnitId
          ? { rooms: { some: { responsibleUnitId: { in: activeUnitIds.length > 0 ? activeUnitIds : ["__none__"] } } } }
          : {}),
      },
      include: { faculty: { select: { code: true } } },
      orderBy: { code: "asc" },
    }),
    prisma.roomTypeTariff.findMany(),
  ]);

  const tariffMap = new Map<RoomType, number | null>(
    tariffs.map((tr) => [tr.roomType, tr.hourlyRateDzd])
  );

  // If buildingId passed outside permitted scope, intersection yields zero rooms (server-enforced!)
  const deniedRoleForOccupancy =
    user.role === "STUDENT" ||
    user.role === "TEACHER" ||
    user.role === "MAINTENANCE_AGENT" ||
    user.role === "DEVELOPER";

  const roomWhere = deniedRoleForOccupancy
    ? { id: "__denied__" }
    : {
        status: { not: "INACTIVE" as const },
        ...(forcedFacultyId ? { facultyId: forcedFacultyId } : {}),
        ...(forcedUnitId
          ? {
              OR: [
                { responsibleUnitId: { in: activeUnitIds.length > 0 ? activeUnitIds : ["__none__"] } },
                { sharedSlots: { some: { unitId: { in: activeUnitIds.length > 0 ? activeUnitIds : ["__none__"] }, semester: { status: "PUBLISHED" as const } } } },
              ],
            }
          : {}),
        ...(params.buildingId ? { buildingId: params.buildingId } : {}),
    ...(params.roomType ? { type: params.roomType } : {}),
  };

  const rooms = await prisma.room.findMany({
    where: roomWhere,
    include: {
      faculty: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
      building: {
        select: {
          id: true,
          code: true,
          name: true,
          nameEn: true,
          nameAr: true,
          openingSchedules: true,
        },
      },
      openingSchedules: true,
      externalWindows: { where: { isEnabled: true } },
    },
    orderBy: { code: "asc" },
  });

  const roomIds = rooms.map((r) => r.id);
  const todayStr = getDateKeyInZone(new Date());
  const todayStart = new Date(algiersMidnightMs(todayStr));
  const todayEnd = new Date(algiersMidnightMs(todayStr) + 86400000);

  const [
    confirmedReservations,
    periodMaintenanceWindows,
    periodCreatedTickets,
    openTicketsNow,
    todayMaintenanceTickets,
    exceptions,
    periodClosedInspections,
    activeContracts,
    majorFindings,
  ] = await Promise.all([
    roomIds.length > 0
      ? prisma.reservation.findMany({
          where: {
            roomId: { in: roomIds },
            status: "CONFIRMED",
            startTime: { lt: range.periodEndExclusive },
            endTime: { gt: range.periodStart },
          },
          select: {
            id: true,
            roomId: true,
            startTime: true,
            endTime: true,
            headcount: true,
            usageType: true,
            usageStatus: true,
          },
        })
      : Promise.resolve([]),
    roomIds.length > 0
      ? prisma.maintenanceTicket.findMany({
          where: {
            roomId: { in: roomIds },
            scheduledStart: { lt: range.periodEndExclusive },
            scheduledEnd: { gt: range.periodStart },
            status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED", "CLOSED"] },
          },
          select: {
            id: true,
            roomId: true,
            scheduledStart: true,
            scheduledEnd: true,
            status: true,
          },
        })
      : Promise.resolve([]),
    roomIds.length > 0
      ? prisma.maintenanceTicket.findMany({
          where: {
            roomId: { in: roomIds },
            createdAt: { gte: range.periodStart, lt: range.periodEndExclusive },
          },
          select: {
            id: true,
            roomId: true,
            status: true,
            interventionType: true,
            category: true,
            actualCost: true,
            quoteAmount: true,
            createdAt: true,
            acceptedAt: true,
            closedAt: true,
            updatedAt: true,
          },
        })
      : Promise.resolve([]),
    roomIds.length > 0
      ? prisma.maintenanceTicket.count({
          where: {
            roomId: { in: roomIds },
            status: { in: ["REPORTED", "SCHEDULED", "IN_PROGRESS"] },
          },
        })
      : Promise.resolve(0),
    roomIds.length > 0
      ? prisma.maintenanceTicket.findMany({
          where: {
            roomId: { in: roomIds },
            status: { in: ["SCHEDULED", "IN_PROGRESS"] },
            scheduledStart: { lt: todayEnd },
            scheduledEnd: { gt: todayStart },
          },
          select: { roomId: true },
        })
      : Promise.resolve([]),
    prisma.roomScheduleException.findMany({
      where: {
        date: { gte: range.fromDate, lte: range.toDate },
      },
    }),
    roomIds.length > 0
      ? prisma.contractInspection.findMany({
          where: {
            roomId: { in: roomIds },
            inspectedAt: { gte: range.periodStart, lt: range.periodEndExclusive },
          },
          select: { roomId: true, inspectedAt: true, cost: true },
        })
      : Promise.resolve([]),
    roomIds.length > 0
      ? prisma.maintenanceContract.findMany({
          where: {
            isActive: true,
            rooms: { some: { roomId: { in: roomIds } } },
          },
          select: { id: true, nextInspectionDate: true, reminderDaysBefore: true },
        })
      : Promise.resolve([]),
    isAggregateOnly
      ? Promise.resolve([])
      : prisma.conditionFinding.findMany({
          where: {
            OR: [{ isMajor: true }, { category: { in: ["SAFETY", "ACCESSIBILITY"] } }],
            ...(forcedFacultyId ? { building: { facultyId: forcedFacultyId } } : {}),
            ...(params.buildingId ? { buildingId: params.buildingId } : {}),
            ...(forcedUnitId ? { room: { responsibleUnitId: { in: activeUnitIds.length > 0 ? activeUnitIds : ["__none__"] } } } : {}),
          },
          include: {
            building: { select: { id: true, code: true, name: true, nameEn: true, nameAr: true } },
            room: { select: { code: true } },
          },
          orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
        }),
  ]);

  const exceptionsByDate = new Map<string, typeof exceptions>();
  for (const ex of exceptions) {
    const arr = exceptionsByDate.get(ex.date) || [];
    arr.push(ex);
    exceptionsByDate.set(ex.date, arr);
  }

  // Group reservations and maintenance windows by roomId and merge intervals so duplicate overlaps NEVER inflate totals
  const resByRoom = new Map<string, TimeInterval[]>();
  const usedResByRoom = new Map<string, TimeInterval[]>();
  const notUsedResByRoom = new Map<string, TimeInterval[]>();
  const unknownResByRoom = new Map<string, TimeInterval[]>();
  const rawResByRoom = new Map<string, typeof confirmedReservations>();
  for (const r of confirmedReservations) {
    const iv = { start: r.startTime.getTime(), end: r.endTime.getTime() };
    const arr = resByRoom.get(r.roomId) || [];
    arr.push(iv);
    resByRoom.set(r.roomId, arr);

    const statusMap =
      r.usageStatus === "USED"
        ? usedResByRoom
        : r.usageStatus === "NOT_USED"
          ? notUsedResByRoom
          : unknownResByRoom;
    const sArr = statusMap.get(r.roomId) || [];
    sArr.push(iv);
    statusMap.set(r.roomId, sArr);

    const raw = rawResByRoom.get(r.roomId) || [];
    raw.push(r);
    rawResByRoom.set(r.roomId, raw);
  }
  const mergedResByRoom = new Map<string, TimeInterval[]>();
  for (const [rid, ivs] of resByRoom.entries()) {
    mergedResByRoom.set(rid, mergeIntervals(ivs));
  }
  const mergedUsedByRoom = new Map<string, TimeInterval[]>();
  for (const [rid, ivs] of usedResByRoom.entries()) {
    mergedUsedByRoom.set(rid, mergeIntervals(ivs));
  }
  const mergedNotUsedByRoom = new Map<string, TimeInterval[]>();
  for (const [rid, ivs] of notUsedResByRoom.entries()) {
    mergedNotUsedByRoom.set(rid, mergeIntervals(ivs));
  }
  const mergedUnknownByRoom = new Map<string, TimeInterval[]>();
  for (const [rid, ivs] of unknownResByRoom.entries()) {
    mergedUnknownByRoom.set(rid, mergeIntervals(ivs));
  }

  const maintByRoom = new Map<string, TimeInterval[]>();
  for (const m of periodMaintenanceWindows) {
    if (!m.scheduledStart || !m.scheduledEnd) continue;
    const arr = maintByRoom.get(m.roomId) || [];
    arr.push({ start: m.scheduledStart.getTime(), end: m.scheduledEnd.getTime() });
    maintByRoom.set(m.roomId, arr);
  }
  const mergedMaintByRoom = new Map<string, TimeInterval[]>();
  for (const [rid, ivs] of maintByRoom.entries()) {
    mergedMaintByRoom.set(rid, mergeIntervals(ivs));
  }

  // Buckets for trend & heatmap
  const dailyTrendMap = new Map<
    string,
    { bookedMinutes: number; usedMinutes: number; openMinutes: number; maintenanceMinutes: number }
  >();
  for (const d of range.dates) {
    dailyTrendMap.set(d, { bookedMinutes: 0, usedMinutes: 0, openMinutes: 0, maintenanceMinutes: 0 });
  }

  const heatCellMap = new Map<string, { bookedMinutes: number; openMinutes: number }>();
  for (const d of HEATMAP_DAYS) {
    for (const h of HEATMAP_HOURS) {
      heatCellMap.set(`${d}:${h}`, { bookedMinutes: 0, openMinutes: 0 });
    }
  }

  // Per-room evaluation
  const referenceYear = new Date().getFullYear();
  const roomRows: RoomAnalyticsRow[] = [];
  const roomMinutesByRoomId = new Map<
    string,
    {
      bookedMinutes: number;
      usedMinutes: number;
      notUsedMinutes: number;
      unknownUsageMinutes: number;
      openMinutes: number;
      maintenanceMinutes: number;
      eligibleRentMinutes: number;
      excludedMaintRentMinutes: number;
      excludedBookedRentMinutes: number;
      estimatedRevenueDzd: number | null;
      rateMissing: boolean;
    }
  >();

  let totalBookedMinutesAll = 0;
  let totalUsedMinutesAll = 0;
  let totalNotUsedMinutesAll = 0;
  let totalUnknownUsageMinutesAll = 0;
  let totalOpenMinutesAll = 0;
  let totalMaintenanceMinutesAll = 0;

  let totalEligibleRentHours = 0;
  let hoursWithTariff = 0;
  let hoursWithMissingTariff = 0;
  let totalEstimatedRevenueDzd = 0;
  let totalExcludedMaintRentHours = 0;
  let totalExcludedBookedRentHours = 0;

  for (const room of rooms) {
    const roomConf = mergedResByRoom.get(room.id) || [];
    const roomUsed = mergedUsedByRoom.get(room.id) || [];
    const roomNotUsed = mergedNotUsedByRoom.get(room.id) || [];
    const roomUnknown = mergedUnknownByRoom.get(room.id) || [];
    const roomMaint = mergedMaintByRoom.get(room.id) || [];

    let roomBookedMin = 0;
    let roomUsedMin = 0;
    let roomNotUsedMin = 0;
    let roomUnknownMin = 0;
    let roomOpenMin = 0;
    let roomMaintMin = 0;

    let roomEligibleRentMin = 0;
    let roomExclMaintMin = 0;
    let roomExclBookedMin = 0;

    const confirmedSessionMatches: Array<(typeof confirmedReservations)[number]> = [];
    const matchedResIds = new Set<string>();
    const rawRoomRes = rawResByRoom.get(room.id) || [];

    for (const dateStr of range.dates) {
      const dow = algiersDayOfWeek(dateStr);
      const { windows: openWins, closedByException } = resolveOpeningWindowsForDay(
        room,
        dateStr,
        exceptionsByDate
      );
      const dayBucket = dailyTrendMap.get(dateStr)!;

      if (openWins.length > 0) {
        const dayOpenMin = sumMinutes(openWins);
        const dayBookedIvs = intersectIntervals(roomConf, openWins);
        const dayBookedMin = sumMinutes(dayBookedIvs);
        const dayUsedMin = sumMinutes(intersectIntervals(roomUsed, openWins));
        const dayNotUsedMin = sumMinutes(intersectIntervals(roomNotUsed, openWins));
        const dayUnknownMin = sumMinutes(intersectIntervals(roomUnknown, openWins));
        const dayMaintIvs = intersectIntervals(roomMaint, openWins);
        const dayMaintMin = sumMinutes(dayMaintIvs);

        roomOpenMin += dayOpenMin;
        roomBookedMin += dayBookedMin;
        roomUsedMin += dayUsedMin;
        roomNotUsedMin += dayNotUsedMin;
        roomUnknownMin += dayUnknownMin;
        roomMaintMin += dayMaintMin;

        dayBucket.openMinutes += dayOpenMin;
        dayBucket.bookedMinutes += dayBookedMin;
        dayBucket.usedMinutes += dayUsedMin;
        dayBucket.maintenanceMinutes += dayMaintMin;

        // Track which confirmed reservations actually overlap opening windows in this period
        for (const res of rawRoomRes) {
          if (matchedResIds.has(res.id)) continue;
          const resIv = [{ start: res.startTime.getTime(), end: res.endTime.getTime() }];
          if (sumMinutes(intersectIntervals(resIv, openWins)) > 0) {
            matchedResIds.add(res.id);
            confirmedSessionMatches.push(res);
          }
        }

        // Accumulate into Weekday × Hour Heatmap cells
        for (const h of HEATMAP_HOURS) {
          const cellWin = [
            {
              start: algiersTimeMs(dateStr, `${String(h).padStart(2, "0")}:00`),
              end: algiersTimeMs(dateStr, `${String(h + 1).padStart(2, "0")}:00`),
            },
          ];
          const openInHour = intersectIntervals(openWins, cellWin);
          const openMinH = sumMinutes(openInHour);
          if (openMinH > 0) {
            const bookedMinH = sumMinutes(intersectIntervals(dayBookedIvs, openInHour));
            const cell = heatCellMap.get(`${dow}:${h}`)!;
            cell.openMinutes += openMinH;
            cell.bookedMinutes += bookedMinH;
          }
        }
      }

      // Valorization (explicit external rental windows ONLY; closed exceptions exclude the day)
      if (room.externalRentEligible && !closedByException && room.externalWindows.length > 0) {
        const extWinsForDay = room.externalWindows
          .filter((w) => w.dayOfWeek === dow && w.isEnabled)
          .map((w) => ({
            start: algiersTimeMs(dateStr, w.startTime),
            end: algiersTimeMs(dateStr, w.endTime),
          }))
          .filter((iv) => iv.end > iv.start);

        const mergedExt = mergeIntervals(extWinsForDay);
        if (mergedExt.length > 0) {
          const exclMaint = sumMinutes(intersectIntervals(mergedExt, roomMaint));
          const afterMaint = subtractIntervals(mergedExt, roomMaint);
          const exclBooked = sumMinutes(intersectIntervals(afterMaint, roomConf));
          const remaining = subtractIntervals(afterMaint, roomConf);
          const remMin = sumMinutes(remaining);

          roomExclMaintMin += exclMaint;
          roomExclBookedMin += exclBooked;
          roomEligibleRentMin += remMin;
        }
      }
    }

    totalBookedMinutesAll += roomBookedMin;
    totalUsedMinutesAll += roomUsedMin;
    totalNotUsedMinutesAll += roomNotUsedMin;
    totalUnknownUsageMinutesAll += roomUnknownMin;
    totalOpenMinutesAll += roomOpenMin;
    totalMaintenanceMinutesAll += roomMaintMin;

    const occRate = computeRatePct(roomBookedMin, roomOpenMin);
    const actualOccRate = computeRatePct(roomUsedMin, roomOpenMin);
    const underused = isRoomUnderused(occRate, underusedThresholdPercent);

    // Valorization rate & revenue for room
    const eligibleHours = Number((roomEligibleRentMin / 60).toFixed(2));
    const exclMaintHours = Number((roomExclMaintMin / 60).toFixed(2));
    const exclBookedHours = Number((roomExclBookedMin / 60).toFixed(2));
    totalExcludedMaintRentHours += exclMaintHours;
    totalExcludedBookedRentHours += exclBookedHours;

    const applicableRateDzd = room.hourlyRateDzd ?? tariffMap.get(room.type) ?? null;
    const rateMissing = eligibleHours > 0 && applicableRateDzd === null;
    let estimatedRevenueDzd: number | null = null;
    if (room.externalRentEligible && eligibleHours > 0) {
      totalEligibleRentHours += eligibleHours;
      if (applicableRateDzd !== null) {
        estimatedRevenueDzd = Math.round(eligibleHours * applicableRateDzd);
        hoursWithTariff += eligibleHours;
        totalEstimatedRevenueDzd += estimatedRevenueDzd;
      } else {
        hoursWithMissingTariff += eligibleHours;
      }
    } else if (room.externalRentEligible && applicableRateDzd !== null) {
      estimatedRevenueDzd = 0;
    }

    // Asset condition & vétusté
    const { vetusteScore, ageScore, conditionScore, missingAssetFields } = computeVetusteMetrics(
      room,
      referenceYear
    );

    // Capacity fit for confirmed bookings in this room
    const confirmedBookingsCount = confirmedSessionMatches.length;
    const totalHeadcount = confirmedSessionMatches.reduce((s, r) => s + r.headcount, 0);
    const totalNormalSeats = confirmedBookingsCount * room.normalCapacity;
    const avgDeclaredHeadcount =
      confirmedBookingsCount > 0 ? Number((totalHeadcount / confirmedBookingsCount).toFixed(1)) : null;
    const plannedSeatUsePercent =
      totalNormalSeats > 0 ? Number(((totalHeadcount / totalNormalSeats) * 100).toFixed(1)) : null;
    const avgSpareSeats =
      confirmedBookingsCount > 0
        ? Number(
            (
              confirmedSessionMatches.reduce(
                (s, r) => s + Math.max(0, room.normalCapacity - r.headcount),
                0
              ) / confirmedBookingsCount
            ).toFixed(1)
          )
        : null;
    const overflowBookingsCount = confirmedSessionMatches.filter(
      (r) => r.headcount > room.normalCapacity
    ).length;

    roomMinutesByRoomId.set(room.id, {
      bookedMinutes: roomBookedMin,
      usedMinutes: roomUsedMin,
      notUsedMinutes: roomNotUsedMin,
      unknownUsageMinutes: roomUnknownMin,
      openMinutes: roomOpenMin,
      maintenanceMinutes: roomMaintMin,
      eligibleRentMinutes: roomEligibleRentMin,
      excludedMaintRentMinutes: roomExclMaintMin,
      excludedBookedRentMinutes: roomExclBookedMin,
      estimatedRevenueDzd,
      rateMissing,
    });

    roomRows.push({
      roomId: room.id,
      code: room.code,
      name: room.name,
      nameEn: room.nameEn,
      nameAr: room.nameAr,
      buildingId: room.buildingId,
      buildingCode: room.building.code,
      buildingName: room.building.name,
      buildingNameEn: room.building.nameEn,
      buildingNameAr: room.building.nameAr,
      facultyId: room.facultyId,
      facultyCode: room.faculty?.code ?? "RECTORATE",
      type: room.type,
      normalCapacity: room.normalCapacity,
      maxCapacity: room.maxCapacity,
      bookedHours: Number((roomBookedMin / 60).toFixed(2)),
      usedHours: Number((roomUsedMin / 60).toFixed(2)),
      notUsedHours: Number((roomNotUsedMin / 60).toFixed(2)),
      unknownUsageHours: Number((roomUnknownMin / 60).toFixed(2)),
      openingHours: Number((roomOpenMin / 60).toFixed(2)),
      maintenanceHours: Number((roomMaintMin / 60).toFixed(2)),
      occupancyRate: occRate,
      actualOccupancyRate: actualOccRate,
      isUnderused: underused,
      externalRentEligible: room.externalRentEligible,
      eligibleRentHours: eligibleHours,
      applicableRateDzd,
      rateMissing,
      estimatedRevenueDzd,
      constructionYear: room.constructionYear,
      condition: room.condition,
      estimatedValue: room.estimatedValue,
      vetusteScore,
      ageScore,
      conditionScore,
      missingAssetFields,
      confirmedBookingsCount,
      avgDeclaredHeadcount,
      plannedSeatUsePercent,
      avgSpareSeats,
      overflowBookingsCount,
    });
  }

  // Faculty & Building aggregates — ALWAYS divide summed bookedMinutes by summed openMinutes!
  const facultyMap = new Map(allFaculties.map((f) => [f.id, f]));
  const byFacultyIds = Array.from(
    new Set(rooms.map((r) => r.facultyId).filter((fid): fid is string => fid !== null))
  );
  const byFaculty: FacultyAggregateRow[] = byFacultyIds
    .map((fid): FacultyAggregateRow | null => {
      const f = facultyMap.get(fid);
      if (!f) return null;
      const fRooms = rooms.filter((r) => r.facultyId === fid);
      let bookedMin = 0;
      let openMin = 0;
      for (const r of fRooms) {
        const m = roomMinutesByRoomId.get(r.id)!;
        bookedMin += m.bookedMinutes;
        openMin += m.openMinutes;
      }
      const allocatedRooms = fRooms.filter((r) => r.responsibleUnitId !== null).length;
      return {
        facultyId: f.id,
        code: f.code,
        name: f.name,
        nameEn: f.nameEn,
        nameAr: f.nameAr,
        totalRooms: fRooms.length,
        allocatedRooms,
        unallocatedRooms: fRooms.length - allocatedRooms,
        bookedHours: Number((bookedMin / 60).toFixed(1)),
        availableHours: Number((openMin / 60).toFixed(1)),
        occupancyRate: computeRatePct(bookedMin, openMin),
      };
    })
    .filter((x): x is FacultyAggregateRow => x !== null)
    .sort((a, b) => a.code.localeCompare(b.code));

  const centralRooms = rooms.filter((r) => r.ownerScope === "RECTORATE" || r.facultyId === null);
  let centralAggregate: FacultyAggregateRow | null = null;
  if (centralRooms.length > 0) {
    let cBookedMin = 0;
    let cOpenMin = 0;
    for (const r of centralRooms) {
      const m = roomMinutesByRoomId.get(r.id)!;
      cBookedMin += m.bookedMinutes;
      cOpenMin += m.openMinutes;
    }
    centralAggregate = {
      facultyId: null,
      code: "RECTORATE",
      name: "Salles Centrales Rectorat",
      nameEn: "Rectorate Central Rooms",
      nameAr: "القاعات المركزية لرئاسة الجامعة",
      totalRooms: centralRooms.length,
      allocatedRooms: 0,
      unallocatedRooms: centralRooms.length,
      bookedHours: Number((cBookedMin / 60).toFixed(1)),
      availableHours: Number((cOpenMin / 60).toFixed(1)),
      occupancyRate: computeRatePct(cBookedMin, cOpenMin),
    };
  }

  const buildingMap = new Map(allBuildings.map((b) => [b.id, b]));
  const byBuildingIds = Array.from(new Set(rooms.map((r) => r.buildingId)));
  const byBuilding: BuildingAggregateRow[] = byBuildingIds
    .map((bid) => {
      const b = buildingMap.get(bid);
      if (!b) return null;
      const bRooms = rooms.filter((r) => r.buildingId === bid);
      let bookedMin = 0;
      let openMin = 0;
      for (const r of bRooms) {
        const m = roomMinutesByRoomId.get(r.id)!;
        bookedMin += m.bookedMinutes;
        openMin += m.openMinutes;
      }
      return {
        buildingId: b.id,
        code: b.code,
        name: b.name,
        nameEn: b.nameEn,
        nameAr: b.nameAr,
        facultyCode: b.faculty?.code ?? "RECTORATE",
        totalRooms: bRooms.length,
        bookedHours: Number((bookedMin / 60).toFixed(1)),
        availableHours: Number((openMin / 60).toFixed(1)),
        occupancyRate: computeRatePct(bookedMin, openMin),
      };
    })
    .filter((x): x is BuildingAggregateRow => x !== null)
    .sort((a, b) => a.code.localeCompare(b.code));

  // Trend points (day or week)
  const trendGranularity: "day" | "week" =
    params.granularity === "week" || (!params.granularity && range.dates.length > 35)
      ? "week"
      : "day";
  const trend: OccupancyTrendPoint[] = [];

  if (trendGranularity === "day") {
    for (const dateStr of range.dates) {
      const b = dailyTrendMap.get(dateStr)!;
      trend.push({
        key: dateStr,
        label: dateStr.slice(5), // MM-DD
        fromDate: dateStr,
        toDate: dateStr,
        bookedHours: Number((b.bookedMinutes / 60).toFixed(1)),
        usedHours: Number((b.usedMinutes / 60).toFixed(1)),
        openingHours: Number((b.openMinutes / 60).toFixed(1)),
        maintenanceHours: Number((b.maintenanceMinutes / 60).toFixed(1)),
        occupancyRate: computeRatePct(b.bookedMinutes, b.openMinutes),
        actualOccupancyRate: computeRatePct(b.usedMinutes, b.openMinutes),
      });
    }
  } else {
    for (let i = 0; i < range.dates.length; i += 7) {
      const slice = range.dates.slice(i, i + 7);
      let bMin = 0;
      let uMin = 0;
      let oMin = 0;
      let mMin = 0;
      for (const d of slice) {
        const b = dailyTrendMap.get(d)!;
        bMin += b.bookedMinutes;
        uMin += b.usedMinutes;
        oMin += b.openMinutes;
        mMin += b.maintenanceMinutes;
      }
      trend.push({
        key: slice[0],
        label: `${slice[0].slice(5)}..${slice[slice.length - 1].slice(5)}`,
        fromDate: slice[0],
        toDate: slice[slice.length - 1],
        bookedHours: Number((bMin / 60).toFixed(1)),
        usedHours: Number((uMin / 60).toFixed(1)),
        openingHours: Number((oMin / 60).toFixed(1)),
        maintenanceHours: Number((mMin / 60).toFixed(1)),
        occupancyRate: computeRatePct(bMin, oMin),
        actualOccupancyRate: computeRatePct(uMin, oMin),
      });
    }
  }

  // Heatmap cells & busiest slots
  const cells: HeatmapCell[] = [];
  for (const d of HEATMAP_DAYS) {
    for (const h of HEATMAP_HOURS) {
      const c = heatCellMap.get(`${d}:${h}`)!;
      const isClosed = c.openMinutes <= 0;
      cells.push({
        dayOfWeek: d,
        hour: h,
        bookedMinutes: Math.round(c.bookedMinutes),
        openMinutes: Math.round(c.openMinutes),
        isClosed,
        occupancyRate: computeRatePct(c.bookedMinutes, c.openMinutes),
      });
    }
  }
  const busiestSlots = cells
    .filter((c) => !c.isClosed && (c.occupancyRate ?? 0) > 0)
    .sort((a, b) => (b.occupancyRate ?? 0) - (a.occupancyRate ?? 0) || b.bookedMinutes - a.bookedMinutes)
    .slice(0, 5);

  // Underused count & anonymous occupancy distribution
  const underusedRoomsCount = roomRows.filter((r) => r.isUnderused).length;
  const occupancyDistribution = [
    { bucket: `< ${underusedThresholdPercent}%`, count: roomRows.filter((r) => r.isUnderused).length },
    {
      bucket: `${underusedThresholdPercent}–60%`,
      count: roomRows.filter((r) => r.occupancyRate !== null && r.occupancyRate >= underusedThresholdPercent && r.occupancyRate < 60).length,
    },
    {
      bucket: "60–85%",
      count: roomRows.filter((r) => r.occupancyRate !== null && r.occupancyRate >= 60 && r.occupancyRate < 85).length,
    },
    {
      bucket: "85%+",
      count: roomRows.filter((r) => r.occupancyRate !== null && r.occupancyRate >= 85).length,
    },
    { bucket: "N/A", count: roomRows.filter((r) => r.occupancyRate === null).length },
  ];

  // Capacity-Fit aggregated by RoomType
  const roomTypesList: RoomType[] = [
    "AMPHITHEATER",
    "TD_TP",
    "TEACHING_LAB",
    "MEETING_ROOM",
    "VIDEOCONFERENCE",
    "SPORTS_SPACE",
  ];
  const roomTypeByRoomId = new Map(rooms.map((r) => [r.id, r]));
  const capByTypeMap = new Map<
    RoomType,
    { count: number; totalHeadcount: number; totalNormal: number; totalSpare: number; overflow: number }
  >();
  for (const rRow of roomRows) {
    const rawList = (rawResByRoom.get(rRow.roomId) || []).filter(() => rRow.confirmedBookingsCount > 0);
    // Use room-level matched bookings (already computed on rRow)
    if (rRow.confirmedBookingsCount > 0) {
      const cur = capByTypeMap.get(rRow.type) || {
        count: 0,
        totalHeadcount: 0,
        totalNormal: 0,
        totalSpare: 0,
        overflow: 0,
      };
      const sumHc = (rRow.avgDeclaredHeadcount ?? 0) * rRow.confirmedBookingsCount;
      cur.count += rRow.confirmedBookingsCount;
      cur.totalHeadcount += sumHc;
      cur.totalNormal += rRow.confirmedBookingsCount * rRow.normalCapacity;
      cur.totalSpare += (rRow.avgSpareSeats ?? 0) * rRow.confirmedBookingsCount;
      cur.overflow += rRow.overflowBookingsCount;
      capByTypeMap.set(rRow.type, cur);
    }
    void rawList;
    void roomTypeByRoomId;
  }

  const capacityFitByRoomType: RoomTypeCapacityFitRow[] = Array.from(capByTypeMap.entries())
    .map(([rt, v]) => ({
      roomType: rt,
      confirmedBookingsCount: v.count,
      totalHeadcount: Math.round(v.totalHeadcount),
      totalNormalCapacitySeats: v.totalNormal,
      plannedSeatUsePercent: v.totalNormal > 0 ? Number(((v.totalHeadcount / v.totalNormal) * 100).toFixed(1)) : null,
      avgSpareSeats: v.count > 0 ? Number((v.totalSpare / v.count).toFixed(1)) : null,
      overflowBookingsCount: v.overflow,
    }))
    .sort((a, b) => b.confirmedBookingsCount - a.confirmedBookingsCount);

  // Maintenance analytics: tickets created in selected period + finalized monthly costs + preventive contract stats
  const statusOrder: MaintenanceStatus[] = ["REPORTED", "SCHEDULED", "IN_PROGRESS", "ACCEPTED", "CLOSED"];
  const byStatusAndType = statusOrder.map((status) => {
    const matching = periodCreatedTickets.filter((tk) => tk.status === status);
    const corrective = matching.filter((tk) => tk.interventionType === "CORRECTIVE").length;
    const preventive = matching.filter((tk) => tk.interventionType === "PREVENTIVE").length;
    return { status, corrective, preventive, total: matching.length };
  });

  const categoriesOrder: TicketCategory[] = [
    "SAFETY",
    "ACCESSIBILITY",
    "IT_NETWORK",
    "ELECTRICAL",
    "HVAC",
    "PLUMBING",
    "STRUCTURAL",
    "EQUIPMENT",
    "OTHER",
  ];
  const byCategory = categoriesOrder
    .map((category) => {
      const matching = periodCreatedTickets.filter((tk) => tk.category === category);
      return {
        category,
        count: matching.length,
        corrective: matching.filter((tk) => tk.interventionType === "CORRECTIVE").length,
        preventive: matching.filter((tk) => tk.interventionType === "PREVENTIVE").length,
      };
    })
    .filter((c) => c.count > 0);

  // Monthly finalized actual costs across tickets (finalized = ACCEPTED or CLOSED) + preventive ContractInspection costs in period
  const periodFinalizedTickets =
    roomIds.length > 0
      ? await prisma.maintenanceTicket.findMany({
          where: {
            roomId: { in: roomIds },
            status: { in: ["ACCEPTED", "CLOSED"] },
            OR: [
              { closedAt: { gte: range.periodStart, lt: range.periodEndExclusive } },
              { acceptedAt: { gte: range.periodStart, lt: range.periodEndExclusive } },
              {
                AND: [
                  { closedAt: null },
                  { acceptedAt: null },
                  { updatedAt: { gte: range.periodStart, lt: range.periodEndExclusive } },
                ],
              },
            ],
          },
          select: {
            roomId: true,
            interventionType: true,
            actualCost: true,
            closedAt: true,
            acceptedAt: true,
            updatedAt: true,
          },
        })
      : [];

  const monthlyCostMap = new Map<
    string,
    {
      correctiveDzd: number;
      preventiveDzd: number;
      correctiveMissingCount: number;
      preventiveMissingCount: number;
    }
  >();
  // Pre-seed every month spanned by [fromDate, toDate] so single-month & multi-month filters display cleanly
  for (const d of range.dates) {
    const ym = d.slice(0, 7);
    if (!monthlyCostMap.has(ym)) {
      monthlyCostMap.set(ym, {
        correctiveDzd: 0,
        preventiveDzd: 0,
        correctiveMissingCount: 0,
        preventiveMissingCount: 0,
      });
    }
  }

  const canViewRoomCostHistory = !isAggregateOnly && canViewMaintenanceCosts(user);
  const roomCostMap = new Map<
    string,
    { correctiveDzd: number; preventiveDzd: number; finalizedCount: number; missingCostCount: number }
  >();

  for (const tk of periodFinalizedTickets) {
    const refDt = tk.closedAt ?? tk.acceptedAt ?? tk.updatedAt;
    const ym = getDateKeyInZone(refDt).slice(0, 7);
    const entry = monthlyCostMap.get(ym) || {
      correctiveDzd: 0,
      preventiveDzd: 0,
      correctiveMissingCount: 0,
      preventiveMissingCount: 0,
    };

    const rCost = roomCostMap.get(tk.roomId) || {
      correctiveDzd: 0,
      preventiveDzd: 0,
      finalizedCount: 0,
      missingCostCount: 0,
    };
    rCost.finalizedCount += 1;

    if (tk.actualCost !== null && tk.actualCost !== undefined) {
      if (tk.interventionType === "PREVENTIVE") {
        entry.preventiveDzd += tk.actualCost;
        rCost.preventiveDzd += tk.actualCost;
      } else {
        entry.correctiveDzd += tk.actualCost;
        rCost.correctiveDzd += tk.actualCost;
      }
    } else {
      if (tk.interventionType === "PREVENTIVE") entry.preventiveMissingCount += 1;
      else entry.correctiveMissingCount += 1;
      rCost.missingCostCount += 1;
    }

    monthlyCostMap.set(ym, entry);
    roomCostMap.set(tk.roomId, rCost);
  }

  // Preventive contract inspection finalized costs in period
  for (const insp of periodClosedInspections) {
    const ym = getDateKeyInZone(insp.inspectedAt).slice(0, 7);
    const entry = monthlyCostMap.get(ym) || {
      correctiveDzd: 0,
      preventiveDzd: 0,
      correctiveMissingCount: 0,
      preventiveMissingCount: 0,
    };
    if (insp.cost !== null && insp.cost !== undefined) {
      entry.preventiveDzd += insp.cost;
      if (insp.roomId) {
        const rc = roomCostMap.get(insp.roomId) || {
          correctiveDzd: 0,
          preventiveDzd: 0,
          finalizedCount: 0,
          missingCostCount: 0,
        };
        rc.preventiveDzd += insp.cost;
        rc.finalizedCount += 1;
        roomCostMap.set(insp.roomId, rc);
      }
    } else {
      entry.preventiveMissingCount += 1;
    }
    monthlyCostMap.set(ym, entry);
  }

  const monthlyFinalizedCosts = Array.from(monthlyCostMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({ month, ...v }));

  const roomCostHistory = canViewRoomCostHistory
    ? Array.from(roomCostMap.entries())
        .map(([rid, v]) => {
          const rm = rooms.find((r) => r.id === rid);
          if (!rm) return null;
          return {
            roomId: rid,
            code: rm.code,
            name: rm.name,
            nameEn: rm.nameEn,
            nameAr: rm.nameAr,
            ...v,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => b.correctiveDzd + b.preventiveDzd - (a.correctiveDzd + a.preventiveDzd))
    : [];

  const nowMs = Date.now();
  const dueSoonCount = activeContracts.filter(
    (c) => nowMs >= c.nextInspectionDate.getTime() - c.reminderDaysBefore * 86400000
  ).length;
  const overdueCount = activeContracts.filter((c) => nowMs > c.nextInspectionDate.getTime()).length;

  const roomsInMaintenanceTodayIds = new Set<string>(
    rooms.filter((r) => r.status === "MAINTENANCE").map((r) => r.id)
  );
  for (const mt of todayMaintenanceTickets) {
    roomsInMaintenanceTodayIds.add(mt.roomId);
  }

  // Asset condition & major findings
  const condValues: Array<RoomCondition | "MISSING"> = [
    "EXCELLENT",
    "GOOD",
    "FAIR",
    "POOR",
    "CRITICAL",
    "MISSING",
  ];
  const conditionDistribution = condValues.map((cond) => ({
    condition: cond,
    count: roomRows.filter((r) => (r.condition ?? "MISSING") === cond).length,
  }));

  const assetByBuilding = byBuilding.map((b) => {
    const bRows = roomRows.filter((r) => r.buildingId === b.buildingId);
    const scored = bRows.filter((r) => r.vetusteScore !== null);
    const avgVetusteScore =
      scored.length > 0
        ? Number((scored.reduce((s, r) => s + (r.vetusteScore ?? 0), 0) / scored.length).toFixed(1))
        : null;
    const totalBudgetExposureDzd = bRows.reduce((s, r) => s + (r.estimatedValue ?? 0), 0);
    const missingBudgetCount = bRows.filter((r) => r.estimatedValue === null).length;
    const majorFindingsCount = majorFindings.filter((f) => f.buildingId === b.buildingId).length;
    return {
      buildingId: b.buildingId,
      code: b.code,
      name: b.name,
      nameEn: b.nameEn,
      nameAr: b.nameAr,
      roomCount: bRows.length,
      scoredCount: scored.length,
      missingDataCount: bRows.filter((r) => r.missingAssetFields.length > 0).length,
      avgVetusteScore,
      totalBudgetExposureDzd,
      missingBudgetCount,
      majorFindingsCount,
    };
  });

  const workPriorityRooms = isAggregateOnly
    ? []
    : [...roomRows]
        .sort((a, b) => (b.vetusteScore ?? -1) - (a.vetusteScore ?? -1) || a.code.localeCompare(b.code))
        .slice(0, 12);

  const sanitizedFindings = majorFindings.map((f) => ({
    id: f.id,
    title: f.title,
    description: f.description,
    category: f.category,
    priority: f.priority,
    isMajor: f.isMajor,
    buildingCode: f.building.code,
    buildingName: f.building.name,
    buildingNameEn: f.building.nameEn,
    buildingNameAr: f.building.nameAr,
    roomCode: isAggregateOnly ? null : f.room?.code ?? null,
    estimatedBudget: f.estimatedBudget,
    status: f.status,
  }));

  // Valorization aggregations by building & by room type
  const valByBuilding = byBuilding.map((b) => {
    const bRows = roomRows.filter((r) => r.buildingId === b.buildingId && r.externalRentEligible);
    const eligibleHours = Number(bRows.reduce((s, r) => s + r.eligibleRentHours, 0).toFixed(2));
    const missingTariffHours = Number(
      bRows.filter((r) => r.rateMissing).reduce((s, r) => s + r.eligibleRentHours, 0).toFixed(2)
    );
    const pricedRows = bRows.filter((r) => !r.rateMissing && r.estimatedRevenueDzd !== null);
    const estimatedRevenueDzd =
      pricedRows.length > 0
        ? Math.round(pricedRows.reduce((s, r) => s + (r.estimatedRevenueDzd ?? 0), 0))
        : null;
    return {
      buildingId: b.buildingId,
      code: b.code,
      name: b.name,
      nameEn: b.nameEn,
      nameAr: b.nameAr,
      eligibleRoomsCount: bRows.length,
      eligibleHours,
      missingTariffHours,
      estimatedRevenueDzd,
    };
  });

  const valByRoomType = roomTypesList
    .map((rt) => {
      const rtRows = roomRows.filter((r) => r.type === rt && r.externalRentEligible);
      const tariffRate = tariffMap.get(rt) ?? null;
      const eligibleHours = Number(rtRows.reduce((s, r) => s + r.eligibleRentHours, 0).toFixed(2));
      const missingTariffHours = Number(
        rtRows.filter((r) => r.rateMissing).reduce((s, r) => s + r.eligibleRentHours, 0).toFixed(2)
      );
      const pricedRows = rtRows.filter((r) => !r.rateMissing && r.estimatedRevenueDzd !== null);
      const estimatedRevenueDzd =
        pricedRows.length > 0
          ? Math.round(pricedRows.reduce((s, r) => s + (r.estimatedRevenueDzd ?? 0), 0))
          : null;
      const exclMaint = Number(
        rtRows
          .reduce(
            (s, r) => s + (roomMinutesByRoomId.get(r.roomId)?.excludedMaintRentMinutes ?? 0) / 60,
            0
          )
          .toFixed(2)
      );
      const exclBooked = Number(
        rtRows
          .reduce(
            (s, r) => s + (roomMinutesByRoomId.get(r.roomId)?.excludedBookedRentMinutes ?? 0) / 60,
            0
          )
          .toFixed(2)
      );

      return {
        roomType: rt,
        hourlyRateDzd: tariffRate,
        rateMissing: tariffRate === null && rtRows.some((r) => r.applicableRateDzd === null),
        eligibleRoomsCount: rtRows.length,
        eligibleHours,
        missingTariffHours,
        estimatedRevenueDzd,
        excludedMaintenanceHours: exclMaint,
        excludedBookedHours: exclBooked,
      };
    })
    .filter((row) => row.eligibleRoomsCount > 0 || row.hourlyRateDzd !== null);

  const globalOccupancyRate = computeRatePct(totalBookedMinutesAll, totalOpenMinutesAll);
  const globalActualOccupancyRate = computeRatePct(totalUsedMinutesAll, totalOpenMinutesAll);
  const declaredCoveragePercent =
    totalBookedMinutesAll > 0
      ? Number((((totalUsedMinutesAll + totalNotUsedMinutesAll) / totalBookedMinutesAll) * 100).toFixed(1))
      : null;
  const finalEstimatedValorizationDzd =
    hoursWithTariff > 0
      ? Math.round(totalEstimatedRevenueDzd)
      : hoursWithMissingTariff > 0
        ? null
        : 0;

  return {
    role: user.role,
    isAggregateOnly,
    range: {
      preset: range.preset,
      month: range.month,
      fromDate: range.fromDate,
      toDate: range.toDate,
      includesFutureDates: range.includesFutureDates,
      dayCount: range.dates.length,
    },
    filters: {
      facultyId: forcedFacultyId,
      buildingId: params.buildingId || null,
      roomType: params.roomType || null,
      availableFaculties: allFaculties.map((f) => ({
        id: f.id,
        code: f.code,
        name: f.name,
        nameEn: f.nameEn,
        nameAr: f.nameAr,
      })),
      availableBuildings: allBuildings.map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        nameEn: b.nameEn,
        nameAr: b.nameAr,
        facultyId: b.facultyId,
      })),
      roomTypes: roomTypesList,
    },
    formulaNote: {
      fr: "Occupation réservée = minutes confirmées dans les horaires d'ouverture ÷ minutes d'ouverture planifiées × 100 (Africa/Algiers). La maintenance est suivie séparément.",
      en: "Reserved occupancy = confirmed minutes inside room opening windows ÷ scheduled opening minutes × 100 (Africa/Algiers). Maintenance downtime is tracked separately.",
      ar: "الإشغال المحجوز = الدقائق المؤكدة ضمن ساعات الفتح ÷ دقائق الفتح المجدولة × 100 (توقيت الجزائر). تُحتسب الصيانة بشكل منفصل.",
    },
    underusedThresholdPercent,
    kpis: {
      totalRooms: roomRows.length,
      roomsWithScheduleCount: roomRows.filter((r) => r.openingHours > 0).length,
      occupancyRate: globalOccupancyRate,
      actualOccupancyRate: globalActualOccupancyRate,
      declaredCoveragePercent,
      totalBookedHours: Number((totalBookedMinutesAll / 60).toFixed(1)),
      totalUsedHours: Number((totalUsedMinutesAll / 60).toFixed(1)),
      totalNotUsedHours: Number((totalNotUsedMinutesAll / 60).toFixed(1)),
      totalUnknownUsageHours: Number((totalUnknownUsageMinutesAll / 60).toFixed(1)),
      totalOpeningHours: Number((totalOpenMinutesAll / 60).toFixed(1)),
      totalMaintenanceDowntimeHours: Number((totalMaintenanceMinutesAll / 60).toFixed(1)),
      underusedRoomsCount,
      openMaintenanceTicketsNow: openTicketsNow,
      roomsInMaintenanceToday: roomsInMaintenanceTodayIds.size,
      estimatedValorizationDzd: finalEstimatedValorizationDzd,
      valorizationHasMissingTariff: hoursWithMissingTariff > 0,
      includesFutureDates: range.includesFutureDates,
    },
    trendGranularity,
    trend,
    heatmap: {
      hours: HEATMAP_HOURS,
      days: HEATMAP_DAYS,
      cells,
      busiestSlots,
    },
    byFaculty,
    centralAggregate,
    byBuilding,
    occupancyDistribution,
    rooms: isAggregateOnly ? [] : roomRows,
    capacityFitByRoomType,
    capacityFitRooms: isAggregateOnly
      ? []
      : roomRows.filter((r) => r.confirmedBookingsCount > 0),
    maintenance: {
      basisNote: {
        fr: "Statut actuel des tickets créés durant la période filtrée.",
        en: "Current status of maintenance tickets created during the selected period.",
        ar: "الحالة الحالية لتذاكر الصيانة المنشأة خلال الفترة المحددة.",
      },
      openTicketsNow,
      roomsInMaintenanceToday: roomsInMaintenanceTodayIds.size,
      totalCreatedInPeriod: periodCreatedTickets.length,
      byStatusAndType,
      byCategory,
      monthlyFinalizedCosts,
      costComparisonDisclaimer: {
        fr: "Comparaison descriptive des coûts finalisés (hors devis) — ne constitue pas une preuve d'économie nette sans périmètre identique.",
        en: "Descriptive comparison of finalized actual costs (excluding quotes) — not proof of net savings without matched baselines.",
        ar: "مقارنة وصفية للتكاليف النهائية الفعلية (دون عروض الأسعار) — لا تُثبت وفورات صافية تلقائياً.",
      },
      canViewRoomCostHistory,
      roomCostHistory,
      preventiveContractsSummary: {
        activeContractsCount: activeContracts.length,
        dueSoonCount,
        overdueCount,
      },
    },
    assetCondition: {
      conditionDistribution,
      byBuilding: assetByBuilding,
      workPriorityRooms,
      majorSafetyAccessibilityFindings: sanitizedFindings,
    },
    valorization: {
      label: {
        fr: "Revenu potentiel estimé — non encaissé",
        en: "Estimated potential revenue — uncollected",
        ar: "إيرادات محتملة تقديرية — غير محصّلة",
      },
      projectionLabel: range.includesFutureDates
        ? {
            fr: "Projection basée sur la planification actuelle",
            en: "Projection based on current scheduling",
            ar: "توقّع مبني على الجدولة الحالية",
          }
        : null,
      includesFutureDates: range.includesFutureDates,
      totalEligibleRooms: roomRows.filter((r) => r.externalRentEligible).length,
      totalEligibleHours: Number(totalEligibleRentHours.toFixed(2)),
      hoursWithTariff: Number(hoursWithTariff.toFixed(2)),
      hoursWithMissingTariff: Number(hoursWithMissingTariff.toFixed(2)),
      estimatedRevenueDzd: finalEstimatedValorizationDzd,
      hasMissingTariff: hoursWithMissingTariff > 0,
      excludedMaintenanceHours: Number(totalExcludedMaintRentHours.toFixed(2)),
      excludedBookedHours: Number(totalExcludedBookedRentHours.toFixed(2)),
      byBuilding: valByBuilding,
      byRoomType: valByRoomType,
    },
  };
}

// ---------- Legacy-Compatible Entrypoints Reusing Exact Schedule & Interval Math ----------

export async function computeMonthlyOccupancyReport(params: {
  month: string; // YYYY-MM
  buildingId?: string | null;
  facultyId?: string | null;
  responsibleUnitId?: string | null;
  includeUniversityAggregates?: boolean;
}): Promise<MonthlyOccupancyReport> {
  const synthUser: SessionUser = {
    id: "__system__",
    email: "",
    fullName: "System",
    fullNameAr: null,
    role: params.responsibleUnitId
      ? "DEPT_HEAD"
      : params.facultyId
        ? "FACULTY"
        : "ATS_STAFF",
    unitId: params.responsibleUnitId ?? null,
    unitCode: null,
    unitType: params.responsibleUnitId ? "DEPARTMENT" : null,
    facultyId: params.facultyId ?? null,
    facultyCode: null,
    locale: "fr",
  };

  const dash = await computeCampusAnalyticsDashboard({
    user: synthUser,
    preset: "month",
    month: params.month,
    buildingId: params.buildingId,
    facultyId: params.facultyId,
    systemWideAggregate: !params.facultyId && !params.responsibleUnitId,
  });

  const rows: RoomOccupancyRow[] = dash.rooms.map((r) => ({
    roomId: r.roomId,
    code: r.code,
    name: r.name,
    nameEn: r.nameEn,
    nameAr: r.nameAr,
    buildingName: r.buildingName,
    type: r.type,
    bookedHours: r.bookedHours,
    maintenanceHours: r.maintenanceHours,
    availableHours: r.openingHours,
    occupancyRate: r.occupancyRate,
  }));

  const underusedRooms = rows.filter(
    (r) => r.occupancyRate !== null && r.occupancyRate < dash.underusedThresholdPercent
  );

  // Peak hours aggregated across heatmap hours
  const peakMap = new Map<number, number>();
  for (const h of dash.heatmap.hours) peakMap.set(h, 0);
  for (const cell of dash.heatmap.cells) {
    peakMap.set(cell.hour, (peakMap.get(cell.hour) || 0) + cell.bookedMinutes / 60);
  }
  const peakHours = Array.from(peakMap.entries()).map(([hour, hrs]) => ({
    hour: `${String(hour).padStart(2, "0")}:00`,
    bookedRoomHours: Number(hrs.toFixed(1)),
  }));

  const aggregateSummary = params.includeUniversityAggregates
    ? await computeRectorateAnalytics(params.month)
    : undefined;

  return {
    month: params.month,
    buildingId: params.buildingId ?? null,
    operationalDays: dash.range.dayCount,
    dailyOperationalHours: 8,
    formulaNote: dash.formulaNote,
    totalRooms: rows.length,
    averageOccupancyRate: dash.kpis.occupancyRate ?? 0,
    rooms: rows,
    underusedRooms,
    peakHours,
    ...(aggregateSummary ? { aggregateSummary } : {}),
  };
}

export async function computeRectorateAnalytics(month: string): Promise<RectorateAnalyticsSummary> {
  const synthRectorate: SessionUser = {
    id: "__rectorate__",
    email: "",
    fullName: "Rectorate",
    fullNameAr: null,
    role: "RECTORATE",
    unitId: null,
    unitCode: null,
    unitType: "RECTORATE",
    facultyId: null,
    facultyCode: null,
    locale: "fr",
  };
  const dash = await computeCampusAnalyticsDashboard({
    user: synthRectorate,
    preset: "month",
    month,
  });

  const [yStr, mStr] = month.split("-");
  const year = Number(yStr) || new Date().getFullYear();
  const mon = Number(mStr) || new Date().getMonth() + 1;
  const trendStart = new Date(Date.UTC(year, mon - 4, 1, 0, 0, 0) - 3600 * 1000);
  const monthStart = dash.range.fromDate;
  const monthStartDate = new Date(algiersMidnightMs(monthStart));
  const nextMonthStartDate = new Date(algiersMidnightMs(dash.range.toDate) + 86400000);

  const [confirmedInMonth, trendReservations, allMaintTickets] = await Promise.all([
    prisma.reservation.findMany({
      where: {
        status: "CONFIRMED",
        startTime: { lt: nextMonthStartDate },
        endTime: { gt: monthStartDate },
      },
      select: { usageType: true, startTime: true, endTime: true },
    }),
    prisma.reservation.findMany({
      where: {
        status: "CONFIRMED",
        startTime: { gte: trendStart, lt: nextMonthStartDate },
      },
      select: { startTime: true, endTime: true },
    }),
    prisma.maintenanceTicket.findMany({ select: { status: true } }),
  ]);

  const usageMap = new Map<string, { bookingsCount: number; hours: number }>();
  for (const r of confirmedInMonth) {
    const s = Math.max(r.startTime.getTime(), monthStartDate.getTime());
    const e = Math.min(r.endTime.getTime(), nextMonthStartDate.getTime());
    if (e > s) {
      const hrs = (e - s) / 3600000;
      const prev = usageMap.get(r.usageType) || { bookingsCount: 0, hours: 0 };
      prev.bookingsCount += 1;
      prev.hours += hrs;
      usageMap.set(r.usageType, prev);
    }
  }

  const trendMonths: Array<{ month: string; confirmedCount: number; hours: number }> = [];
  for (let offset = -3; offset <= 0; offset++) {
    const dt = new Date(Date.UTC(year, mon - 1 + offset, 1));
    const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    const mStart = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), 1, 0, 0, 0) - 3600 * 1000).getTime();
    const mEnd = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1, 0, 0, 0) - 3600 * 1000).getTime();
    let confirmedCount = 0;
    let hours = 0;
    for (const r of trendReservations) {
      const s = Math.max(r.startTime.getTime(), mStart);
      const e = Math.min(r.endTime.getTime(), mEnd);
      if (e > s) {
        confirmedCount += 1;
        hours += (e - s) / 3600000;
      }
    }
    trendMonths.push({ month: ym, confirmedCount, hours: Number(hours.toFixed(1)) });
  }

  const maintenanceCounts = {
    total: allMaintTickets.length,
    REPORTED: 0,
    SCHEDULED: 0,
    IN_PROGRESS: 0,
    ACCEPTED: 0,
    CLOSED: 0,
  };
  for (const mt of allMaintTickets) {
    maintenanceCounts[mt.status] += 1;
  }

  const allocatedRooms = dash.byFaculty.reduce((s, f) => s + f.allocatedRooms, 0);

  return {
    month,
    totalFaculties: dash.byFaculty.length,
    totalBuildings: dash.byBuilding.length,
    totalRooms: dash.kpis.totalRooms,
    allocatedRooms,
    unallocatedRooms: dash.kpis.totalRooms - allocatedRooms,
    averageOccupancyRate: dash.kpis.occupancyRate ?? 0,
    byFaculty: dash.byFaculty,
    byBuilding: dash.byBuilding,
    usageBreakdown: Array.from(usageMap.entries()).map(([usageType, v]) => ({
      usageType,
      bookingsCount: v.bookingsCount,
      hours: Number(v.hours.toFixed(1)),
    })),
    monthlyTrend: trendMonths,
    maintenanceCounts,
  };
}

// ---------- CSV & PDF Exports (Respecting Scope & Filters) ----------

function csvEscape(val: unknown): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateAnalyticsCsv(dash: CampusAnalyticsDashboard, locale: Locale): string {
  const lines: string[] = [];

  lines.push(
    [
      `UBMA · Patrex`,
      t(locale, "rep.title"),
      `${dash.range.fromDate} -> ${dash.range.toDate}`,
      dash.isAggregateOnly ? "RECTORATE (AGGREGATE)" : dash.role,
    ]
      .map(csvEscape)
      .join(",")
  );
  lines.push("");

  if (dash.isAggregateOnly) {
    // Strictly aggregate CSV for Rectorate (zero individual rooms with staff, zero requester records)
    lines.push(
      [
        t(locale, "common.building"),
        t(locale, "rooms.code"),
        t(locale, "rep.totalRooms"),
        t(locale, "rep.bookedHours"),
        t(locale, "rep.openingHours"),
        t(locale, "rep.rate"),
      ]
        .map(csvEscape)
        .join(",")
    );
    for (const b of dash.byBuilding) {
      const bName = locale === "ar" ? b.nameAr : locale === "en" ? b.nameEn : b.name;
      lines.push(
        [
          bName,
          b.code,
          b.totalRooms,
          b.bookedHours,
          b.availableHours,
          b.occupancyRate === null ? "N/A" : `${b.occupancyRate}%`,
        ]
          .map(csvEscape)
          .join(",")
      );
    }
    lines.push("");
    lines.push(
      [
        t(locale, "rooms.type"),
        t(locale, "rep.valEligibleHours"),
        t(locale, "rep.valRateDzd"),
        t(locale, "rep.valRevenueLabel"),
      ]
        .map(csvEscape)
        .join(",")
    );
    for (const v of dash.valorization.byRoomType) {
      lines.push(
        [
          t(locale, `roomType.${v.roomType}`),
          v.eligibleHours,
          v.hourlyRateDzd === null ? t(locale, "rep.rateMissing") : v.hourlyRateDzd,
          v.estimatedRevenueDzd === null ? t(locale, "rep.rateMissing") : v.estimatedRevenueDzd,
        ]
          .map(csvEscape)
          .join(",")
      );
    }
  } else {
    lines.push(
      [
        t(locale, "rooms.code"),
        t(locale, "rooms.name"),
        t(locale, "common.building"),
        t(locale, "rooms.type"),
        t(locale, "rep.bookedHours"),
        t(locale, "rep.openingHours"),
        t(locale, "rep.maintenanceDowntime"),
        t(locale, "rep.rate"),
        t(locale, "rep.underused"),
        t(locale, "rep.plannedSeatUse"),
        t(locale, "rep.vetusteScore"),
        t(locale, "rep.valEligibleHours"),
        t(locale, "rep.valRevenueLabel"),
      ]
        .map(csvEscape)
        .join(",")
    );
    for (const r of dash.rooms) {
      const displayName = locale === "ar" ? r.nameAr : locale === "en" ? r.nameEn : r.name;
      const bName = locale === "ar" ? r.buildingNameAr : locale === "en" ? r.buildingNameEn : r.buildingName;
      lines.push(
        [
          r.code,
          displayName,
          bName,
          t(locale, `roomType.${r.type}`),
          r.bookedHours,
          r.openingHours,
          r.maintenanceHours,
          r.occupancyRate === null ? "N/A" : `${r.occupancyRate}%`,
          r.isUnderused ? t(locale, "common.yes") : t(locale, "common.no"),
          r.plannedSeatUsePercent === null ? "N/A" : `${r.plannedSeatUsePercent}%`,
          r.vetusteScore === null ? t(locale, "rep.missingData") : r.vetusteScore,
          r.eligibleRentHours,
          r.rateMissing ? t(locale, "rep.rateMissing") : r.estimatedRevenueDzd ?? 0,
        ]
          .map(csvEscape)
          .join(",")
      );
    }
  }

  return "\uFEFF" + lines.join("\r\n");
}

export function generateOccupancyCsv(report: MonthlyOccupancyReport, locale: Locale): string {
  const headers = [
    t(locale, "rooms.code"),
    t(locale, "rooms.name"),
    t(locale, "common.building"),
    t(locale, "rooms.type"),
    t(locale, "rep.bookedHours"),
    t(locale, "rep.availableHours"),
    t(locale, "rep.rate"),
  ];

  const lines = [
    headers.map(csvEscape).join(","),
    ...report.rooms.map((r) => {
      const displayName = locale === "ar" ? r.nameAr : locale === "en" ? r.nameEn : r.name;
      return [
        r.code,
        displayName,
        r.buildingName,
        t(locale, `roomType.${r.type}`),
        r.bookedHours,
        r.availableHours,
        r.occupancyRate === null ? "N/A" : `${r.occupancyRate}%`,
      ]
        .map(csvEscape)
        .join(",");
    }),
  ];

  return "\uFEFF" + lines.join("\r\n");
}

function shapeArabicForPdf(text: string): string {
  if (!/[\u0600-\u06FF]/.test(text)) return text;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ArabicReshaper = require("arabic-reshaper");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const bidiFactory = require("bidi-js");
    const bidi = typeof bidiFactory === "function" ? bidiFactory() : bidiFactory;

    const reshaped =
      typeof ArabicReshaper.convertArabic === "function"
        ? ArabicReshaper.convertArabic(text)
        : typeof ArabicReshaper.reshape === "function"
          ? ArabicReshaper.reshape(text)
          : text;

    if (typeof bidi?.getEmbeddingLevels === "function" && typeof bidi?.getReorderedIndices === "function") {
      const levels = bidi.getEmbeddingLevels(reshaped, "rtl");
      const indices: number[] = bidi.getReorderedIndices(reshaped, levels);
      const chars = Array.from(reshaped);
      return indices.map((i) => chars[i]).join("");
    }
    return Array.from(reshaped).reverse().join("");
  } catch {
    return text;
  }
}

export async function generateOccupancyPdf(
  report: MonthlyOccupancyReport,
  locale: Locale,
  dashboard?: CampusAnalyticsDashboard
): Promise<Buffer> {
  const arabicFontPath = path.resolve(process.cwd(), "assets/fonts/NotoSansArabic-Regular.ttf");
  const latinFontPath = path.resolve(process.cwd(), "assets/fonts/NotoSans-Regular.ttf");
  const hasArabicFont = fs.existsSync(arabicFontPath);
  const hasLatinFont = fs.existsSync(latinFontPath);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    if (locale === "ar" && hasArabicFont) {
      doc.registerFont("PatrexBody", arabicFontPath);
      doc.font("PatrexBody");
    } else if (hasLatinFont) {
      doc.registerFont("PatrexBody", latinFontPath);
      doc.font("PatrexBody");
    }

    const fmt = (str: string) => (locale === "ar" ? shapeArabicForPdf(str) : str);
    const align: "right" | "left" = locale === "ar" ? "right" : "left";

    doc.fillColor("#111827").fontSize(17).text(fmt(`UBMA · Patrex — ${t(locale, "rep.title")}`), { align });
    doc.moveDown(0.3);
    const periodLine = dashboard
      ? `${dashboard.range.fromDate} -> ${dashboard.range.toDate}`
      : `${t(locale, "rep.month")}: ${report.month}`;
    doc.fillColor("#4B5563").fontSize(10).text(fmt(periodLine), { align });
    doc.text(fmt(`${t(locale, "rep.formulaTitle")}: ${report.formulaNote[locale]}`), { align });
    doc.moveDown(0.6);

    if (dashboard?.isAggregateOnly) {
      doc.fillColor("#111827").fontSize(12).text(fmt(t(locale, "dash.byBuilding")), { align });
      doc.moveDown(0.3);
      doc.fontSize(9).fillColor("#374151");
      for (const b of dashboard.byBuilding) {
        const bName = locale === "ar" ? b.nameAr : locale === "en" ? b.nameEn : b.name;
        const rateStr = b.occupancyRate === null ? "N/A" : `${b.occupancyRate}%`;
        doc.text(fmt(`${b.code} — ${bName}: ${b.bookedHours}h / ${b.availableHours}h (${rateStr})`), { align });
        doc.moveDown(0.15);
      }
      doc.moveDown(0.5);
      doc.fillColor("#111827").fontSize(11).text(fmt(dashboard.valorization.label[locale]), { align });
      doc.fontSize(9).fillColor("#374151");
      const valStr =
        dashboard.valorization.estimatedRevenueDzd === null
          ? t(locale, "rep.rateMissing")
          : `${dashboard.valorization.estimatedRevenueDzd.toLocaleString()} DZD`;
      doc.text(fmt(`${dashboard.valorization.totalEligibleHours}h -> ${valStr}`), { align });
    } else {
      doc.fillColor("#111827").fontSize(11).text(fmt(t(locale, "rep.occupancyByRoom")), { align });
      doc.moveDown(0.4);
      doc.fontSize(9).fillColor("#374151");
      for (const r of report.rooms.slice(0, 35)) {
        const displayName = locale === "ar" ? r.nameAr : locale === "en" ? r.nameEn : r.name;
        const rateStr = r.occupancyRate === null ? "N/A" : `${r.occupancyRate}%`;
        const line =
          locale === "ar"
            ? `${rateStr} | ${r.bookedHours}h / ${r.availableHours}h | ${displayName} (${r.code})`
            : `${r.code} — ${displayName} (${r.buildingName}) : ${r.bookedHours}h / ${r.availableHours}h (${rateStr})`;
        doc.text(fmt(line), { align });
        doc.moveDown(0.15);
      }
      doc.moveDown(0.5);
      doc.fillColor("#111827").fontSize(11).text(fmt(t(locale, "rep.peakHours")), { align });
      doc.fontSize(9).fillColor("#374151");
      const peakSummary = report.peakHours
        .filter((p) => p.bookedRoomHours > 0)
        .map((p) => `${p.hour}: ${p.bookedRoomHours}h`)
        .join(" | ");
      doc.text(fmt(peakSummary || "0h"), { align });
    }

    doc.end();
  });
}
