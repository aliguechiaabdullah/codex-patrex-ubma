import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { OwnerScope } from "@prisma/client";
import { prisma } from "../prisma";
import { canManageRoomRegister, type SessionUser } from "../permissions";
import {
  canViewReservationIdentity,
  resolveUserScope,
  scopedInventoryWhere,
} from "../policy";
import type { Locale } from "../i18n/types";
import { addDaysToDateStr, getAlgiersDateParts, parseAlgiersDateTime } from "./calendar";
import { formatDateDDMMYYYY } from "../timetable-slots";
import { computeCampusAnalyticsDashboard } from "./reports";

function csvCell(val: string | number | boolean | null | undefined): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function buildPatrexPdfBuffer(
  locale: Locale,
  title: string,
  subtitle: string,
  drawBody: (doc: PDFKit.PDFDocument, align: "left" | "right") => void
): Promise<Buffer> {
  const arabicFontPath = path.resolve(process.cwd(), "assets/fonts/NotoSansArabic-Regular.ttf");
  const latinFontPath = path.resolve(process.cwd(), "assets/fonts/NotoSans-Regular.ttf");
  const logoPath = path.resolve(process.cwd(), "public/brand/ubma-logo.png");

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 38, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    if (locale === "ar" && fs.existsSync(arabicFontPath)) {
      doc.registerFont("PatrexFont", arabicFontPath);
      doc.font("PatrexFont");
    } else if (fs.existsSync(latinFontPath)) {
      doc.registerFont("PatrexFont", latinFontPath);
      doc.font("PatrexFont");
    }

    const align: "left" | "right" = locale === "ar" ? "right" : "left";

    if (fs.existsSync(logoPath)) {
      try {
        doc.image(logoPath, 38, 30, { width: 32 });
      } catch {
        // Ignore non-critical logo draw errors
      }
    }

    doc
      .fillColor("#991B1B")
      .fontSize(15)
      .text(`UBMA · Patrex R13 — ${title}`, 80, 34, { align: "left" });
    doc.fillColor("#4B5563").fontSize(9.5).text(subtitle, 80, 54, { align: "left" });
    doc.moveDown(1.4);
    doc.x = 38;

    drawBody(doc, align);
    doc.end();
  });
}

/**
 * D-01 Fiche descriptive d'une salle (PDF)
 */
