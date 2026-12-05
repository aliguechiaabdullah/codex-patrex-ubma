import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { AcademicCalendarType, Prisma, RoomStatus, UsageType, UserRole } from "@prisma/client";
import { prisma } from "../prisma";
import { sendDevEmail } from "../mailer";
import { createNotification } from "../notifications";
import { emitPatrexEvent } from "../events";
import { getCampusNow } from "../clock";
import { DEFAULT_TIMETABLE_SLOTS } from "../timetable-slots";
import {
  getTimetableGridConfig,
  validateAcademicTimetableInterval,
} from "../services/timetable-slots";
import { scanLegacyTimetableMismatches } from "../services/timetable-migration";
import { getSystemSettings } from "../services/reservations";
import { advanceDemoClock, runScheduledJobs } from "../services/jobs";
import { computeCampusAnalyticsDashboard } from "../services/reports";
import { getRoleDashboardSummary } from "../services/dashboards";
import {
  isDemoResetEnvironmentAllowed,
  isDevConsoleEnabled,
  isDevRawSqlEnabled,
  maskSensitiveData,
  recordDeveloperAudit,
  type DeveloperContext,
} from "./security";

export const UNIVERSITY_USER_ROLES: UserRole[] = [
  "STUDENT",
  "TEACHER",
  "FACULTY_ROOM_MANAGER",
  "MAINTENANCE_MANAGER",
  "MAINTENANCE_AGENT",
  "DEPT_HEAD",
  "FACULTY",
  "RECTORATE",
  "LAB_DIRECTOR",
  "ATS_STAFF",
];

export type KnownTableId =
  | "users"
  | "faculties"
  | "organizational_units"
  | "buildings"
  | "building_opening_schedules"
  | "rooms"
  | "academic_semesters"
  | "semester_room_allocations"
  | "shared_allocation_slots"
  | "timetable_slots"
  | "timetable_slot_migration_items"
  | "reservations"
  | "maintenance_tickets"
  | "academic_calendar_entries"
  | "system_settings"
  | "notifications"
  | "audit_logs"
  | "developer_audit_logs"
  | "api_clients";

export interface TableCatalogEntry {
  id: KnownTableId;
  label: string;
  description: string;
  sensitiveFields: string[];
}

export const KNOWN_TABLES: TableCatalogEntry[] = [
  { id: "users", label: "Users", description: "University accounts (password hashes masked)", sensitiveFields: ["passwordHash"] },
  { id: "faculties", label: "Faculties", description: "Official UBMA faculties", sensitiveFields: [] },
  { id: "organizational_units", label: "Organizational Units", description: "Departments, labs, services, deaneries", sensitiveFields: [] },
  { id: "buildings", label: "Buildings", description: "Campus buildings & condition", sensitiveFields: [] },
  { id: "building_opening_schedules", label: "Building Schedules", description: "Per-building weekday open/close rules", sensitiveFields: [] },
  { id: "rooms", label: "Rooms", description: "Campus rooms, capacities & status", sensitiveFields: [] },
  { id: "academic_semesters", label: "Academic Semesters", description: "Published & draft semester spans", sensitiveFields: [] },
  { id: "semester_room_allocations", label: "Semester Allocations", description: "Room-to-unit allocations", sensitiveFields: [] },
  { id: "shared_allocation_slots", label: "Shared Weekly Slots", description: "Department shared timetable slices", sensitiveFields: [] },
  { id: "timetable_slots", label: "Timetable Slots", description: "Fixed time grid + break configuration", sensitiveFields: [] },
  { id: "timetable_slot_migration_items", label: "Timetable Migration Items", description: "Legacy slot conflict review queue", sensitiveFields: [] },
  { id: "reservations", label: "Reservations", description: "Room booking lifecycle & references", sensitiveFields: [] },
  { id: "maintenance_tickets", label: "Maintenance Tickets", description: "Maintenance requests & SLAs", sensitiveFields: [] },
  { id: "academic_calendar_entries", label: "Academic Calendar", description: "Holidays, exams & university windows", sensitiveFields: [] },
  { id: "system_settings", label: "System Settings", description: "Priorities, SLA hours & opening defaults", sensitiveFields: ["webhookUrl"] },
  { id: "notifications", label: "Notifications", description: "User notifications & read timestamps", sensitiveFields: [] },
  { id: "audit_logs", label: "University Audit Logs", description: "Normal operational audit history", sensitiveFields: [] },
  { id: "developer_audit_logs", label: "Developer Audit Logs", description: "Immutable developer action ledger", sensitiveFields: [] },
  { id: "api_clients", label: "API Clients", description: "External R2/R6 integrations (keys masked)", sensitiveFields: ["keyHash"] },
];

export function requireValidReason(reason?: string): { ok: true; reason: string } | { ok: false; error: string } {
  const clean = (reason || "").trim();
  if (clean.length < 5) {
    return {
      ok: false,
      error: "A written reason (minimum 5 characters) is required for every developer write action.",
    };
  }
  return { ok: true, reason: clean };
}

