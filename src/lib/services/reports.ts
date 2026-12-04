import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { prisma } from "../prisma";
import { t } from "../i18n/translations";
import type { Locale } from "../i18n/types";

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
  occupancyRate: number;
}

export interface FacultyAggregateRow {
  facultyId: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  totalRooms: number;
  allocatedRooms: number;
  unallocatedRooms: number;
  bookedHours: number;
  availableHours: number;
  occupancyRate: number;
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
  occupancyRate: number;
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

function overlapHours(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): number {
  const start = Math.max(aStart.getTime(), bStart.getTime());
  const end = Math.min(aEnd.getTime(), bEnd.getTime());
  if (end <= start) return 0;
  return (end - start) / (1000 * 60 * 60);
}

export async function computeMonthlyOccupancyReport(params: {
  month: string; // YYYY-MM
  buildingId?: string | null;
  facultyId?: string | null;
  responsibleUnitId?: string | null;
  includeUniversityAggregates?: boolean;
}): Promise<MonthlyOccupancyReport> {
  const [yearStr, monStr] = params.month.split("-");
  const year = Number(yearStr) || new Date().getFullYear();
  const mon = Number(monStr) || new Date().getMonth() + 1;

  const monthStart = new Date(Date.UTC(year, mon - 1, 1, 0, 0, 0) - 3600 * 1000);
  const nextMonthStart = new Date(Date.UTC(year, mon, 1, 0, 0, 0) - 3600 * 1000);
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();

  // Operational days: all days except Friday (day 5 in JS UTC) -> 10h/day (08:00-18:00)
  let operationalDays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dow = new Date(Date.UTC(year, mon - 1, d)).getUTCDay();
    if (dow !== 5) operationalDays++;
  }
  const dailyOperationalHours = 10;
  const grossAvailableHours = operationalDays * dailyOperationalHours;

  const rooms = await prisma.room.findMany({
    where: {
      status: { not: "INACTIVE" },
      ...(params.buildingId ? { buildingId: params.buildingId } : {}),
      ...(params.facultyId ? { facultyId: params.facultyId } : {}),
      ...(params.responsibleUnitId ? { responsibleUnitId: params.responsibleUnitId } : {}),
    },
    include: {
      building: { select: { name: true } },
    },
    orderBy: { code: "asc" },
  });

  const roomIds = rooms.map((r) => r.id);

  const [reservations, maintenances] = await Promise.all([
    prisma.reservation.findMany({
      where: {
        roomId: { in: roomIds },
        status: "CONFIRMED",
        startTime: { lt: nextMonthStart },
        endTime: { gt: monthStart },
      },
      select: { roomId: true, startTime: true, endTime: true },
    }),
    prisma.maintenanceTicket.findMany({
      where: {
        roomId: { in: roomIds },
        scheduledStart: { lt: nextMonthStart },
        scheduledEnd: { gt: monthStart },
        status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED", "CLOSED"] },
      },
      select: { roomId: true, scheduledStart: true, scheduledEnd: true },
    }),
  ]);

  const peakMap = new Map<number, number>();
  for (let h = 7; h <= 20; h++) peakMap.set(h, 0);

  for (const res of reservations) {
    const s = new Date(Math.max(res.startTime.getTime(), monthStart.getTime()));
    const e = new Date(Math.min(res.endTime.getTime(), nextMonthStart.getTime()));
    // Bucket into Algiers hours (UTC+1)
    let cur = s.getTime();
    while (cur < e.getTime()) {
      const nextHourBoundary = Math.min(e.getTime(), cur + 3600 * 1000);
      const algiersHour = new Date(cur + 3600 * 1000).getUTCHours();
      if (peakMap.has(algiersHour)) {
        peakMap.set(
          algiersHour,
          (peakMap.get(algiersHour) || 0) + (nextHourBoundary - cur) / (1000 * 3600)
        );
      }
      cur = nextHourBoundary;
    }
  }