export async function exportD01RoomSheetPdf(
  roomId: string,
  locale: Locale,
  actor?: SessionUser
): Promise<Buffer | null> {
  const scope = actor ? await resolveUserScope(actor) : null;
  const canManage = actor ? undefined : true;
  const room = await prisma.room.findUnique({
    where: { id: roomId },
    include: {
      faculty: true,
      building: true,
      block: true,
      floor: true,
      responsibleUnit: true,
      inventoryItems: { orderBy: { inventoryCode: "asc" }, take: 50 },
      semesterAllocations: {
        include: { semester: true, assignedUnit: true, sharedSlots: { include: { unit: true } } },
        orderBy: { createdAt: "desc" },
        take: 3,
      },
      maintenanceTickets: {
        orderBy: { createdAt: "desc" },
        take: 10,
      },
    },
  });

  if (!room) return null;
  const showDraftAlloc = canManage ?? (actor ? canManageRoomRegister(actor, room) : false);
  room.semesterAllocations = room.semesterAllocations
    .filter((a) => showDraftAlloc || (a.status === "PUBLISHED" && a.semester.status !== "DRAFT"))
    .map((a) => ({
      ...a,
      sharedSlots:
        scope && actor?.role === "DEPT_HEAD"
          ? a.sharedSlots.filter((s) => scope.activeUnitIds.includes(s.unitId))
          : a.sharedSlots,
    }));

  return buildPatrexPdfBuffer(
    locale,
    `D-01 Fiche Salle — ${room.code}`,
    `${room.name} (${room.ownerScope === "RECTORATE" ? "Rectorat Central" : room.faculty?.name ?? ""})`,
    (doc, align) => {
      doc.fillColor("#111827").fontSize(11).text("1. Identification & Capacités", { align });
      doc.fontSize(9.5).fillColor("#374151");
      doc.text(
        `Code: ${room.code} | Type: ${room.type} | Statut: ${room.status} | Etat: ${room.condition ?? "N/A"}`,
        { align }
      );
      doc.text(
        `Bâtiment: ${room.building.code} (${room.building.name}) | Bloc ${room.block.code} | Étage ${room.floor.label}`,
        { align }
      );
      doc.text(
        `Capacité nominale: ${room.normalCapacity} | Max: ${room.maxCapacity} | Examen (EMD 50%): ${room.examCapacity} | Surface: ${room.areaSqm} m² | PMR: ${room.wheelchairAccess ? "Oui" : "Non"}`,
        { align }
      );
      doc.text(`Équipements: ${room.facilities.join(", ") || "Aucun"}`, { align });
      doc.moveDown(0.7);

      doc.fillColor("#111827").fontSize(11).text("2. Affectations semestrielles (M2)", { align });
      doc.fontSize(9.5).fillColor("#374151");
      if (room.semesterAllocations.length === 0) {
        doc.text(
          room.ownerScope === "RECTORATE"
            ? "Salle centrale sous gouvernance directe du Rectorat (N3)."
            : "Aucune affectation semestrielle enregistrée (pool faculté).",
          { align }
        );
      } else {
        for (const alloc of room.semesterAllocations) {
          const targetLabel = alloc.isShared
            ? `Partagée (${alloc.sharedSlots.length} créneaux)`
            : alloc.assignedUnit?.name ?? "Non affectée (Faculté)";
          doc.text(
            `• ${alloc.semester.code} [${alloc.status}] -> ${targetLabel}`,
            { align }
          );
        }
      }
      doc.moveDown(0.7);

      doc.fillColor("#111827").fontSize(11).text(`3. Inventaire R7 rattaché (${room.inventoryItems.length} articles)`, { align });
      doc.fontSize(9).fillColor("#374151");
      for (const item of room.inventoryItems.slice(0, 25)) {
        doc.text(
          `${item.inventoryCode} — ${item.description} [${item.category} | ${item.condition}]`,
          { align }
        );
      }
      doc.moveDown(0.7);

      doc.fillColor("#111827").fontSize(11).text(`4. Historique Maintenance récent (${room.maintenanceTickets.length})`, { align });
      doc.fontSize(9).fillColor("#374151");
      for (const t of room.maintenanceTickets) {
        doc.text(
          `${t.ticketNumber} [${t.status} | ${t.urgency}] ${t.description.slice(0, 90)}`,
          { align }
        );
      }
    }
  );
}

/**
 * D-02 Planning hebdomadaire d'une salle (PDF) — partage le calcul d'occupation R13
 */