function isValidHhMm(v: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

function isValidIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

function sanitizeSqlRow(row: Record<string, unknown>): Record<string, unknown> {
  const hiddenColumns = new Set(["password_hash", "key_hash", "secret", "token", "webhook_url"]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (hiddenColumns.has(k.toLowerCase())) {
      out[k] = v ? "[MASKED]" : null;
    } else if (typeof v === "bigint") {
      out[k] = v.toString();
    } else {
      out[k] = maskSensitiveData(v);
    }
  }
  return out;
}

export async function browseKnownTable(params: {
  table: string;
  q?: string;
  page?: number;
  pageSize?: number;
}) {
  const entry = KNOWN_TABLES.find((t) => t.id === params.table);
  if (!entry) {
    return { ok: false as const, status: 400, error: "Unknown table identifier." };
  }

  const page = Math.max(1, Math.trunc(params.page ?? 1));
  const pageSize = Math.min(50, Math.max(5, Math.trunc(params.pageSize ?? 20)));
  const skip = (page - 1) * pageSize;
  const q = (params.q || "").trim();

  let total = 0;
  let rawRows: unknown[] = [];

  switch (entry.id) {
    case "users": {
      const where: Prisma.UserWhereInput = q
        ? {
            OR: [
              { email: { contains: q, mode: "insensitive" } },
              { fullName: { contains: q, mode: "insensitive" } },
            ],
          }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.user.count({ where }),
        prisma.user.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            email: true,
            fullName: true,
            fullNameAr: true,
            role: true,
            locale: true,
            isActive: true,
            unit: { select: { code: true, name: true } },
            createdAt: true,
            updatedAt: true,
          },
        }),
      ]);
      break;
    }
    case "faculties": {
      const where: Prisma.FacultyWhereInput = q
        ? { OR: [{ code: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.faculty.count({ where }),
        prisma.faculty.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: { code: "asc" },
          include: { _count: { select: { units: true, buildings: true, rooms: true } } },
        }),
      ]);
      break;
    }
    case "organizational_units": {
      const where: Prisma.OrganizationalUnitWhereInput = q
        ? { OR: [{ code: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.organizationalUnit.count({ where }),
        prisma.organizationalUnit.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: { code: "asc" },
          include: {
            faculty: { select: { code: true, name: true } },
            _count: { select: { users: true, rooms: true } },
          },
        }),
      ]);
      break;
    }
    case "buildings": {
      const where: Prisma.BuildingWhereInput = q
        ? { OR: [{ code: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.building.count({ where }),
        prisma.building.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: { code: "asc" },
          include: {
            faculty: { select: { code: true, name: true } },
            openingSchedules: { orderBy: { dayOfWeek: "asc" } },
            _count: { select: { rooms: true } },
          },
        }),
      ]);
      break;
    }
    case "building_opening_schedules": {
      const where: Prisma.BuildingOpeningScheduleWhereInput = q
        ? { building: { OR: [{ code: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.buildingOpeningSchedule.count({ where }),
        prisma.buildingOpeningSchedule.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: [{ buildingId: "asc" }, { dayOfWeek: "asc" }],
          include: { building: { select: { code: true, name: true } } },
        }),
      ]);
      break;
    }
    case "rooms": {
      const where: Prisma.RoomWhereInput = q
        ? {
            OR: [
              { code: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
            ],
          }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.room.count({ where }),
        prisma.room.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: { code: "asc" },
          include: {
            building: { select: { code: true, name: true } },
            faculty: { select: { code: true, name: true } },
            responsibleUnit: { select: { code: true, name: true } },
          },
        }),
      ]);
      break;
    }
    case "academic_semesters": {
      [total, rawRows] = await Promise.all([
        prisma.academicSemester.count(),
        prisma.academicSemester.findMany({
          skip,
          take: pageSize,
          orderBy: { startDate: "desc" },
          include: { _count: { select: { allocations: true, sharedSlots: true } } },
        }),
      ]);
      break;
    }
    case "semester_room_allocations": {
      [total, rawRows] = await Promise.all([
        prisma.semesterRoomAllocation.count(),
        prisma.semesterRoomAllocation.findMany({
          skip,
          take: pageSize,
          orderBy: { createdAt: "desc" },
          include: {
            semester: { select: { code: true, status: true } },
            room: { select: { code: true, name: true } },
            assignedUnit: { select: { code: true, name: true } },
          },
        }),
      ]);
      break;
    }
    case "shared_allocation_slots": {
      [total, rawRows] = await Promise.all([
        prisma.sharedAllocationSlot.count(),
        prisma.sharedAllocationSlot.findMany({
          skip,
          take: pageSize,
          orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
          include: {
            semester: { select: { code: true } },
            room: { select: { code: true, name: true } },
            unit: { select: { code: true, name: true } },
          },
        }),
      ]);
      break;
    }
    case "timetable_slots": {
      [total, rawRows] = await Promise.all([
        prisma.timetableSlot.count(),
        prisma.timetableSlot.findMany({
          skip,
          take: pageSize,
          orderBy: { slotOrder: "asc" },
        }),
      ]);
      break;
    }
    case "timetable_slot_migration_items": {
      [total, rawRows] = await Promise.all([
        prisma.timetableSlotMigrationItem.count(),
        prisma.timetableSlotMigrationItem.findMany({
          skip,
          take: pageSize,
          orderBy: { createdAt: "desc" },
        }),
      ]);
      break;
    }
    case "reservations": {
      const where: Prisma.ReservationWhereInput = q
        ? {
            OR: [
              { referenceCode: { contains: q, mode: "insensitive" } },
              { purpose: { contains: q, mode: "insensitive" } },
              { room: { code: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.reservation.count({ where }),
        prisma.reservation.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: { startTime: "desc" },
          include: {
            room: { select: { code: true, name: true } },
            requester: { select: { email: true, fullName: true, role: true } },
          },
        }),
      ]);
      break;
    }
    case "maintenance_tickets": {
      const where: Prisma.MaintenanceTicketWhereInput = q
        ? {
            OR: [
              { ticketNumber: { contains: q, mode: "insensitive" } },
              { description: { contains: q, mode: "insensitive" } },
              { room: { code: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.maintenanceTicket.count({ where }),
        prisma.maintenanceTicket.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: { createdAt: "desc" },
          include: {
            room: { select: { code: true, name: true } },
            reporter: { select: { email: true, fullName: true } },
            assignedAgent: { select: { email: true, fullName: true } },
          },
        }),
      ]);
      break;
    }
    case "academic_calendar_entries": {
      const where: Prisma.AcademicCalendarEntryWhereInput = q
        ? { OR: [{ code: { contains: q, mode: "insensitive" } }, { title: { contains: q, mode: "insensitive" } }] }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.academicCalendarEntry.count({ where }),
        prisma.academicCalendarEntry.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: { startDate: "asc" },
          include: { faculty: { select: { code: true, name: true } } },
        }),
      ]);
      break;
    }
    case "system_settings": {
      [total, rawRows] = await Promise.all([
        prisma.systemSettings.count(),
        prisma.systemSettings.findMany({ skip, take: pageSize }),
      ]);
      break;
    }
    case "notifications": {
      [total, rawRows] = await Promise.all([
        prisma.notification.count(),
        prisma.notification.findMany({
          skip,
          take: pageSize,
          orderBy: { createdAt: "desc" },
          include: { user: { select: { email: true, fullName: true } } },
        }),
      ]);
      break;
    }
    case "audit_logs": {
      const where: Prisma.AuditLogWhereInput = q
        ? {
            OR: [
              { action: { contains: q, mode: "insensitive" } },
              { entityType: { contains: q, mode: "insensitive" } },
            ],
          }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.auditLog.count({ where }),
        prisma.auditLog.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: { createdAt: "desc" },
          include: { actor: { select: { email: true, fullName: true, role: true } } },
        }),
      ]);
      break;
    }
    case "developer_audit_logs": {
      const where: Prisma.DeveloperAuditLogWhereInput = q
        ? {
            OR: [
              { action: { contains: q, mode: "insensitive" } },
              { actorEmail: { contains: q, mode: "insensitive" } },
              { entityType: { contains: q, mode: "insensitive" } },
            ],
          }
        : {};
      [total, rawRows] = await Promise.all([
        prisma.developerAuditLog.count({ where }),
        prisma.developerAuditLog.findMany({
          where,
          skip,
          take: pageSize,
          orderBy: { createdAt: "desc" },
        }),
      ]);
      break;
    }
    case "api_clients": {
      [total, rawRows] = await Promise.all([
        prisma.apiClient.count(),
        prisma.apiClient.findMany({
          skip,
          take: pageSize,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            name: true,
            systemCode: true,
            keyPrefix: true,
            isActive: true,
            lastUsedAt: true,
            createdAt: true,
            defaultUser: { select: { email: true, role: true } },
          },
        }),
      ]);
      break;
    }
  }

  return {
    ok: true as const,
    table: entry,
    total,
    page,
    pageSize,
    rows: maskSensitiveData(rawRows),
  };
}

