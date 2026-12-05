import { NextRequest, NextResponse } from "next/server";
import { RoomType } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { canViewReports } from "@/lib/permissions";
import { normalizeLocale } from "@/lib/i18n/types";
import { PRIVATE_NO_STORE_HEADERS, logSecurityAudit } from "@/lib/policy";
import {
  computeCampusAnalyticsDashboard,
  computeMonthlyOccupancyReport,
  generateAnalyticsCsv,
  generateOccupancyPdf,
} from "@/lib/services/reports";

const VALID_ROOM_TYPES = new Set<RoomType>([
  "AMPHITHEATER",
  "TD_TP",
  "TEACHING_LAB",
  "MEETING_ROOM",
  "VIDEOCONFERENCE",
  "SPORTS_SPACE",
]);

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewReports(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const sp = req.nextUrl.searchParams;
  if (user.role === "RECTORATE" && sp.get("roomId")) {
    return NextResponse.json(
      { error: "Forbidden: Rectorate analytics are aggregate only (room-level drilldown denied)" },
      { status: 403 }
    );
  }

  const preset = sp.get("preset") || "month";
  const month = sp.get("month") || null;
  const from = sp.get("from") || null;
  const to = sp.get("to") || null;
  const facultyId = sp.get("facultyId") || null;
  const buildingId = sp.get("buildingId") || null;
  const rtRaw = sp.get("roomType");
  const roomType = rtRaw && VALID_ROOM_TYPES.has(rtRaw as RoomType) ? (rtRaw as RoomType) : null;
  const granRaw = sp.get("granularity");
  const granularity = granRaw === "day" || granRaw === "week" ? granRaw : null;
  const format = sp.get("format") || "json";
  const locale = normalizeLocale(sp.get("locale") || user.locale);

  const dashboard = await computeCampusAnalyticsDashboard({
    user,
    preset,
    month,
    from,
    to,
    facultyId,
    buildingId,
    roomType,
    granularity,
  });

  if (format === "csv") {
    await logSecurityAudit({
      actorId: user.id,
      action: "SENSITIVE_EXPORT",
      entityType: "AnalyticsOccupancyCsv",
      entityId: `${dashboard.range.fromDate}:${dashboard.range.toDate}`,
      scopeSummary: `${user.role}:${user.facultyId ?? "none"}`,
    });
    const csv = generateAnalyticsCsv(dashboard, locale);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        ...PRIVATE_NO_STORE_HEADERS,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="ubma-patrex-analytics-${dashboard.range.fromDate}-to-${dashboard.range.toDate}-${locale}.csv"`,
      },
    });
  }

  if (format === "pdf") {
    await logSecurityAudit({
      actorId: user.id,
      action: "SENSITIVE_EXPORT",
      entityType: "AnalyticsOccupancyPdf",
      entityId: `${dashboard.range.fromDate}:${dashboard.range.toDate}`,
      scopeSummary: `${user.role}:${user.facultyId ?? "none"}`,
    });
    const legacyReport = await computeMonthlyOccupancyReport({
      month: dashboard.range.month,
      buildingId,
      facultyId:
        user.role === "FACULTY" ||
        user.role === "FACULTY_ROOM_MANAGER" ||
        user.role === "MAINTENANCE_MANAGER" ||
        user.role === "ATS_STAFF"
          ? user.facultyId || "__none__"
          : facultyId,
      responsibleUnitId: user.role === "DEPT_HEAD" ? user.unitId || "__none__" : null,
      includeUniversityAggregates: user.role === "RECTORATE",
    });
    const pdfBuffer = await generateOccupancyPdf(legacyReport, locale, dashboard);
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        ...PRIVATE_NO_STORE_HEADERS,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="ubma-patrex-analytics-${dashboard.range.fromDate}-to-${dashboard.range.toDate}-${locale}.pdf"`,
      },
    });
  }

  return NextResponse.json({ dashboard }, { headers: PRIVATE_NO_STORE_HEADERS });
}