export async function exportD02WeeklyPlanPdf(params: {
  user: SessionUser;
  roomId: string;
  weekStart: string; // YYYY-MM-DD
  locale: Locale;
}): Promise<Buffer | null> {
  const room = await prisma.room.findUnique({
    where: { id: params.roomId },
    include: { faculty: true, building: true },
  });
  if (!room) return null;

  const weekEnd = addDaysToDateStr(params.weekStart, 6);
  const startUtc = parseAlgiersDateTime(params.weekStart, "00:00");
  const endUtc = parseAlgiersDateTime(addDaysToDateStr(params.weekStart, 7), "00:00");

  const [bookings, maint, dash] = await Promise.all([
    prisma.reservation.findMany({
      where: {
        roomId: room.id,
        status: { in: ["CONFIRMED", "REQUESTED"] },
        startTime: { lt: endUtc },
        endTime: { gt: startUtc },
      },
      include: { requester: { select: { fullName: true } } },
      orderBy: { startTime: "asc" },
    }),
    prisma.maintenanceTicket.findMany({
      where: {
        roomId: room.id,
        status: { in: ["SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
        scheduledStart: { lt: endUtc },
        scheduledEnd: { gt: startUtc },
      },
      orderBy: { scheduledStart: "asc" },
    }),
    computeCampusAnalyticsDashboard({
      user: params.user,
      preset: "custom",
      from: params.weekStart,
      to: weekEnd,
      buildingId: room.buildingId,
    }),
  ]);

  const roomMetric = dash.rooms.find((r) => r.roomId === room.id);
  const scope = await resolveUserScope(params.user);
  const showBookingDetails = bookings.map((b) =>
    canViewReservationIdentity({ requesterId: b.requesterId, room }, scope)
  );

  return buildPatrexPdfBuffer(
    params.locale,
    `D-02 Planning Hebdomadaire — ${room.code}`,
    `Semaine du ${formatDateDDMMYYYY(params.weekStart)} au ${formatDateDDMMYYYY(weekEnd)} (Africa/Algiers) | Taux réservé: ${roomMetric?.occupancyRate ?? "N/A"}%`,
    (doc, align) => {
      doc.fillColor("#111827").fontSize(11).text("Synthèse hebdomadaire", { align });
      doc.fontSize(9.5).fillColor("#374151");
      doc.text(
        `Heures réservées confirmées: ${roomMetric?.bookedHours ?? 0}h / Ouverture: ${roomMetric?.openingHours ?? 0}h | Réel utilisé: ${roomMetric?.usedHours ?? 0}h`,
        { align }
      );
      doc.moveDown(0.7);

      doc.fillColor("#111827").fontSize(11).text("Créneaux réservés (EDT R2 & Demandes)", { align });
      doc.fontSize(9).fillColor("#374151");
      if (bookings.length === 0) {
        doc.text("Aucune réservation sur cette semaine.", { align });
      } else {
        for (let idx = 0; idx < bookings.length; idx++) {
          const b = bookings[idx];
          const canSeeIdentity = showBookingDetails[idx];
          const sp = getAlgiersDateParts(b.startTime);
          const ep = getAlgiersDateParts(b.endTime);
          doc.text(
            canSeeIdentity
              ? `${formatDateDDMMYYYY(sp.dateStr)} ${sp.timeStr}-${ep.timeStr} | ${b.referenceCode} [${b.status}/${b.usageStatus}] ${b.usageType} — ${b.purpose} (${b.requester.fullName})`
              : `${formatDateDDMMYYYY(sp.dateStr)} ${sp.timeStr}-${ep.timeStr} | Créneau occupé (${b.status})`,
            { align }
          );
        }
      }
      doc.moveDown(0.7);

      doc.fillColor("#111827").fontSize(11).text("Interventions de maintenance planifiées", { align });
      doc.fontSize(9).fillColor("#374151");
      if (maint.length === 0) {
        doc.text("Aucune intervention sur cette semaine.", { align });
      } else {
        for (const m of maint) {
          const sp = m.scheduledStart ? getAlgiersDateParts(m.scheduledStart) : null;
          const ep = m.scheduledEnd ? getAlgiersDateParts(m.scheduledEnd) : null;
          doc.text(
            `${sp ? `${formatDateDDMMYYYY(sp.dateStr)} ${sp.timeStr}-${ep?.timeStr ?? ""}` : "Non planifié"} | ${m.ticketNumber} [${m.isBlocking ? "BLOQUANT" : "NON BLOQUANT"}] ${m.description.slice(0, 75)}`,
            { align }
          );
        }
      }
    }
  );
}

/**
 * D-03 Inventaire mobilier d'un local / faculté (CSV & PDF)
 */
export async function exportD03Inventory(params: {
  user?: SessionUser;
  facultyId?: string;
  roomId?: string;
  ownerScope?: OwnerScope;
  format: "csv" | "pdf";
  locale: Locale;
}): Promise<{ contentType: string; filename: string; body: string | Buffer }> {
  const scope = params.user ? await resolveUserScope(params.user) : null;
  const scopeWhere = scope ? scopedInventoryWhere(scope) : {};
  const items = await prisma.inventoryItem.findMany({
    where: {
      AND: [
        scopeWhere,
        {
          ...(params.roomId ? { currentRoomId: params.roomId } : {}),
          ...(params.facultyId || params.ownerScope
            ? {
                currentRoom: {
                  ...(params.facultyId ? { facultyId: params.facultyId } : {}),
                  ...(params.ownerScope ? { ownerScope: params.ownerScope } : {}),
                },
              }
            : {}),
        },
      ],
    },
    include: {
      currentRoom: {
        select: {
          code: true,
          name: true,
          ownerScope: true,
          faculty: { select: { code: true } },
        },
      },
      movements: { take: 1, orderBy: { movedAt: "desc" } },
    },
    orderBy: [{ inventoryCode: "asc" }],
  });

  if (params.format === "csv") {
    const lines = [
      ["Code Inventaire R7", "Description", "Catégorie", "État", "Date Entrée", "Salle Actuelle", "Faculté / Périmètre", "Dernier Mouvement"].map(csvCell).join(","),
    ];
    for (const item of items) {
      const scope =
        item.currentRoom.ownerScope === "RECTORATE"
          ? "RECTORATE"
          : item.currentRoom.faculty?.code ?? "";
      const lastMove = item.movements[0]
        ? `${item.movements[0].movedAt.toISOString().slice(0, 10)} (${item.movements[0].reason})`
        : "";
      lines.push(
        [
          item.inventoryCode,
          item.description,
          item.category,
          item.condition,
          item.entryDate.toISOString().slice(0, 10),
          `${item.currentRoom.code} - ${item.currentRoom.name}`,
          scope,
          lastMove,
        ]
          .map(csvCell)
          .join(",")
      );
    }
    return {
      contentType: "text/csv; charset=utf-8",
      filename: "D-03-inventaire-r7.csv",
      body: "\uFEFF" + lines.join("\n"),
    };
  }

  const pdf = await buildPatrexPdfBuffer(
    params.locale,
    "D-03 Inventaire Mobilier & Équipements R7",
    `Total articles: ${items.length}`,
    (doc, align) => {
      doc.fontSize(9).fillColor("#374151");
      for (const item of items.slice(0, 200)) {
        doc.text(
          `${item.inventoryCode} | ${item.currentRoom.code} | ${item.condition} | ${item.category} — ${item.description}`,
          { align }
        );
      }
      if (items.length > 200) {
        doc.moveDown(0.5);
        doc.text(`... ${items.length - 200} articles supplémentaires disponibles en export CSV.`, { align });
      }
    }
  );
  return {
    contentType: "application/pdf",
    filename: "D-03-inventaire-r7.pdf",
    body: pdf,
  };
}

/**
 * D-04 Rapport mensuel d'occupation : Taux réservé vs Taux réel utilisé (CSV & PDF)
 */
export async function exportD04MonthlyOccupancy(params: {
  user: SessionUser;
  month: string;
  facultyId?: string | null;
  buildingId?: string | null;
  format: "csv" | "pdf";
  locale: Locale;
}): Promise<{ contentType: string; filename: string; body: string | Buffer }> {
  const dash = await computeCampusAnalyticsDashboard({
    user: params.user,
    preset: "month",
    month: params.month,
    facultyId: params.facultyId,
    buildingId: params.buildingId,
    systemWideAggregate: params.user.role === "RECTORATE" && !params.facultyId,
  });

  if (params.format === "csv") {
    const lines = [
      ["UBMA Patrex", "D-04 Rapport Mensuel Occupation (Réservé vs Réel)", params.month].map(csvCell).join(","),
      [
        "Synthèse",
        `Taux réservé: ${dash.kpis.occupancyRate ?? "N/A"}%`,
        `Taux réel utilisé: ${dash.kpis.actualOccupancyRate ?? "N/A"}%`,
        `Heures réservées: ${dash.kpis.totalBookedHours}h`,
        `Heures utilisées: ${dash.kpis.totalUsedHours}h`,
        `Heures non utilisées: ${dash.kpis.totalNotUsedHours}h`,
        `Heures usage inconnu: ${dash.kpis.totalUnknownUsageHours}h`,
        `Couverture déclarée: ${dash.kpis.declaredCoveragePercent ?? "N/A"}%`,
      ]
        .map(csvCell)
        .join(","),
      "",
      [
        "Code",
        "Nom / Bâtiment",
        "Heures Réservées (h)",
        "Heures Réelles Utilisées (h)",
        "Heures Non Utilisées (h)",
        "Usage Inconnu (h)",
        "Ouverture Planifiée (h)",
        "Taux Réservé (%)",
        "Taux Réel (%)",
      ]
        .map(csvCell)
        .join(","),
    ];

    if (dash.isAggregateOnly) {
      for (const f of dash.byFaculty) {
        lines.push(
          [f.code, f.name, f.bookedHours, "", "", "", f.availableHours, f.occupancyRate ?? "N/A", ""]
            .map(csvCell)
            .join(",")
        );
      }
      if (dash.centralAggregate) {
        const c = dash.centralAggregate;
        lines.push(
          [c.code, c.name, c.bookedHours, "", "", "", c.availableHours, c.occupancyRate ?? "N/A", ""]
            .map(csvCell)
            .join(",")
        );
      }
    } else {
      for (const r of dash.rooms) {
        lines.push(
          [
            r.code,
            `${r.name} (${r.buildingCode})`,
            r.bookedHours,
            r.usedHours,
            r.notUsedHours,
            r.unknownUsageHours,
            r.openingHours,
            r.occupancyRate ?? "N/A",
            r.actualOccupancyRate ?? "N/A",
          ]
            .map(csvCell)
            .join(",")
        );
      }
    }

    return {
      contentType: "text/csv; charset=utf-8",
      filename: `D-04-occupation-${params.month}.csv`,
      body: "\uFEFF" + lines.join("\n"),
    };
  }

  const pdf = await buildPatrexPdfBuffer(
    params.locale,
    `D-04 Occupation Mensuelle — ${params.month}`,
    `Réservé: ${dash.kpis.occupancyRate ?? "N/A"}% (${dash.kpis.totalBookedHours}h) | Réel utilisé: ${dash.kpis.actualOccupancyRate ?? "N/A"}% (${dash.kpis.totalUsedHours}h) | Ouverture: ${dash.kpis.totalOpeningHours}h`,
    (doc, align) => {
      doc.fillColor("#111827").fontSize(10.5).text("Comparatif Réservé vs Utilisation Réelle", { align });
      doc.fontSize(9).fillColor("#374151");
      doc.text(
        `Couverture présence/déclaration: ${dash.kpis.declaredCoveragePercent ?? "N/A"}% | Non utilisé: ${dash.kpis.totalNotUsedHours}h | Inconnu: ${dash.kpis.totalUnknownUsageHours}h`,
        { align }
      );
      doc.moveDown(0.5);

      if (dash.isAggregateOnly) {
        for (const f of dash.byFaculty) {
          doc.text(
            `${f.code} — ${f.name}: ${f.bookedHours}h / ${f.availableHours}h (${f.occupancyRate ?? "N/A"}%)`,
            { align }
          );
        }
        if (dash.centralAggregate) {
          const c = dash.centralAggregate;
          doc.text(
            `${c.code} — ${c.name}: ${c.bookedHours}h / ${c.availableHours}h (${c.occupancyRate ?? "N/A"}%)`,
            { align }
          );
        }
      } else {
        for (const r of dash.rooms.slice(0, 60)) {
          doc.text(
            `${r.code} (${r.buildingCode}) | Réservé: ${r.bookedHours}h (${r.occupancyRate ?? "N/A"}%) | Réel: ${r.usedHours}h (${r.actualOccupancyRate ?? "N/A"}%) | Ouverture: ${r.openingHours}h`,
            { align }
          );
        }
      }
    }
  );
  return {
    contentType: "application/pdf",
    filename: `D-04-occupation-${params.month}.pdf`,
    body: pdf,
  };
}

/**
 * D-05 Tableau des affectations semestrielles par département et créneaux partagés (CSV & PDF)
 */
export async function exportD05SemesterAllocations(params: {
  user?: SessionUser;
  semesterId?: string;
  facultyId?: string;
  format: "csv" | "pdf";
  locale: Locale;
}): Promise<{ contentType: string; filename: string; body: string | Buffer }> {
  const scope = params.user ? await resolveUserScope(params.user) : null;
  const isDeptHead = params.user?.role === "DEPT_HEAD";
  const semester = params.semesterId
    ? await prisma.academicSemester.findUnique({ where: { id: params.semesterId } })
    : await prisma.academicSemester.findFirst({ orderBy: [{ status: "asc" }, { startDate: "desc" }] });

  const allocationsRaw = semester
    ? await prisma.semesterRoomAllocation.findMany({
        where: {
          semesterId: semester.id,
          ...(isDeptHead ? { status: "PUBLISHED", semester: { status: { not: "DRAFT" } } } : {}),
          ...(isDeptHead && scope
            ? {
                OR: [
                  { assignedUnitId: { in: scope.activeUnitIds } },
                  { sharedSlots: { some: { unitId: { in: scope.activeUnitIds } } } },
                ],
              }
            : params.facultyId
              ? { room: { facultyId: params.facultyId } }
              : {}),
        },
        include: {
          room: {
            select: { code: true, name: true, type: true, faculty: { select: { code: true } } },
          },
          assignedUnit: { select: { code: true, name: true } },
          sharedSlots: {
            include: { unit: { select: { code: true, name: true } } },
            orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
          },
        },
        orderBy: { room: { code: "asc" } },
      })
    : [];

  const allocations = isDeptHead && scope
    ? allocationsRaw.map((a) => ({
        ...a,
        sharedSlots: a.sharedSlots.filter((s) => scope.activeUnitIds.includes(s.unitId)),
      }))
    : allocationsRaw;

  if (params.format === "csv") {
    const lines = [
      ["Semestre", "Faculté", "Code Salle", "Salle", "Type", "Statut Affectation", "Mode", "Département / Créneaux Partagés"].map(csvCell).join(","),
    ];
    for (const a of allocations) {
      const target = a.isShared
        ? a.sharedSlots.map((s) => `J${s.dayOfWeek} ${s.startTime}-${s.endTime}: ${s.unit.code}`).join(" | ")
        : a.assignedUnit
          ? `${a.assignedUnit.code} - ${a.assignedUnit.name}`
          : "Non affectée (Pool Faculté)";
      lines.push(
        [
          semester?.code ?? "",
          a.room.faculty?.code ?? "RECTORATE",
          a.room.code,
          a.room.name,
          a.room.type,
          a.status,
          a.isShared ? "PARTAGÉE" : "EXCLUSIVE",
          target,
        ]
          .map(csvCell)
          .join(",")
      );
    }
    return {
      contentType: "text/csv; charset=utf-8",
      filename: `D-05-affectations-${semester?.code ?? "semestre"}.csv`,
      body: "\uFEFF" + lines.join("\n"),
    };
  }

  const pdf = await buildPatrexPdfBuffer(
    params.locale,
    `D-05 Affectations Semestrielles — ${semester?.code ?? "N/A"}`,
    `Lignes d'affectation: ${allocations.length}`,
    (doc, align) => {
      doc.fontSize(9).fillColor("#374151");
      for (const a of allocations.slice(0, 120)) {
        const target = a.isShared
          ? a.sharedSlots.map((s) => `J${s.dayOfWeek} ${s.startTime}-${s.endTime} ${s.unit.code}`).join("; ")
          : a.assignedUnit?.code ?? "POOL FACULTÉ";
        doc.text(
          `${a.room.code} (${a.room.type}) [${a.status}] -> ${target}`,
          { align }
        );
      }
    }
  );
  return {
    contentType: "application/pdf",
    filename: `D-05-affectations-${semester?.code ?? "semestre"}.pdf`,
    body: pdf,
  };
}
