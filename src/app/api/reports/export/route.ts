import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { normalizeLocale } from "@/lib/i18n/types";
import { canViewReports } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  canAccessOrBookRoom,
  logSecurityAudit,
  PRIVATE_NO_STORE_HEADERS,
  resolveUserScope,
} from "@/lib/policy";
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
  const scope = await resolveUserScope(user);

  const deny = async (status: 403 | 404, entityType: string, entityId?: string | null) => {
    await logSecurityAudit({
      actorId: user.id,
      action: "ACCESS_DENIED",
      entityType,
      entityId: entityId ?? null,
      scopeSummary: `${user.role}:${scope.facultyId ?? "none"}`,
    });
    return NextResponse.json(
      { error: status === 404 ? "Not found" : "Forbidden" },
      { status, headers: PRIVATE_NO_STORE_HEADERS }
    );
  };

  if (user.role === "STUDENT" || user.role === "TEACHER" || user.role === "MAINTENANCE_AGENT" || user.role === "ATS_STAFF" || user.role === "DEVELOPER") {
    return deny(403, "Export", docType);
  }

  if (docType === "D-01") {
    const roomId = sp.get("roomId") || "";
    if (!roomId) return NextResponse.json({ error: "roomId is required for D-01" }, { status: 400 });
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      select: { id: true, ownerScope: true, facultyId: true, responsibleUnitId: true, type: true },
    });
    if (!room || !(await canAccessOrBookRoom(scope, room)).allowed) {
      return deny(404, "ExportD01", roomId);
    }
    const pdf = await exportD01RoomSheetPdf(roomId, locale, user);
    if (!pdf) return NextResponse.json({ error: "Room not found" }, { status: 404 });
    await logSecurityAudit({ actorId: user.id, action: "SENSITIVE_EXPORT", entityType: "ExportD01", entityId: roomId, scopeSummary: user.role });
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="D-01-fiche-salle-${roomId}.pdf"`,
        ...PRIVATE_NO_STORE_HEADERS,
      },
    });
  }

  if (docType === "D-02") {
    if (user.role === "MAINTENANCE_MANAGER") {
      return deny(403, "ExportD02");
    }
    const roomId = sp.get("roomId") || "";
    if (!roomId) return NextResponse.json({ error: "roomId is required for D-02" }, { status: 400 });
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      select: { id: true, ownerScope: true, facultyId: true, responsibleUnitId: true, type: true },
    });
    if (!room || !(await canAccessOrBookRoom(scope, room)).allowed) {
      return deny(404, "ExportD02", roomId);
    }
    const weekStart = sp.get("weekStart") || todayStr;
    const pdf = await exportD02WeeklyPlanPdf({ user, roomId, weekStart, locale });
    if (!pdf) return NextResponse.json({ error: "Room not found" }, { status: 404 });
    await logSecurityAudit({ actorId: user.id, action: "SENSITIVE_EXPORT", entityType: "ExportD02", entityId: roomId, scopeSummary: user.role });
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="D-02-planning-${roomId}-${weekStart}.pdf"`,
        ...PRIVATE_NO_STORE_HEADERS,
      },
    });
  }

  if (docType === "D-03") {
    const res = await exportD03Inventory({
      user,
      facultyId: user.role === "RECTORATE" ? undefined : scope.facultyId || undefined,
      roomId: sp.get("roomId") || undefined,
      ownerScope: user.role === "RECTORATE" ? "RECTORATE" : undefined,
      format,
      locale,
    });
    await logSecurityAudit({ actorId: user.id, action: "SENSITIVE_EXPORT", entityType: "ExportD03", scopeSummary: user.role });
    return new NextResponse(
      typeof res.body === "string" ? res.body : new Uint8Array(res.body),
      {
        status: 200,
        headers: {
          "Content-Type": res.contentType,
          "Content-Disposition": `attachment; filename="${res.filename}"`,
          ...PRIVATE_NO_STORE_HEADERS,
        },
      }
    );
  }

  if (docType === "D-05") {
    if (user.role !== "FACULTY" && user.role !== "FACULTY_ROOM_MANAGER" && user.role !== "DEPT_HEAD") {
      return deny(403, "ExportD05");
    }
    const res = await exportD05SemesterAllocations({
      user,
      semesterId: sp.get("semesterId") || undefined,
      facultyId: scope.facultyId || "__none__",
      format,
      locale,
    });
    await logSecurityAudit({ actorId: user.id, action: "SENSITIVE_EXPORT", entityType: "ExportD05", scopeSummary: user.role });
    return new NextResponse(
      typeof res.body === "string" ? res.body : new Uint8Array(res.body),
      {
        status: 200,
        headers: {
          "Content-Type": res.contentType,
          "Content-Disposition": `attachment; filename="${res.filename}"`,
          ...PRIVATE_NO_STORE_HEADERS,
        },
      }
    );
  }

  if (!canViewReports(user)) {
    return deny(403, "ExportD04");
  }

  const month = sp.get("month") || todayStr.slice(0, 7);
  const res = await exportD04MonthlyOccupancy({
    user,
    month,
    facultyId: user.role === "RECTORATE" ? null : scope.facultyId,
    buildingId: user.role === "RECTORATE" ? null : sp.get("buildingId") || null,
    format,
    locale,
  });
  await logSecurityAudit({ actorId: user.id, action: "SENSITIVE_EXPORT", entityType: "ExportD04", scopeSummary: user.role });

  return new NextResponse(
    typeof res.body === "string" ? res.body : new Uint8Array(res.body),
    {
      status: 200,
      headers: {
        "Content-Type": res.contentType,
        "Content-Disposition": `attachment; filename="${res.filename}"`,
        ...PRIVATE_NO_STORE_HEADERS,
      },
    }
  );
}