  const rows: RoomOccupancyRow[] = rooms.map((room) => {
    const roomRes = reservations.filter((r) => r.roomId === room.id);
    const roomMaint = maintenances.filter((m) => m.roomId === room.id);

    const bookedHours = Number(
      roomRes
        .reduce((acc, r) => acc + overlapHours(r.startTime, r.endTime, monthStart, nextMonthStart), 0)
        .toFixed(2)
    );
    const maintenanceHours = Number(
      roomMaint
        .reduce(
          (acc, m) =>
            m.scheduledStart && m.scheduledEnd
              ? acc + overlapHours(m.scheduledStart, m.scheduledEnd, monthStart, nextMonthStart)
              : acc,
          0
        )
        .toFixed(2)
    );
    const availableHours = Math.max(0, Number((grossAvailableHours - maintenanceHours).toFixed(2)));
    const occupancyRate =
      availableHours > 0 ? Math.min(100, Number(((bookedHours / availableHours) * 100).toFixed(1))) : 0;

    return {
      roomId: room.id,
      code: room.code,
      name: room.name,
      nameEn: room.nameEn,
      nameAr: room.nameAr,
      buildingName: room.building.name,
      type: room.type,
      bookedHours,
      maintenanceHours,
      availableHours,
      occupancyRate,
    };
  });

  const averageOccupancyRate =
    rows.length > 0
      ? Number((rows.reduce((sum, r) => sum + r.occupancyRate, 0) / rows.length).toFixed(1))
      : 0;

  const underusedRooms = rows.filter((r) => r.occupancyRate < 20);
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
    operationalDays,
    dailyOperationalHours,
    formulaNote: {
      fr: `Heures confirmées / (${operationalDays} jours ouvrables × ${dailyOperationalHours}h − heures de maintenance planifiées)`,
      en: `Confirmed booked hours / (${operationalDays} operational days × ${dailyOperationalHours}h − scheduled maintenance hours)`,
      ar: `ساعات الحجز المؤكدة / (${operationalDays} يوم عمل × ${dailyOperationalHours} ساعات − ساعات الصيانة المجدولة)`,
    },
    totalRooms: rows.length,
    averageOccupancyRate,
    rooms: rows,
    underusedRooms,
    peakHours,
    ...(aggregateSummary ? { aggregateSummary } : {}),
  };
}

/**
 * Strictly aggregate campus analytics for Rectorate (no individual bookings or requester identities).
 */