export async function getSafeEditorsState() {
  const [grid, settings, buildings, calendarEntries, rooms, units, lastFlagAudit] = await Promise.all([
    getTimetableGridConfig(),
    getSystemSettings(),
    prisma.building.findMany({
      orderBy: { code: "asc" },
      include: { openingSchedules: { orderBy: { dayOfWeek: "asc" } } },
    }),
    prisma.academicCalendarEntry.findMany({
      orderBy: { startDate: "asc" },
      include: { faculty: { select: { id: true, code: true, name: true } } },
    }),
    prisma.room.findMany({
      orderBy: { code: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        nameEn: true,
        nameAr: true,
        type: true,
        status: true,
        normalCapacity: true,
        maxCapacity: true,
        examCapacity: true,
        wheelchairAccess: true,
        freeUseEligible: true,
        externalRentEligible: true,
        hourlyRateDzd: true,
        notes: true,
      },
    }),
    prisma.organizationalUnit.findMany({
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, nameEn: true, nameAr: true, type: true },
    }),
    prisma.developerAuditLog.findFirst({
      where: { entityType: "FeatureFlags" },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return {
    timetableSlots: grid.slots,
    systemSettings: maskSensitiveData(settings),
    buildings,
    calendarEntries,
    rooms,
    units,
    featureFlags: [
      {
        key: "enforceOpeningHours",
        label: "Enforce building/campus opening hours",
        effectiveValue: settings.enforceOpeningHours,
        source: "database",
        writable: true,
        lastChangedAt: settings.updatedAt.toISOString(),
        lastChangedBy: lastFlagAudit?.actorEmail ?? null,
      },
      {
        key: "DEV_CONSOLE_ENABLED",
        label: "Developer Console master gate",
        effectiveValue: isDevConsoleEnabled(),
        source: "environment",
        writable: false,
        lastChangedAt: null,
        lastChangedBy: null,
      },
      {
        key: "DEV_CONSOLE_SQL_ENABLED",
        label: "Dev-only Read-Only SQL console",
        effectiveValue: isDevRawSqlEnabled(),
        source: "environment",
        writable: false,
        lastChangedAt: null,
        lastChangedBy: null,
      },
      {
        key: "PATREX_DEMO_MODE",
        label: "Non-prod Demo Mode / Reset allowance",
        effectiveValue: isDemoResetEnvironmentAllowed(),
        source: "environment",
        writable: false,
        lastChangedAt: null,
        lastChangedBy: null,
      },
      {
        key: "ENABLE_DEMO_CLOCK",
        label: "Demo campus clock simulation",
        effectiveValue: process.env.ENABLE_DEMO_CLOCK !== "false",
        source: "environment",
        writable: false,
        lastChangedAt: null,
        lastChangedBy: null,
      },
    ],
  };
}

export interface SafeEditInput {
  kind:
    | "timetable_slots"
    | "building_schedule"
    | "calendar_entry"
    | "system_settings"
    | "room_metadata"
    | "unit_metadata"
    | "feature_flags";
  dryRun?: boolean;
  reason?: string;
  payload: Record<string, unknown>;
}

const VALID_USAGE_TYPES = new Set<string>(Object.values(UsageType));

export async function applySafeEditorChange(ctx: DeveloperContext, input: SafeEditInput) {
  const dryRun = Boolean(input.dryRun);
  const reasonCheck = dryRun ? { ok: true as const, reason: (input.reason || "Dry-run preview").trim() } : requireValidReason(input.reason);
  if (!reasonCheck.ok) {
    return { ok: false as const, status: 400, error: reasonCheck.error };
  }

  const auditAndReject = async (entityType: string, entityId: string | null, errorMsg: string, before?: unknown) => {
    if (!dryRun) {
      await recordDeveloperAudit({
        requestId: ctx.requestId,
        actorId: ctx.user.id,
        actorEmail: ctx.user.email,
        action: `EDIT_${input.kind.toUpperCase()}`,
        entityType,
        entityId,
        before,
        reason: reasonCheck.reason,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        outcome: "REJECTED",
        errorMessage: errorMsg,
      });
    }
    return { ok: false as const, status: 400, error: errorMsg };
  };

  if (input.kind === "timetable_slots") {
    const rawSlots = input.payload.slots;
    if (!Array.isArray(rawSlots) || rawSlots.length === 0) {
      return auditAndReject("TimetableSlot", "grid", "slots array is required.");
    }

    const before = await prisma.timetableSlot.findMany({ orderBy: { slotOrder: "asc" } });
    const normalized = rawSlots.map((raw, idx) => {
      const r = raw as Record<string, unknown>;
      return {
        id: typeof r.id === "string" && r.id.trim() ? r.id.trim() : `tt-slot-${idx + 1}`,
        slotOrder: Number(r.slotOrder ?? idx + 1),
        code: String(r.code || `S${idx + 1}`).trim().toUpperCase(),
        label: String(r.label || "").trim(),
        startTime: String(r.startTime || "").trim(),
        endTime: String(r.endTime || "").trim(),
        isBreak: Boolean(r.isBreak),
        isActive: r.isActive === undefined ? true : Boolean(r.isActive),
      };
    });

    const seenCodes = new Set<string>();
    for (const s of normalized) {
      if (!s.code || !s.label || !isValidHhMm(s.startTime) || !isValidHhMm(s.endTime) || s.startTime >= s.endTime) {
        return auditAndReject("TimetableSlot", "grid", `Invalid slot definition for ${s.code || "row"}: require code, label, and HH:MM startTime < endTime.`, before);
      }
      if (seenCodes.has(s.code)) {
        return auditAndReject("TimetableSlot", "grid", `Duplicate slot code ${s.code}.`, before);
      }
      seenCodes.add(s.code);
    }

    const active = normalized.filter((s) => s.isActive).sort((a, b) => a.startTime.localeCompare(b.startTime));
    if (!active.some((s) => !s.isBreak)) {
      return auditAndReject("TimetableSlot", "grid", "At least one active teaching slot is required.", before);
    }
    for (let i = 1; i < active.length; i++) {
      if (active[i].startTime < active[i - 1].endTime) {
        return auditAndReject(
          "TimetableSlot",
          "grid",
          `RG-TIMETABLE-GRID: Active slots overlap (${active[i - 1].code} ${active[i - 1].startTime}-${active[i - 1].endTime} and ${active[i].code} ${active[i].startTime}-${active[i].endTime}).`,
          before
        );
      }
    }

    const settings = await getSystemSettings();
    const outOfHours = active.find(
      (s) => s.startTime < settings.openingHour || s.endTime > settings.closingHour
    );
    if (outOfHours && settings.enforceOpeningHours) {
      return auditAndReject(
        "TimetableSlot",
        "grid",
        `RG-06: Slot ${outOfHours.code} (${outOfHours.startTime}-${outOfHours.endTime}) falls outside campus opening hours (${settings.openingHour}-${settings.closingHour}).`,
        before
      );
    }

    const [sharedSlots, futureRegular] = await Promise.all([
      prisma.sharedAllocationSlot.findMany({ select: { id: true, startTime: true, endTime: true } }),
      prisma.reservation.findMany({
        where: {
          usageType: "REGULAR_CLASS",
          status: { in: ["REQUESTED", "CONFIRMED"] },
          startTime: { gte: new Date() },
        },
        select: { id: true, referenceCode: true, startTime: true, endTime: true },
      }),
    ]);

    const fmtAlgiersTime = (d: Date) =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Algiers",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(d);

    const affectedShared: string[] = [];
    for (const ss of sharedSlots) {
      const check = await validateAcademicTimetableInterval({
        startTime: ss.startTime,
        endTime: ss.endTime,
        mode: "SHARED_BLOCK",
        slots: normalized,
      });
      if (!check.ok) affectedShared.push(ss.id);
    }
    const affectedRes: string[] = [];
    for (const r of futureRegular) {
      const st = fmtAlgiersTime(r.startTime);
      const et = fmtAlgiersTime(r.endTime);
      const check = await validateAcademicTimetableInterval({
        startTime: st,
        endTime: et,
        mode: "SINGLE_CLASS",
        slots: normalized,
      });
      if (!check.ok) affectedRes.push(r.referenceCode);
    }

    const affectedCount = affectedShared.length + affectedRes.length;
    if (dryRun) {
      return {
        ok: true as const,
        dryRun: true,
        before,
        after: normalized,
        affectedCount,
        affectedDetails: {
          incompatibleSharedSlots: affectedShared.length,
          incompatibleFutureRegularClasses: affectedRes.slice(0, 10),
        },
      };
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.timetableSlot.deleteMany({});
      await tx.timetableSlot.createMany({ data: normalized });
      return tx.timetableSlot.findMany({ orderBy: { slotOrder: "asc" } });
    });

    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "EDIT_TIMETABLE_SLOTS",
      entityType: "TimetableSlot",
      entityId: "grid",
      before,
      after: updated,
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    emitPatrexEvent({ type: "settings.updated" });
    return { ok: true as const, dryRun: false, data: updated, affectedCount };
  }

  if (input.kind === "building_schedule") {
    const buildingId = String(input.payload.buildingId || "").trim();
    const dayOfWeek = Number(input.payload.dayOfWeek);
    const openTime = String(input.payload.openTime || "").trim();
    const closeTime = String(input.payload.closeTime || "").trim();
    const isClosed = Boolean(input.payload.isClosed);

    if (!buildingId || !Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      return auditAndReject("BuildingOpeningSchedule", buildingId || null, "Valid buildingId and dayOfWeek (0..6) are required.");
    }
    if (!isClosed && (!isValidHhMm(openTime) || !isValidHhMm(closeTime) || openTime >= closeTime)) {
      return auditAndReject("BuildingOpeningSchedule", buildingId, "RG-06: Open building schedule requires HH:MM openTime < closeTime.");
    }
    const building = await prisma.building.findUnique({ where: { id: buildingId } });
    if (!building) {
      return auditAndReject("BuildingOpeningSchedule", buildingId, "Building not found.");
    }

    const before = await prisma.buildingOpeningSchedule.findUnique({
      where: { buildingId_dayOfWeek: { buildingId, dayOfWeek } },
    });
    const nextValue = {
      buildingId,
      dayOfWeek,
      openTime: isClosed ? "00:00" : openTime,
      closeTime: isClosed ? "00:00" : closeTime,
      isClosed,
    };

    const futureConfirmed = await prisma.reservation.findMany({
      where: {
        status: "CONFIRMED",
        startTime: { gte: new Date() },
        room: { buildingId },
      },
      select: { id: true, referenceCode: true, startTime: true, endTime: true },
      take: 25,
    });
    const conflictingRefs = futureConfirmed
      .filter((r) => {
        const dow = Number(
          new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Algiers", weekday: "short" })
            .format(r.startTime)
        );
        void dow;
        const jsDay = new Date(
          new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(r.startTime) + "T12:00:00Z"
        ).getUTCDay();
        if (jsDay !== dayOfWeek) return false;
        if (isClosed) return true;
        const st = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Algiers", hour: "2-digit", minute: "2-digit", hour12: false }).format(r.startTime);
        const et = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Algiers", hour: "2-digit", minute: "2-digit", hour12: false }).format(r.endTime);
        return st < openTime || et > closeTime;
      })
      .map((r) => r.referenceCode);

    if (dryRun) {
      return {
        ok: true as const,
        dryRun: true,
        before,
        after: nextValue,
        affectedCount: conflictingRefs.length,
        affectedDetails: { conflictingConfirmedReservations: conflictingRefs },
      };
    }

    const updated = await prisma.$transaction((tx) =>
      tx.buildingOpeningSchedule.upsert({
        where: { buildingId_dayOfWeek: { buildingId, dayOfWeek } },
        update: {
          openTime: nextValue.openTime,
          closeTime: nextValue.closeTime,
          isClosed,
        },
        create: nextValue,
      })
    );

    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "EDIT_BUILDING_SCHEDULE",
      entityType: "BuildingOpeningSchedule",
      entityId: updated.id,
      before,
      after: updated,
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    emitPatrexEvent({ type: "settings.updated" });
    return { ok: true as const, dryRun: false, data: updated, affectedCount: conflictingRefs.length };
  }

  if (input.kind === "calendar_entry") {
    const id = typeof input.payload.id === "string" && input.payload.id.trim() ? input.payload.id.trim() : null;
    const code = String(input.payload.code || "").trim().toUpperCase();
    const title = String(input.payload.title || "").trim();
    const titleEn = String(input.payload.titleEn || title).trim();
    const titleAr = String(input.payload.titleAr || title).trim();
    const type = String(input.payload.type || "HOLIDAY") as AcademicCalendarType;
    const startDate = String(input.payload.startDate || "").trim();
    const endDate = String(input.payload.endDate || "").trim();
    const facultyId = typeof input.payload.facultyId === "string" && input.payload.facultyId.trim() ? input.payload.facultyId.trim() : null;

    if (!code || !title || !isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
      return auditAndReject("AcademicCalendarEntry", id ?? code, "Calendar entry requires code, title, and valid YYYY-MM-DD startDate <= endDate.");
    }
    const allowedTypes = new Set(["HOLIDAY", "VACATION", "EXAM_PERIOD", "RAMADAN"]);
    if (!allowedTypes.has(type)) {
      return auditAndReject("AcademicCalendarEntry", id ?? code, `Invalid AcademicCalendarType: ${type}`);
    }

    const before = id
      ? await prisma.academicCalendarEntry.findUnique({ where: { id } })
      : await prisma.academicCalendarEntry.findUnique({ where: { code } });

    const overlapsConfirmed =
      type === "HOLIDAY" || type === "VACATION"
        ? await prisma.reservation.count({
            where: {
              status: "CONFIRMED",
              startTime: { gte: new Date(`${startDate}T00:00:00+01:00`) },
              endTime: { lte: new Date(`${endDate}T23:59:59+01:00`) },
              ...(facultyId ? { room: { facultyId } } : {}),
            },
          })
        : 0;

    const nextValue = { code, title, titleEn, titleAr, type, startDate, endDate, facultyId };
    if (dryRun) {
      return {
        ok: true as const,
        dryRun: true,
        before,
        after: nextValue,
        affectedCount: overlapsConfirmed,
        affectedDetails: { confirmedReservationsInsideWindow: overlapsConfirmed },
      };
    }

    const saved = await prisma.$transaction((tx) =>
      id
        ? tx.academicCalendarEntry.update({ where: { id }, data: nextValue })
        : tx.academicCalendarEntry.upsert({ where: { code }, update: nextValue, create: nextValue })
    );

    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: before ? "UPDATE_CALENDAR_ENTRY" : "CREATE_CALENDAR_ENTRY",
      entityType: "AcademicCalendarEntry",
      entityId: saved.id,
      before,
      after: saved,
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    emitPatrexEvent({ type: "settings.updated" });
    return { ok: true as const, dryRun: false, data: saved, affectedCount: overlapsConfirmed };
  }

  if (input.kind === "system_settings" || input.kind === "feature_flags") {
    const before = await getSystemSettings();
    const nextOpeningHour =
      input.payload.openingHour !== undefined ? String(input.payload.openingHour).trim() : before.openingHour;
    const nextClosingHour =
      input.payload.closingHour !== undefined ? String(input.payload.closingHour).trim() : before.closingHour;
    const nextEnforceOpeningHours =
      input.payload.enforceOpeningHours !== undefined
        ? Boolean(input.payload.enforceOpeningHours)
        : before.enforceOpeningHours;
    const nextMinLeadHours =
      input.payload.minLeadHours !== undefined ? Number(input.payload.minLeadHours) : before.minLeadHours;
    const nextMaxLeadDays =
      input.payload.maxLeadDays !== undefined ? Number(input.payload.maxLeadDays) : before.maxLeadDays;
    const nextReminderHours =
      input.payload.reminderHours !== undefined ? Number(input.payload.reminderHours) : before.reminderHours;
    const nextSlaUrgent =
      input.payload.slaUrgentHours !== undefined ? Number(input.payload.slaUrgentHours) : before.slaUrgentHours;
    const nextSlaImportant =
      input.payload.slaImportantHours !== undefined ? Number(input.payload.slaImportantHours) : before.slaImportantHours;
    const nextSlaNormal =
      input.payload.slaNormalHours !== undefined ? Number(input.payload.slaNormalHours) : before.slaNormalHours;
    const nextUnderused =
      input.payload.underusedThresholdPercent !== undefined
        ? Number(input.payload.underusedThresholdPercent)
        : before.underusedThresholdPercent;
    const nextPriorityOrder = Array.isArray(input.payload.priorityOrder)
      ? input.payload.priorityOrder.map(String)
      : before.priorityOrder;
    const nextExamPriorityOrder = Array.isArray(input.payload.examPriorityOrder)
      ? input.payload.examPriorityOrder.map(String)
      : before.examPriorityOrder;

    if (!isValidHhMm(nextOpeningHour) || !isValidHhMm(nextClosingHour) || nextOpeningHour >= nextClosingHour) {
      return auditAndReject("SystemSettings", "1", "RG-06: Valid HH:MM openingHour < closingHour required.", before);
    }
    if (nextMinLeadHours < 0 || nextMaxLeadDays < 1 || nextReminderHours < 1) {
      return auditAndReject("SystemSettings", "1", "Invalid lead or reminder threshold.", before);
    }
    if (nextSlaUrgent < 1 || nextSlaImportant < nextSlaUrgent || nextSlaNormal < nextSlaImportant) {
      return auditAndReject("SystemSettings", "1", "SLA thresholds must satisfy 1 <= urgent <= important <= normal.", before);
    }
    if (nextUnderused < 0 || nextUnderused > 100) {
      return auditAndReject("SystemSettings", "1", "underusedThresholdPercent must be between 0 and 100.", before);
    }
    if (
      nextPriorityOrder.some((u) => !VALID_USAGE_TYPES.has(u)) ||
      nextExamPriorityOrder.some((u) => !VALID_USAGE_TYPES.has(u))
    ) {
      return auditAndReject("SystemSettings", "1", "Priority lists may only contain valid UsageType enum values.", before);
    }

    const nextData = {
      priorityOrder: nextPriorityOrder,
      examPriorityOrder: nextExamPriorityOrder,
      openingHour: nextOpeningHour,
      closingHour: nextClosingHour,
      enforceOpeningHours: nextEnforceOpeningHours,
      minLeadHours: nextMinLeadHours,
      maxLeadDays: nextMaxLeadDays,
      reminderHours: nextReminderHours,
      slaUrgentHours: nextSlaUrgent,
      slaImportantHours: nextSlaImportant,
      slaNormalHours: nextSlaNormal,
      underusedThresholdPercent: nextUnderused,
      updatedById: ctx.user.id,
    };

    if (dryRun) {
      return { ok: true as const, dryRun: true, before: maskSensitiveData(before), after: nextData, affectedCount: 1 };
    }

    const updated = await prisma.$transaction((tx) =>
      tx.systemSettings.update({
        where: { id: 1 },
        data: nextData,
      })
    );

    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: input.kind === "feature_flags" ? "UPDATE_FEATURE_FLAG" : "UPDATE_SYSTEM_SETTINGS",
      entityType: input.kind === "feature_flags" ? "FeatureFlags" : "SystemSettings",
      entityId: "1",
      before,
      after: updated,
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    emitPatrexEvent({ type: "settings.updated" });
    return { ok: true as const, dryRun: false, data: maskSensitiveData(updated), affectedCount: 1 };
  }

  if (input.kind === "room_metadata") {
    const roomId = String(input.payload.id || "").trim();
    if (!roomId) return auditAndReject("Room", null, "roomId is required.");
    const before = await prisma.room.findUnique({ where: { id: roomId } });
    if (!before) return auditAndReject("Room", roomId, "Room not found.");

    const normalCapacity = input.payload.normalCapacity !== undefined ? Number(input.payload.normalCapacity) : before.normalCapacity;
    const maxCapacity = input.payload.maxCapacity !== undefined ? Number(input.payload.maxCapacity) : before.maxCapacity;
    const examCapacity = input.payload.examCapacity !== undefined ? Number(input.payload.examCapacity) : before.examCapacity;
    const nextStatus = (input.payload.status !== undefined ? String(input.payload.status) : before.status) as RoomStatus;
    const hourlyRateDzd =
      input.payload.hourlyRateDzd === null || input.payload.hourlyRateDzd === ""
        ? null
        : input.payload.hourlyRateDzd !== undefined
          ? Number(input.payload.hourlyRateDzd)
          : before.hourlyRateDzd;

    if (examCapacity < 1 || normalCapacity < 1 || examCapacity > normalCapacity || normalCapacity > maxCapacity) {
      return auditAndReject("Room", roomId, "Room capacities must satisfy 1 <= examCapacity <= normalCapacity <= maxCapacity.", before);
    }
    if (hourlyRateDzd !== null && (Number.isNaN(hourlyRateDzd) || hourlyRateDzd < 0)) {
      return auditAndReject("Room", roomId, "hourlyRateDzd must be >= 0.", before);
    }
    if (nextStatus === "AVAILABLE") {
      const openBlocking = await prisma.maintenanceTicket.findFirst({
        where: {
          roomId,
          isBlocking: true,
          status: { in: ["REPORTED", "SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
        },
        select: { ticketNumber: true },
      });
      if (openBlocking) {
        return auditAndReject(
          "Room",
          roomId,
          `RG-13: Cannot force room ${before.code} to AVAILABLE while blocking ticket ${openBlocking.ticketNumber} is still open.`,
          before
        );
      }
    }

    const exceedingReservations = await prisma.reservation.count({
      where: {
        roomId,
        status: "CONFIRMED",
        startTime: { gte: new Date() },
        headcount: { gt: maxCapacity },
      },
    });

    const nextData = {
      name: input.payload.name !== undefined ? String(input.payload.name).trim() : before.name,
      nameEn: input.payload.nameEn !== undefined ? String(input.payload.nameEn).trim() : before.nameEn,
      nameAr: input.payload.nameAr !== undefined ? String(input.payload.nameAr).trim() : before.nameAr,
      normalCapacity,
      maxCapacity,
      examCapacity,
      wheelchairAccess:
        input.payload.wheelchairAccess !== undefined ? Boolean(input.payload.wheelchairAccess) : before.wheelchairAccess,
      freeUseEligible:
        input.payload.freeUseEligible !== undefined ? Boolean(input.payload.freeUseEligible) : before.freeUseEligible,
      externalRentEligible:
        input.payload.externalRentEligible !== undefined
          ? Boolean(input.payload.externalRentEligible)
          : before.externalRentEligible,
      hourlyRateDzd,
      notes: input.payload.notes !== undefined ? (String(input.payload.notes).trim() || null) : before.notes,
      status: nextStatus,
    };

    if (dryRun) {
      return {
        ok: true as const,
        dryRun: true,
        before,
        after: nextData,
        affectedCount: exceedingReservations + 1,
        affectedDetails: { futureConfirmedExceedingMaxCapacity: exceedingReservations },
      };
    }

    const updated = await prisma.$transaction((tx) =>
      tx.room.update({ where: { id: roomId }, data: nextData })
    );
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "UPDATE_ROOM_METADATA",
      entityType: "Room",
      entityId: updated.id,
      before,
      after: updated,
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    emitPatrexEvent({ type: "settings.updated", roomId: updated.id });
    return { ok: true as const, dryRun: false, data: updated, affectedCount: exceedingReservations + 1 };
  }

  // unit_metadata
  const unitId = String(input.payload.id || "").trim();
  if (!unitId) return auditAndReject("OrganizationalUnit", null, "unitId is required.");
  const before = await prisma.organizationalUnit.findUnique({ where: { id: unitId } });
  if (!before) return auditAndReject("OrganizationalUnit", unitId, "Unit not found.");
  const nextData = {
    name: input.payload.name !== undefined ? String(input.payload.name).trim() : before.name,
    nameEn: input.payload.nameEn !== undefined ? String(input.payload.nameEn).trim() : before.nameEn,
    nameAr: input.payload.nameAr !== undefined ? String(input.payload.nameAr).trim() : before.nameAr,
  };
  if (!nextData.name || !nextData.nameEn || !nextData.nameAr) {
    return auditAndReject("OrganizationalUnit", unitId, "FR/EN/AR names are required.", before);
  }
  if (dryRun) {
    return { ok: true as const, dryRun: true, before, after: nextData, affectedCount: 1 };
  }
  const updated = await prisma.$transaction((tx) =>
    tx.organizationalUnit.update({ where: { id: unitId }, data: nextData })
  );
  await recordDeveloperAudit({
    requestId: ctx.requestId,
    actorId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: "UPDATE_UNIT_METADATA",
    entityType: "OrganizationalUnit",
    entityId: updated.id,
    before,
    after: updated,
    reason: reasonCheck.reason,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    outcome: "SUCCESS",
  });
  return { ok: true as const, dryRun: false, data: updated, affectedCount: 1 };
}

export async function runDomainDiagnostics() {
  const [confirmedOverlapRows, roomsWithTickets, pendingMigrations, failedWebhooks, recentReservations, openTickets] =
    await Promise.all([
      prisma.$queryRaw<Array<{ room_code: string; ref_a: string; ref_b: string; overlap_start: Date }>>`
        SELECT rm.code AS room_code, a.reference_code AS ref_a, b.reference_code AS ref_b, GREATEST(a.start_time, b.start_time) AS overlap_start
        FROM reservations a
        JOIN reservations b ON a.room_id = b.room_id AND a.id < b.id
        JOIN rooms rm ON rm.id = a.room_id
        WHERE a.status = 'CONFIRMED' AND b.status = 'CONFIRMED'
          AND a.start_time < b.end_time AND a.end_time > b.start_time
        LIMIT 20
      `,
      prisma.room.findMany({
        select: {
          id: true,
          code: true,
          status: true,
          maintenanceTickets: {
            where: {
              isBlocking: true,
              status: { in: ["REPORTED", "SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
            },
            select: { id: true, ticketNumber: true, status: true },
          },
        },
      }),
      prisma.timetableSlotMigrationItem.count({ where: { status: "PENDING_REVIEW" } }),
      prisma.webhookDeliveryLog.findMany({
        where: { delivered: false },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.reservation.findMany({
        where: { status: { in: ["REQUESTED", "CONFIRMED"] }, endTime: { gte: new Date(Date.now() - 86400000 * 7) } },
        orderBy: { startTime: "asc" },
        take: 30,
        select: {
          id: true,
          referenceCode: true,
          status: true,
          usageType: true,
          startTime: true,
          endTime: true,
          room: { select: { id: true, code: true, name: true } },
          requester: { select: { id: true, email: true, fullName: true } },
        },
      }),
      prisma.maintenanceTicket.findMany({
        where: { status: { not: "CLOSED" } },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true,
          ticketNumber: true,
          status: true,
          urgency: true,
          isBlocking: true,
          slaHours: true,
          escalationLevel: true,
          room: { select: { id: true, code: true, name: true, status: true } },
        },
      }),
    ]);

  const maintenanceMismatches = roomsWithTickets
    .filter(
      (r) =>
        (r.status === "MAINTENANCE" && r.maintenanceTickets.length === 0) ||
        (r.status === "AVAILABLE" && r.maintenanceTickets.length > 0)
    )
    .map((r) => ({
      roomId: r.id,
      roomCode: r.code,
      roomStatus: r.status,
      activeBlockingTickets: r.maintenanceTickets,
    }));

  const legacyScan = await scanLegacyTimetableMismatches();

  return {
    checkedAt: new Date().toISOString(),
    confirmedOverlaps: confirmedOverlapRows,
    maintenanceStatusMismatches: maintenanceMismatches,
    pendingTimetableMigrationItems: pendingMigrations,
    legacyTimetableScan: legacyScan,
    failedWebhooks: maskSensitiveData(failedWebhooks),
    activeReservationsSample: recentReservations,
    openMaintenanceTickets: openTickets,
  };
}

export async function performDomainRepair(
  ctx: DeveloperContext,
  params: {
    action: "CANCEL_RESERVATION" | "SYNC_ROOM_MAINTENANCE_STATUS" | "RESEND_NOTIFICATION" | "RECOMPUTE_METRICS";
    targetId?: string;
    confirmText?: string;
    reason?: string;
    dryRun?: boolean;
  }
) {
  const dryRun = Boolean(params.dryRun);
  const reasonCheck = dryRun
    ? { ok: true as const, reason: (params.reason || "Dry-run preview").trim() }
    : requireValidReason(params.reason);
  if (!reasonCheck.ok) {
    return { ok: false as const, status: 400, error: reasonCheck.error };
  }

  if (params.action === "CANCEL_RESERVATION") {
    const reservationId = (params.targetId || "").trim();
    if (!reservationId) return { ok: false as const, status: 400, error: "targetId reservationId required." };
    const existing = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: { room: { select: { id: true, code: true } }, requester: { select: { id: true, email: true } } },
    });
    if (!existing) return { ok: false as const, status: 404, error: "Reservation not found." };
    if (existing.status === "CANCELLED") {
      return { ok: false as const, status: 400, error: "Reservation is already CANCELLED." };
    }
    if (dryRun) {
      return {
        ok: true as const,
        dryRun: true,
        before: { status: existing.status, referenceCode: existing.referenceCode },
        after: { status: "CANCELLED", reason: reasonCheck.reason },
        expectedConfirmText: existing.referenceCode,
        affectedCount: 1,
      };
    }
    if ((params.confirmText || "").trim() !== existing.referenceCode) {
      await recordDeveloperAudit({
        requestId: ctx.requestId,
        actorId: ctx.user.id,
        actorEmail: ctx.user.email,
        action: "REPAIR_CANCEL_RESERVATION",
        entityType: "Reservation",
        entityId: existing.id,
        before: existing,
        reason: reasonCheck.reason,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        outcome: "REJECTED",
        errorMessage: `Confirmation mismatch (expected ${existing.referenceCode})`,
      });
      return { ok: false as const, status: 400, error: `Exact reference confirmation required: ${existing.referenceCode}` };
    }

    const campusNow = await getCampusNow();
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${existing.roomId}))`;
      const row = await tx.reservation.update({
        where: { id: existing.id },
        data: {
          status: "CANCELLED",
          decisionReason: `[DevConsole] ${reasonCheck.reason}`,
          decidedById: ctx.user.id,
          decidedAt: campusNow,
        },
      });
      await tx.reservationHistory.create({
        data: {
          reservationId: existing.id,
          actorId: ctx.user.id,
          action: "CANCELLED_BY_DEV_CONSOLE",
          fromStatus: existing.status,
          toStatus: "CANCELLED",
          note: reasonCheck.reason,
        },
      });
      return row;
    });

    await createNotification({
      userId: existing.requesterId,
      type: "RESERVATION_CANCELLED",
      titleFr: `Réservation annulée : ${existing.referenceCode}`,
      titleEn: `Reservation cancelled: ${existing.referenceCode}`,
      titleAr: `تم إلغاء الحجز: ${existing.referenceCode}`,
      bodyFr: `Motif support technique : ${reasonCheck.reason}`,
      bodyEn: `Technical support reason: ${reasonCheck.reason}`,
      bodyAr: `سبب الدعم التقني: ${reasonCheck.reason}`,
      linkUrl: "/reservations",
    });

    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "REPAIR_CANCEL_RESERVATION",
      entityType: "Reservation",
      entityId: existing.id,
      before: existing,
      after: updated,
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    emitPatrexEvent({ type: "reservation.updated", roomId: existing.roomId, reservationId: existing.id });
    return { ok: true as const, dryRun: false, data: updated };
  }

  if (params.action === "SYNC_ROOM_MAINTENANCE_STATUS") {
    const roomId = (params.targetId || "").trim();
    if (!roomId) return { ok: false as const, status: 400, error: "targetId roomId required." };
    const room = await prisma.room.findUnique({ where: { id: roomId } });
    if (!room) return { ok: false as const, status: 404, error: "Room not found." };
    const openBlockingCount = await prisma.maintenanceTicket.count({
      where: {
        roomId,
        isBlocking: true,
        status: { in: ["REPORTED", "SCHEDULED", "IN_PROGRESS", "ACCEPTED"] },
      },
    });
    const recommendedStatus: RoomStatus = openBlockingCount > 0 ? "MAINTENANCE" : "AVAILABLE";
    if (dryRun) {
      return {
        ok: true as const,
        dryRun: true,
        before: { code: room.code, status: room.status, openBlockingCount },
        after: { code: room.code, status: recommendedStatus },
        expectedConfirmText: room.code,
        affectedCount: room.status === recommendedStatus ? 0 : 1,
      };
    }
    if ((params.confirmText || "").trim() !== room.code) {
      return { ok: false as const, status: 400, error: `Exact room code confirmation required: ${room.code}` };
    }
    const updated = await prisma.$transaction((tx) =>
      tx.room.update({ where: { id: roomId }, data: { status: recommendedStatus } })
    );
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "REPAIR_SYNC_ROOM_STATUS",
      entityType: "Room",
      entityId: roomId,
      before: { status: room.status, openBlockingCount },
      after: { status: updated.status },
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    emitPatrexEvent({ type: "settings.updated", roomId });
    return { ok: true as const, dryRun: false, data: updated };
  }

  if (params.action === "RESEND_NOTIFICATION") {
    const reservationId = (params.targetId || "").trim();
    const existing = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: { room: { select: { code: true } } },
    });
    if (!existing) return { ok: false as const, status: 404, error: "Reservation not found." };
    if (dryRun) {
      return {
        ok: true as const,
        dryRun: true,
        before: { reservationId: existing.id, requesterId: existing.requesterId },
        after: { newNotificationFor: existing.requesterId, referenceCode: existing.referenceCode },
        affectedCount: 1,
      };
    }
    const notif = await createNotification({
      userId: existing.requesterId,
      type: "RESERVATION_REMINDER_48H",
      titleFr: `Rappel réservation ${existing.referenceCode} (${existing.room.code})`,
      titleEn: `Booking reminder ${existing.referenceCode} (${existing.room.code})`,
      titleAr: `تذكير بالحجز ${existing.referenceCode} (${existing.room.code})`,
      bodyFr: `Rappel support technique : ${reasonCheck.reason}`,
      bodyEn: `Support reminder: ${reasonCheck.reason}`,
      bodyAr: `تذكير الدعم التقني: ${reasonCheck.reason}`,
      linkUrl: "/reservations",
    });
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "REPAIR_RESEND_NOTIFICATION",
      entityType: "Notification",
      entityId: notif.id,
      after: { reservationId: existing.id, userId: existing.requesterId },
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    return { ok: true as const, dryRun: false, data: notif };
  }

  // RECOMPUTE_METRICS
  const now = await getCampusNow();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const analytics = await computeCampusAnalyticsDashboard({ user: ctx.user, month: `${y}-${m}` });
  const roleSummary = await getRoleDashboardSummary(ctx.user);
  if (!dryRun) {
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "RECOMPUTE_METRICS",
      entityType: "Analytics",
      entityId: `${y}-${m}`,
      after: { roleSummaryKeys: Object.keys(roleSummary) },
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
  }
  return { ok: true as const, dryRun, data: { month: `${y}-${m}`, analyticsSummary: analytics.kpis, roleSummary } };
}

export async function createJsonBackupSnapshot(ctx: DeveloperContext, reason?: string) {
  const cleanReason = (reason || "Manual JSON snapshot before administrative change").trim();
  const [
    universities,
    faculties,
    units,
    buildings,
    rooms,
    semesters,
    timetableSlots,
    settings,
    calendarEntries,
    reservations,
    tickets,
    users,
  ] = await Promise.all([
    prisma.university.findMany(),
    prisma.faculty.findMany(),
    prisma.organizationalUnit.findMany(),
    prisma.building.findMany({ include: { openingSchedules: true } }),
    prisma.room.findMany(),
    prisma.academicSemester.findMany({ include: { allocations: true, sharedSlots: true } }),
    prisma.timetableSlot.findMany({ orderBy: { slotOrder: "asc" } }),
    prisma.systemSettings.findMany(),
    prisma.academicCalendarEntry.findMany(),
    prisma.reservation.findMany({ include: { histories: true } }),
    prisma.maintenanceTicket.findMany({ include: { timelines: true } }),
    prisma.user.findMany({
      select: {
        id: true,
        email: true,
        fullName: true,
        fullNameAr: true,
        role: true,
        unitId: true,
        locale: true,
        isActive: true,
        createdAt: true,
      },
    }),
  ]);

  const snapshot = {
    schemaVersion: "patrex-json-snapshot-v1",
    generatedAt: new Date().toISOString(),
    generatedBy: ctx.user.email,
    note: "Sanitized logical JSON export (password hashes and API secrets intentionally excluded; use pg_dump for full physical backup).",
    counts: {
      faculties: faculties.length,
      organizationalUnits: units.length,
      buildings: buildings.length,
      rooms: rooms.length,
      semesters: semesters.length,
      timetableSlots: timetableSlots.length,
      reservations: reservations.length,
      maintenanceTickets: tickets.length,
      users: users.length,
    },
    data: {
      universities,
      faculties,
      units,
      buildings,
      rooms,
      semesters,
      timetableSlots,
      settings: maskSensitiveData(settings),
      calendarEntries,
      reservations,
      tickets,
      users,
    },
  };

  const jsonString = JSON.stringify(snapshot, null, 2);
  const sha256 = crypto.createHash("sha256").update(jsonString).digest("hex");

  await recordDeveloperAudit({
    requestId: ctx.requestId,
    actorId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: "CREATE_JSON_BACKUP_SNAPSHOT",
    entityType: "DatabaseSnapshot",
    entityId: sha256.slice(0, 16),
    after: { counts: snapshot.counts, sha256, bytes: Buffer.byteLength(jsonString, "utf8") },
    reason: cleanReason,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    outcome: "SUCCESS",
  });

  return {
    verified: true,
    sha256,
    filename: `patrex-snapshot-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
    jsonString,
    counts: snapshot.counts,
  };
}

export async function getSeedAndResetPreview() {
  const [faculties, units, buildings, rooms, reservations, tickets, users, lastBackup] = await Promise.all([
    prisma.faculty.count(),
    prisma.organizationalUnit.count(),
    prisma.building.count(),
    prisma.room.count(),
    prisma.reservation.count(),
    prisma.maintenanceTicket.count(),
    prisma.user.count({ where: { role: { not: "DEVELOPER" } } }),
    prisma.developerAuditLog.findFirst({
      where: { action: "CREATE_JSON_BACKUP_SNAPSHOT", outcome: "SUCCESS" },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  let refStats = { faculties: 0, departments: 0 };
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), "prisma", "ubma-reference.json"), "utf8");
    const parsed = JSON.parse(raw) as { faculties?: Array<{ departments?: unknown[] }> };
    refStats = {
      faculties: parsed.faculties?.length ?? 0,
      departments: (parsed.faculties || []).reduce((acc, f) => acc + (f.departments?.length ?? 0), 0),
    };
  } catch {
    // ignore missing file
  }

  return {
    demoResetAllowed: isDemoResetEnvironmentAllowed(),
    nodeEnv: process.env.NODE_ENV || "development",
    referenceDataset: {
      source: "prisma/ubma-reference.json",
      description: "Official UBMA institution name, 8 faculties, and official FAC-TEC department taxonomy.",
      ...refStats,
    },
    syntheticFixturesSummary: {
      description: "Demo rooms, timetable bookings, maintenance tickets, inventory items, and 11 demo role logins.",
      currentCounts: { faculties, units, buildings, rooms, reservations, tickets, universityUsers: users },
    },
    lastVerifiedJsonBackup: lastBackup
      ? {
          id: lastBackup.entityId,
          createdAt: lastBackup.createdAt.toISOString(),
          actorEmail: lastBackup.actorEmail,
          afterJson: lastBackup.afterJson,
        }
      : null,
    pgDumpCommand: 'pg_dump "$DATABASE_URL" --format=custom --no-owner --file="patrex-backup-$(date +%F).dump"',
    requiredConfirmText: "RESET_DEMO_DATA",
  };
}

export async function executeNonProdDemoReset(
  ctx: DeveloperContext,
  params: { confirmText?: string; backupAcknowledged?: boolean; reason?: string; dryRun?: boolean }
) {
  if (!isDemoResetEnvironmentAllowed()) {
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "RESET_DEMO_DATA",
      entityType: "Database",
      reason: params.reason || "Attempted in disallowed environment",
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "REJECTED",
      errorMessage: "Demo reset is disabled in production or when PATREX_DEMO_MODE=false.",
    });
    return {
      ok: false as const,
      status: 403,
      error: "Demo data reset is strictly disabled in production or when PATREX_DEMO_MODE=false.",
    };
  }

  if (params.dryRun) {
    const preview = await getSeedAndResetPreview();
    return { ok: true as const, dryRun: true, preview };
  }

  const reasonCheck = requireValidReason(params.reason);
  if (!reasonCheck.ok) {
    return { ok: false as const, status: 400, error: reasonCheck.error };
  }
  if (!params.backupAcknowledged) {
    return {
      ok: false as const,
      status: 400,
      error: "You must acknowledge manual/JSON backup verification before resetting demo fixtures.",
    };
  }
  if ((params.confirmText || "").trim() !== "RESET_DEMO_DATA") {
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "RESET_DEMO_DATA",
      entityType: "Database",
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "REJECTED",
      errorMessage: "Typed confirmation RESET_DEMO_DATA mismatch",
    });
    return { ok: false as const, status: 400, error: "Exact confirmation string RESET_DEMO_DATA is required." };
  }

  // Snapshot DEVELOPER accounts before runSeed() resets users, then restore them cleanly.
  const devUsers = await prisma.user.findMany({ where: { role: "DEVELOPER" } });
  const beforeCounts = await prisma.reservation.count();

  const { runSeed } = await import("../../../prisma/seed");
  await runSeed();

  for (const dev of devUsers) {
    await prisma.user.upsert({
      where: { id: dev.id },
      update: {
        email: dev.email,
        passwordHash: dev.passwordHash,
        fullName: dev.fullName,
        fullNameAr: dev.fullNameAr,
        role: "DEVELOPER",
        locale: dev.locale,
        isActive: dev.isActive,
        unitId: null,
      },
      create: {
        id: dev.id,
        email: dev.email,
        passwordHash: dev.passwordHash,
        fullName: dev.fullName,
        fullNameAr: dev.fullNameAr,
        role: "DEVELOPER",
        locale: dev.locale,
        isActive: dev.isActive,
        unitId: null,
      },
    });
  }

  await recordDeveloperAudit({
    requestId: ctx.requestId,
    actorId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: "RESET_DEMO_DATA",
    entityType: "Database",
    before: { reservations: beforeCounts },
    after: { restoredDeveloperCount: devUsers.length, defaultSlots: DEFAULT_TIMETABLE_SLOTS.length },
    reason: reasonCheck.reason,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    outcome: "SUCCESS",
  });

  emitPatrexEvent({ type: "settings.updated" });
  return { ok: true as const, dryRun: false, preservedDevelopers: devUsers.length };
}

