import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { canViewReports } from "@/lib/permissions";
import { normalizeLocale } from "@/lib/i18n/types";
import {
  computeMonthlyOccupancyReport,
  generateOccupancyCsv,
  generateOccupancyPdf,
} from "@/lib/services/reports";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewReports(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const sp = req.nextUrl.searchParams;
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const month = sp.get("month") || defaultMonth;
  const buildingId = sp.get("buildingId") || null;
  const format = sp.get("format") || "json";
  const locale = normalizeLocale(sp.get("locale") || user.locale);

  const report = await computeMonthlyOccupancyReport({ month, buildingId });

  if (format === "csv") {
    const csv = generateOccupancyCsv(report, locale);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="patrex-occupancy-${month}-${locale}.csv"`,
      },
    });
  }

  if (format === "pdf") {
    const pdfBuffer = await generateOccupancyPdf(report, locale);
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="patrex-occupancy-${month}-${locale}.pdf"`,
      },
    });
  }

  const buildings = await prisma.building.findMany({ orderBy: { code: "asc" } });
  return NextResponse.json({ report, buildings });
}