export async function computeRectorateAnalytics(month: string): Promise<RectorateAnalyticsSummary> {
  const [yearStr, monStr] = month.split("-");
  const year = Number(yearStr) || new Date().getFullYear();
  const mon = Number(monStr) || new Date().getMonth() + 1;

  const monthStart = new Date(Date.UTC(year, mon - 1, 1, 0, 0, 0) - 3600 * 1000);
  const nextMonthStart = new Date(Date.UTC(year, mon, 1, 0, 0, 0) - 3600 * 1000);
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();

  let operationalDays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dow = new Date(Date.UTC(year, mon - 1, d)).getUTCDay();
    if (dow !== 5) operationalDays++;
  }
  const grossAvailableHours = operationalDays * 10;

  const [faculties, buildings, rooms, confirmedRes, maintTickets, trendStart] = await Promise.all([
    prisma.faculty.findMany({ orderBy: { code: "asc" } }),
    prisma.building.findMany({
      include: { faculty: { select: { code: true } } },
      orderBy: { code: "asc" },
    }),
    prisma.room.findMany({
      where: { status: { not: "INACTIVE" } },
      select: { id: true, facultyId: true, buildingId: true, responsibleUnitId: true },
    }),
    prisma.reservation.findMany({
      where: {
        status: "CONFIRMED",
        startTime: { lt: nextMonthStart },
        endTime: { gt: monthStart },
      },
      select: { roomId: true, usageType: true, startTime: true, endTime: true },
    }),
    prisma.maintenanceTicket.findMany({
      select: { status: true, roomId: true, scheduledStart: true, scheduledEnd: true },
    }),
    Promise.resolve(new Date(Date.UTC(year, mon - 4, 1, 0, 0, 0) - 3600 * 1000)),
  ]);

  const trendReservations = await prisma.reservation.findMany({
    where: {
      status: "CONFIRMED",
      startTime: { gte: trendStart, lt: nextMonthStart },
    },
    select: { startTime: true, endTime: true },
  });

  const roomFacultyMap = new Map(rooms.map((r) => [r.id, r.facultyId]));
  const roomBuildingMap = new Map(rooms.map((r) => [r.id, r.buildingId]));

  const bookedByRoom = new Map<string, number>();
  const usageMap = new Map<string, { bookingsCount: number; hours: number }>();

  for (const res of confirmedRes) {
    const hrs = overlapHours(res.startTime, res.endTime, monthStart, nextMonthStart);
    bookedByRoom.set(res.roomId, (bookedByRoom.get(res.roomId) || 0) + hrs);
    const prev = usageMap.get(res.usageType) || { bookingsCount: 0, hours: 0 };
    prev.bookingsCount += 1;
    prev.hours += hrs;
    usageMap.set(res.usageType, prev);
  }

  const maintByRoom = new Map<string, number>();
  const maintenanceCounts = {
    total: maintTickets.length,
    REPORTED: 0,
    SCHEDULED: 0,
    IN_PROGRESS: 0,
    ACCEPTED: 0,
    CLOSED: 0,
  };
  for (const mt of maintTickets) {
    maintenanceCounts[mt.status] += 1;
    if (
      mt.scheduledStart &&
      mt.scheduledEnd &&
      ["SCHEDULED", "IN_PROGRESS", "ACCEPTED", "CLOSED"].includes(mt.status)
    ) {
      const mHrs = overlapHours(mt.scheduledStart, mt.scheduledEnd, monthStart, nextMonthStart);
      maintByRoom.set(mt.roomId, (maintByRoom.get(mt.roomId) || 0) + mHrs);
    }
  }

  const byFaculty: FacultyAggregateRow[] = faculties.map((f) => {
    const fRooms = rooms.filter((r) => r.facultyId === f.id);
    const allocatedRooms = fRooms.filter((r) => r.responsibleUnitId !== null).length;
    const bookedHours = Number(
      fRooms.reduce((sum, r) => sum + (bookedByRoom.get(r.id) || 0), 0).toFixed(1)
    );
    const availableHours = Number(
      fRooms
        .reduce((sum, r) => sum + Math.max(0, grossAvailableHours - (maintByRoom.get(r.id) || 0)), 0)
        .toFixed(1)
    );
    const occupancyRate =
      availableHours > 0 ? Math.min(100, Number(((bookedHours / availableHours) * 100).toFixed(1))) : 0;
    return {
      facultyId: f.id,
      code: f.code,
      name: f.name,
      nameEn: f.nameEn,
      nameAr: f.nameAr,
      totalRooms: fRooms.length,
      allocatedRooms,
      unallocatedRooms: fRooms.length - allocatedRooms,
      bookedHours,
      availableHours,
      occupancyRate,
    };
  });

  const byBuilding: BuildingAggregateRow[] = buildings.map((b) => {
    const bRooms = rooms.filter((r) => r.buildingId === b.id);
    const bookedHours = Number(
      bRooms.reduce((sum, r) => sum + (bookedByRoom.get(r.id) || 0), 0).toFixed(1)
    );
    const availableHours = Number(
      bRooms
        .reduce((sum, r) => sum + Math.max(0, grossAvailableHours - (maintByRoom.get(r.id) || 0)), 0)
        .toFixed(1)
    );
    const occupancyRate =
      availableHours > 0 ? Math.min(100, Number(((bookedHours / availableHours) * 100).toFixed(1))) : 0;
    return {
      buildingId: b.id,
      code: b.code,
      name: b.name,
      nameEn: b.nameEn,
      nameAr: b.nameAr,
      facultyCode: b.faculty.code,
      totalRooms: bRooms.length,
      bookedHours,
      availableHours,
      occupancyRate,
    };
  });

  // 4-month usage trend (strictly aggregate counts + hours)
  const trendMonths: Array<{ month: string; confirmedCount: number; hours: number }> = [];
  for (let offset = -3; offset <= 0; offset++) {
    const dt = new Date(Date.UTC(year, mon - 1 + offset, 1));
    const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    const mStart = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), 1, 0, 0, 0) - 3600 * 1000);
    const mEnd = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1, 0, 0, 0) - 3600 * 1000);
    let confirmedCount = 0;
    let hours = 0;
    for (const r of trendReservations) {
      const h = overlapHours(r.startTime, r.endTime, mStart, mEnd);
      if (h > 0) {
        confirmedCount += 1;
        hours += h;
      }
    }
    trendMonths.push({ month: ym, confirmedCount, hours: Number(hours.toFixed(1)) });
  }

  const totalBooked = byFaculty.reduce((s, f) => s + f.bookedHours, 0);
  const totalAvail = byFaculty.reduce((s, f) => s + f.availableHours, 0);
  const allocatedRooms = rooms.filter((r) => r.responsibleUnitId !== null).length;

  void roomFacultyMap;
  void roomBuildingMap;

  return {
    month,
    totalFaculties: faculties.length,
    totalBuildings: buildings.length,
    totalRooms: rooms.length,
    allocatedRooms,
    unallocatedRooms: rooms.length - allocatedRooms,
    averageOccupancyRate:
      totalAvail > 0 ? Math.min(100, Number(((totalBooked / totalAvail) * 100).toFixed(1))) : 0,
    byFaculty,
    byBuilding,
    usageBreakdown: Array.from(usageMap.entries()).map(([usageType, v]) => ({
      usageType,
      bookingsCount: v.bookingsCount,
      hours: Number(v.hours.toFixed(1)),
    })),
    monthlyTrend: trendMonths,
    maintenanceCounts,
  };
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
        `${r.occupancyRate}%`,
      ]
        .map(csvEscape)
        .join(",");
    }),
  ];

  return "\uFEFF" + lines.join("\r\n");
}