export async function getOpsOverview() {
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as {
    name?: string;
    version?: string;
  };
  const started = Date.now();
  await prisma.$queryRaw`SELECT 1`;
  const dbLatencyMs = Date.now() - started;

  let migrations: Array<{ migration_name: string; finished_at: Date | null; applied_steps_count: number }> = [];
  try {
    migrations = await prisma.$queryRaw<
      Array<{ migration_name: string; finished_at: Date | null; applied_steps_count: number }>
    >`SELECT migration_name, finished_at, applied_steps_count FROM "_prisma_migrations" ORDER BY started_at DESC LIMIT 20`;
  } catch {
    migrations = [];
  }

  const [campusNow, settings, counts] = await Promise.all([
    getCampusNow(),
    getSystemSettings(),
    Promise.all([
      prisma.room.count(),
      prisma.reservation.count(),
      prisma.maintenanceTicket.count({ where: { status: { not: "CLOSED" } } }),
      prisma.developerAuditLog.count(),
    ]),
  ]);

  return {
    appName: pkg.name ?? "patrex",
    appVersion: pkg.version ?? "1.0.0",
    nodeVersion: process.version,
    nodeEnv: process.env.NODE_ENV || "development",
    timezone: "Africa/Algiers",
    campusNow: campusNow.toISOString(),
    demoClockOffsetHours: settings.demoClockOffsetHours,
    dbHealth: { ok: true, latencyMs: dbLatencyMs },
    migrations,
    counts: {
      rooms: counts[0],
      reservations: counts[1],
      openTickets: counts[2],
      developerAuditLogs: counts[3],
    },
    securityConfigSummary: {
      devConsoleEnabled: isDevConsoleEnabled(),
      rawSqlEnabled: isDevRawSqlEnabled(),
      demoResetAllowed: isDemoResetEnvironmentAllowed(),
      customSessionSecretSet: Boolean(process.env.SESSION_SECRET?.trim()),
      smtpConfigured: Boolean(process.env.SMTP_HOST?.trim()),
      ipAllowlistActive: Boolean(process.env.DEV_CONSOLE_ALLOWED_IPS?.trim()),
      emailAllowlistActive: Boolean(process.env.DEV_CONSOLE_ALLOWED_EMAILS?.trim()),
      mfaTotpConfigured: Boolean(process.env.DEV_CONSOLE_TOTP_SECRET?.trim()),
    },
  };
}

