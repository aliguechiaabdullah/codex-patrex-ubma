import { NextRequest, NextResponse } from "next/server";
import { OwnerScope } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { normalizeLocale } from "@/lib/i18n/types";
import { canViewReports } from "@/lib/permissions";
import { getAlgiersDateParts } from "@/lib/services/calendar";
import { getCampusNow } from "@/lib/clock";
import {
  exportD01RoomSheetPdf,
  exportD02WeeklyPlanPdf,
  exportD03Inventory,
  exportD04MonthlyOccupancy,
  exportD05SemesterAllocations,
} from "@/lib/services/exports";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const docType = (sp.get("doc") || "D-04").toUpperCase();
  const format = sp.get("format") === "csv" ? "csv" : "pdf";
  const locale = normalizeLocale(sp.get("locale") || user.locale);
  const campusNow = await getCampusNow();
  const todayStr = getAlgiersDateParts(campusNow).dateStr;

  if (docType === "D-01") {
    const roomId = sp.get("roomId") || "";
    if (!roomId) return NextResponse.json({ error: "roomId is required for D-01" }, { status: 400 });
    const pdf = await exportD01RoomSheetPdf(roomId, locale);
    if (!pdf) return NextResponse.json({ error: "Room not found" }, { status: 404 });
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="D-01-fiche-salle-${roomId}.pdf"`,
      },
    });
  }

  if (docType === "D-02") {
    const roomId = sp.get("roomId") || "";
    if (!roomId) return NextResponse.json({ error: "roomId is required for D-02" }, { status: 400 });
    const weekStart = sp.get("weekStart") || todayStr;
    const pdf = await exportD02WeeklyPlanPdf({ user, roomId, weekStart, locale });
    if (!pdf) return NextResponse.json({ error: "Room not found" }, { status: 404 });
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="D-02-planning-${roomId}-${weekStart}.pdf"`,
      },
    });
  }

  if (docType === "D-03") {
    const res = await exportD03Inventory({
      facultyId:
        user.role === "RECTORATE"
          ? sp.get("facultyId") || undefined
          : user.facultyId || undefined,
      roomId: sp.get("roomId") || undefined,
      ownerScope: (sp.get("ownerScope") as OwnerScope | null) || undefined,
      format,
      locale,
    });
    return new NextResponse(
      typeof res.body === "string" ? res.body : new Uint8Array(res.body),
      {
        status: 200,
        headers: {
          "Content-Type": res.contentType,
          "Content-Disposition": `attachment; filename="${res.filename}"`,
        },
      }
    );
  }

  if (docType === "D-05") {
    const res = await exportD05SemesterAllocations({
      semesterId: sp.get("semesterId") || undefined,
      facultyId:
        user.role === "RECTORATE"
          ? sp.get("facultyId") || undefined
          : user.facultyId || undefined,
      format,
      locale,
    });
    return new NextResponse(
      typeof res.body === "string" ? res.body : new Uint8Array(res.body),
      {
        status: 200,
        headers: {
          "Content-Type": res.contentType,
          "Content-Disposition": `attachment; filename="${res.filename}"`,
        },
      }
    );
  }

  if (!canViewReports(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const month = sp.get("month") || todayStr.slice(0, 7);
  const res = await exportD04MonthlyOccupancy({
    user,
    month,
    facultyId: sp.get("facultyId") || null,
    buildingId: sp.get("buildingId") || null,
    format,
    locale,
  });

  return new NextResponse(
    typeof res.body === "string" ? res.body : new Uint8Array(res.body),
    {
      status: 200,
      headers: {
        "Content-Type": res.contentType,
        "Content-Disposition": `attachment; filename="${res.filename}"`,
      },
    }
  );
}