function csvEscape(val: unknown): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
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
  locale: Locale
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

    doc.fillColor("#0F172A").fontSize(18).text(fmt(`UBMA Patrex — ${t(locale, "rep.title")}`), { align });
    doc.moveDown(0.3);
    doc.fillColor("#475569").fontSize(10).text(fmt(`${t(locale, "rep.month")}: ${report.month}`), { align });
    doc.text(fmt(`${t(locale, "rep.formulaTitle")}: ${report.formulaNote[locale]}`), { align });
    doc.moveDown(0.8);

    // Table header
    doc.fillColor("#0F172A").fontSize(11).text(fmt(t(locale, "rep.occupancyByRoom")), { align });
    doc.moveDown(0.4);

    doc.fontSize(9).fillColor("#334155");
    for (const r of report.rooms.slice(0, 35)) {
      const displayName = locale === "ar" ? r.nameAr : locale === "en" ? r.nameEn : r.name;
      const line =
        locale === "ar"
          ? `${r.occupancyRate}% | ${r.bookedHours}h / ${r.availableHours}h | ${displayName} (${r.code})`
          : `${r.code} — ${displayName} (${r.buildingName}) : ${r.bookedHours}h / ${r.availableHours}h (${r.occupancyRate}%)`;
      doc.text(fmt(line), { align });
      doc.moveDown(0.15);
    }

    doc.moveDown(0.6);
    doc.fillColor("#0F172A").fontSize(11).text(fmt(t(locale, "rep.peakHours")), { align });
    doc.fontSize(9).fillColor("#334155");
    const peakSummary = report.peakHours
      .filter((p) => p.bookedRoomHours > 0)
      .map((p) => `${p.hour}: ${p.bookedRoomHours}h`)
      .join(" | ");
    doc.text(fmt(peakSummary || "0h"), { align });

    doc.end();
  });
}