export async function runOpsAction(
  ctx: DeveloperContext,
  params: {
    action: "RUN_SCHEDULED_JOBS" | "ADVANCE_DEMO_CLOCK" | "SEND_TEST_EMAIL";
    addHours?: number;
    recipientEmail?: string;
    reason?: string;
  }
) {
  const reasonCheck = requireValidReason(params.reason);
  if (!reasonCheck.ok) {
    return { ok: false as const, status: 400, error: reasonCheck.error };
  }

  if (params.action === "RUN_SCHEDULED_JOBS") {
    const result = await runScheduledJobs();
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "OPS_RUN_SCHEDULED_JOBS",
      entityType: "Scheduler",
      after: result,
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    return { ok: true as const, data: result };
  }

  if (params.action === "ADVANCE_DEMO_CLOCK") {
    if (!isDemoResetEnvironmentAllowed()) {
      return { ok: false as const, status: 403, error: "Demo clock simulation is disabled in production." };
    }
    const hours = Number(params.addHours ?? 0);
    const result = await advanceDemoClock(ctx.user, hours);
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "OPS_ADVANCE_DEMO_CLOCK",
      entityType: "SystemSettings",
      entityId: "1",
      after: result,
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: result.ok ? "SUCCESS" : "REJECTED",
      errorMessage: result.ok ? undefined : result.message,
    });
    return result.ok
      ? { ok: true as const, data: result }
      : { ok: false as const, status: result.status, error: result.message };
  }

  // SEND_TEST_EMAIL
  const recipient = (params.recipientEmail || ctx.user.email).trim();
  const mailResult = await sendDevEmail({
    to: recipient,
    subject: "[PATREX Dev Console] SMTP / Notification Delivery Test",
    text: `Developer Console delivery test triggered by ${ctx.user.email}.\nReason: ${reasonCheck.reason}\nTimestamp: ${new Date().toISOString()}`,
  });
  await recordDeveloperAudit({
    requestId: ctx.requestId,
    actorId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: "OPS_SEND_TEST_EMAIL",
    entityType: "Mailer",
    after: { recipient, mailResult },
    reason: reasonCheck.reason,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    outcome: "SUCCESS",
  });
  return { ok: true as const, data: { recipient, mailResult } };
}

export async function listUniversityUsers(q?: string) {
  const cleanQ = (q || "").trim();
  const [users, units] = await Promise.all([
    prisma.user.findMany({
      where: {
        role: { not: "DEVELOPER" },
        ...(cleanQ
          ? {
              OR: [
                { email: { contains: cleanQ, mode: "insensitive" } },
                { fullName: { contains: cleanQ, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: [{ role: "asc" }, { email: "asc" }],
      take: 100,
      select: {
        id: true,
        email: true,
        fullName: true,
        fullNameAr: true,
        role: true,
        unitId: true,
        locale: true,
        isActive: true,
        createdAt: true,
        unit: { select: { id: true, code: true, name: true, type: true } },
      },
    }),
    prisma.organizationalUnit.findMany({
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, type: true },
    }),
  ]);
  return { users, units, assignableRoles: UNIVERSITY_USER_ROLES };
}

export async function mutateUniversityUser(
  ctx: DeveloperContext,
  params: {
    action: "CREATE_TEST_USER" | "UPDATE_USER" | "IMPERSONATE";
    userId?: string;
    email?: string;
    password?: string;
    fullName?: string;
    role?: string;
    unitId?: string | null;
    isActive?: boolean;
    confirmText?: string;
    reason?: string;
    dryRun?: boolean;
  }
) {
  if (params.action === "IMPERSONATE") {
    return {
      ok: false as const,
      status: 403,
      error: "Silent user impersonation is prohibited by the Developer Console security policy.",
    };
  }

  const dryRun = Boolean(params.dryRun);
  const reasonCheck = dryRun
    ? { ok: true as const, reason: (params.reason || "Dry-run preview").trim() }
    : requireValidReason(params.reason);
  if (!reasonCheck.ok) {
    return { ok: false as const, status: 400, error: reasonCheck.error };
  }

  if (params.role === "DEVELOPER") {
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "USER_ADMIN_BLOCKED_DEVELOPER_ROLE",
      entityType: "User",
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "REJECTED",
      errorMessage: "DEVELOPER role cannot be created or assigned via university user admin.",
    });
    return {
      ok: false as const,
      status: 403,
      error: "DEVELOPER role cannot be assigned in university user screens. Use CLI provisioning.",
    };
  }

  if (params.action === "CREATE_TEST_USER") {
    if (!isDemoResetEnvironmentAllowed()) {
      return { ok: false as const, status: 403, error: "Creating test users is disabled in production." };
    }
    const email = (params.email || "").trim().toLowerCase();
    const fullName = (params.fullName || "").trim();
    const role = params.role as UserRole;
    const password = params.password || "";
    if (!email.includes("@") || !fullName || !UNIVERSITY_USER_ROLES.includes(role) || password.length < 8) {
      return { ok: false as const, status: 400, error: "Valid email, fullName, university role, and password (>= 8 chars) required." };
    }
    if (dryRun) {
      return { ok: true as const, dryRun: true, after: { email, fullName, role, unitId: params.unitId ?? null }, affectedCount: 1 };
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const created = await prisma.user.create({
      data: {
        email,
        fullName,
        role,
        unitId: params.unitId || null,
        passwordHash,
        locale: "fr",
        isActive: true,
      },
      select: { id: true, email: true, fullName: true, role: true, unitId: true, isActive: true },
    });
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "CREATE_UNIVERSITY_TEST_USER",
      entityType: "User",
      entityId: created.id,
      after: created,
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    return { ok: true as const, dryRun: false, data: created };
  }

  // UPDATE_USER
  const userId = (params.userId || "").trim();
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, fullName: true, role: true, unitId: true, isActive: true },
  });
  if (!target || target.role === "DEVELOPER") {
    return { ok: false as const, status: 404, error: "University user not found." };
  }
  const nextRole = params.role ? (params.role as UserRole) : target.role;
  if (!UNIVERSITY_USER_ROLES.includes(nextRole)) {
    return { ok: false as const, status: 400, error: "Invalid university role." };
  }
  const nextUnitId = params.unitId === undefined ? target.unitId : params.unitId;
  const nextActive = params.isActive === undefined ? target.isActive : Boolean(params.isActive);

  if (dryRun) {
    return {
      ok: true as const,
      dryRun: true,
      before: target,
      after: { ...target, role: nextRole, unitId: nextUnitId, isActive: nextActive },
      expectedConfirmText: target.email,
      affectedCount: 1,
    };
  }

  if ((params.confirmText || "").trim().toLowerCase() !== target.email.toLowerCase()) {
    return { ok: false as const, status: 400, error: `Exact user email confirmation required: ${target.email}` };
  }

  const updated = await prisma.user.update({
    where: { id: target.id },
    data: { role: nextRole, unitId: nextUnitId, isActive: nextActive },
    select: { id: true, email: true, fullName: true, role: true, unitId: true, isActive: true },
  });

  await recordDeveloperAudit({
    requestId: ctx.requestId,
    actorId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: "UPDATE_UNIVERSITY_USER",
    entityType: "User",
    entityId: updated.id,
    before: target,
    after: updated,
    reason: reasonCheck.reason,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    outcome: "SUCCESS",
  });
  return { ok: true as const, dryRun: false, data: updated };
}

export async function listDeveloperAuditLogs(params: {
  q?: string;
  outcome?: string;
  page?: number;
  pageSize?: number;
}) {
  const page = Math.max(1, Math.trunc(params.page ?? 1));
  const pageSize = Math.min(100, Math.max(10, Math.trunc(params.pageSize ?? 25)));
  const q = (params.q || "").trim();
  const outcome = (params.outcome || "").trim();

  const where: Prisma.DeveloperAuditLogWhereInput = {
    ...(outcome ? { outcome } : {}),
    ...(q
      ? {
          OR: [
            { action: { contains: q, mode: "insensitive" } },
            { actorEmail: { contains: q, mode: "insensitive" } },
            { entityType: { contains: q, mode: "insensitive" } },
            { reason: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, logs] = await Promise.all([
    prisma.developerAuditLog.count({ where }),
    prisma.developerAuditLog.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return { total, page, pageSize, logs };
}

const SQL_FORBIDDEN_PATTERN =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|CALL|DO|EXECUTE|MERGE|REPLACE|VACUUM|COMMENT|SECURITY|SET)\b/i;

export async function executeDevReadOnlySql(
  ctx: DeveloperContext,
  params: { sql?: string; reason?: string }
) {
  if (!isDevRawSqlEnabled()) {
    return {
      ok: false as const,
      status: 403,
      error: "Read-only SQL console is disabled (requires non-production + DEV_CONSOLE_SQL_ENABLED=true).",
    };
  }
  const reasonCheck = requireValidReason(params.reason);
  if (!reasonCheck.ok) {
    return { ok: false as const, status: 400, error: reasonCheck.error };
  }

  const rawSql = (params.sql || "").trim().replace(/;+\s*$/, "");
  if (!rawSql) {
    return { ok: false as const, status: 400, error: "SQL query is required." };
  }
  if (rawSql.includes(";")) {
    return { ok: false as const, status: 400, error: "Multiple SQL statements are not allowed." };
  }
  if (!/^(SELECT|WITH)\b/i.test(rawSql) || SQL_FORBIDDEN_PATTERN.test(rawSql)) {
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "RAW_SQL_READ_ONLY",
      entityType: "PostgreSQL",
      after: { sql: rawSql.slice(0, 500) },
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "REJECTED",
      errorMessage: "Only single read-only SELECT / WITH queries are permitted.",
    });
    return { ok: false as const, status: 400, error: "Only single read-only SELECT or WITH queries are permitted." };
  }

  const cappedSql = `SELECT * FROM (${rawSql}) AS dev_readonly_q LIMIT 100`;
  try {
    const rows = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL TRANSACTION READ ONLY`);
      await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '3000ms'`);
      return tx.$queryRawUnsafe<Array<Record<string, unknown>>>(cappedSql);
    });
    const sanitized = rows.map(sanitizeSqlRow);

    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "RAW_SQL_READ_ONLY",
      entityType: "PostgreSQL",
      after: { sql: rawSql.slice(0, 500), rowCount: sanitized.length },
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "SUCCESS",
    });
    return { ok: true as const, rows: sanitized, maxRowsCap: 100 };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "SQL execution failed";
    await recordDeveloperAudit({
      requestId: ctx.requestId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      action: "RAW_SQL_READ_ONLY",
      entityType: "PostgreSQL",
      after: { sql: rawSql.slice(0, 500) },
      reason: reasonCheck.reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      outcome: "FAILED",
      errorMessage: msg,
    });
    return { ok: false as const, status: 400, error: msg };
  }
}
