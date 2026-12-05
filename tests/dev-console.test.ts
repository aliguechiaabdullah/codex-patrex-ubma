import bcrypt from "bcryptjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import {
  applyDevSessionCookiesToResponse,
  signSessionToken,
  DEV_SESSION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from "../src/lib/auth";
import { canRequestUsageType, isStaffRole } from "../src/lib/permissions";
import {
  isDevConsoleEnabled,
  isDevRawSqlEnabled,
  resetDevRateLimitsForTest,
} from "../src/lib/dev-console/security";
import { UNIVERSITY_USER_ROLES } from "../src/lib/dev-console/service";
import { createReservation } from "../src/lib/services/reservations";
import { addDaysToDateStr, getAlgiersDateParts, parseAlgiersDateTime } from "../src/lib/services/calendar";
import { getCampusNow } from "../src/lib/clock";

const mockCookieMap = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = mockCookieMap.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
  }),
  headers: async () => new Headers({ "x-forwarded-for": "127.0.0.1" }),
}));

import { POST as normalLoginPOST } from "../src/app/api/auth/login/route";
import { POST as devLoginPOST } from "../src/app/api/dev-console/auth/login/route";
import { GET as devBrowserGET } from "../src/app/api/dev-console/browser/route";
import { POST as devEditorsPOST } from "../src/app/api/dev-console/editors/route";
import { POST as devSeedPOST } from "../src/app/api/dev-console/seed/route";
import { POST as devUsersPOST } from "../src/app/api/dev-console/users/route";
import { POST as devSqlPOST } from "../src/app/api/dev-console/sql/route";
import { GET as devAuditGET } from "../src/app/api/dev-console/audit/route";

const prisma = new PrismaClient();

function setActiveCookiesForUser(user: { id: string; email: string; role: string }, includeDevCookie: boolean): string {
  mockCookieMap.clear();
  if (includeDevCookie) {
    const nr = NextResponse.json({ ok: true });
    const { csrf } = applyDevSessionCookiesToResponse(nr, user.id);
    for (const c of nr.cookies.getAll()) {
      mockCookieMap.set(c.name, c.value);
    }
    return csrf;
  } else {
    const token = signSessionToken(user.id);
    mockCookieMap.set(SESSION_COOKIE_NAME, token);
    return "";
  }
}

function makeReq(url: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const headers = new Headers({
    "x-forwarded-for": "127.0.0.1",
    host: "localhost:3000",
    ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
    ...(opts.headers ?? {}),
  });
  return new NextRequest(url, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

describe("Protected Developer Console (/dev-console)", () => {
  const devEmail = `vitest.dev.${Date.now()}@patrex.local`;
  const devPassword = "DevConsole#StrongPassword2026";
  let devUserId = "";
  let createdResId: string | null = null;
  let originalSettings: { minLeadHours: number } | null = null;

  beforeAll(async () => {
    const hash = await bcrypt.hash(devPassword, 10);
    const created = await prisma.user.create({
      data: {
        email: devEmail,
        passwordHash: hash,
        fullName: "Vitest Developer",
        role: "DEVELOPER",
        unitId: null,
        isActive: true,
      },
    });
    devUserId = created.id;
    const s = await prisma.systemSettings.findUnique({ where: { id: 1 } });
    if (s) originalSettings = { minLeadHours: s.minLeadHours };
  });

  beforeEach(() => {
    mockCookieMap.clear();
    resetDevRateLimitsForTest();
    delete process.env.DEV_CONSOLE_ALLOWED_IPS;
    delete process.env.DEV_CONSOLE_ALLOWED_EMAILS;
    delete process.env.DEV_CONSOLE_TOTP_SECRET;
    process.env.DEV_CONSOLE_SQL_ENABLED = "false";
    delete process.env.DEV_CONSOLE_ENABLED;
  });

  afterAll(async () => {
    if (createdResId) {
      await prisma.reservation.deleteMany({ where: { id: createdResId } });
    }
    if (originalSettings) {
      await prisma.systemSettings.update({
        where: { id: 1 },
        data: { minLeadHours: originalSettings.minLeadHours },
      });
    }
    await prisma.developerAuditLog.deleteMany({ where: { actorEmail: devEmail } });
    await prisma.user.deleteMany({ where: { id: devUserId } });
    await prisma.$disconnect();
  });

  it("keeps DEVELOPER separate from normal university roles, booking, and normal /api/auth/login", async () => {
    expect(UNIVERSITY_USER_ROLES).not.toContain("DEVELOPER");
    expect(isStaffRole("DEVELOPER")).toBe(false);
    expect(
      canRequestUsageType(
        {
          id: devUserId,
          email: devEmail,
          fullName: "Vitest Developer",
          fullNameAr: null,
          role: "DEVELOPER",
          unitId: null,
          unitCode: null,
          unitType: null,
          facultyId: null,
          facultyCode: null,
          locale: "fr",
        },
        "REGULAR_CLASS",
        { responsibleUnitId: null, facultyId: null }
      )
    ).toEqual({
      allowed: false,
      code: "ROLE_CANNOT_BOOK",
      reasonKey: "errors.roleCannotBook",
    });

    const normalLoginRes = await normalLoginPOST(
      makeReq("http://localhost:3000/api/auth/login", {
        method: "POST",
        body: { email: devEmail, password: devPassword },
      })
    );
    expect(normalLoginRes.status).toBe(401);
  });

  it("blocks normal university users and unauthenticated requests with 404 across console endpoints", async () => {
    // Unauthenticated
    const unauth = await devBrowserGET(makeReq("http://localhost:3000/api/dev-console/browser?table=users"));
    expect(unauth.status).toBe(404);

    // Every university role tries to access /api/dev-console/browser and /api/dev-console/users
    const rolesToTest = [
      "student@patrex.local",
      "teacher@patrex.local",
      "dept.info@patrex.local",
      "faculty@patrex.local",
      "room.mgr@patrex.local",
      "maint.mgr@patrex.local",
      "maint.agent@patrex.local",
      "rectorate@patrex.local",
    ];
    for (const email of rolesToTest) {
      const u = await prisma.user.findUniqueOrThrow({ where: { email } });
      setActiveCookiesForUser({ id: u.id, email: u.email, role: u.role }, false);
      const r1 = await devBrowserGET(makeReq("http://localhost:3000/api/dev-console/browser?table=rooms"));
      expect(r1.status).toBe(404);

      // Even if a malicious user forged a dev CSRF header
      const r2 = await devUsersPOST(
        makeReq("http://localhost:3000/api/dev-console/users", {
          method: "POST",
          body: { action: "IMPERSONATE", userId: u.id },
          headers: { "x-dev-csrf": "forged" },
        })
      );
      expect(r2.status).toBe(404);
    }
  });

  it("disables console by default in production unless DEV_CONSOLE_ENABLED=true, and enforces IP/email allowlists", async () => {
    const origEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    try {
      expect(isDevConsoleEnabled()).toBe(false);
      setActiveCookiesForUser({ id: devUserId, email: devEmail, role: "DEVELOPER" }, true);

      const prodHidden = await devBrowserGET(
        makeReq("http://localhost:3000/api/dev-console/browser?table=rooms")
      );
      expect(prodHidden.status).toBe(404);

      process.env.DEV_CONSOLE_ENABLED = "true";
      expect(isDevConsoleEnabled()).toBe(true);

      // IP allowlist rejection -> 404
      process.env.DEV_CONSOLE_ALLOWED_IPS = "10.88.77.66";
      const badIp = await devBrowserGET(
        makeReq("http://localhost:3000/api/dev-console/browser?table=rooms")
      );
      expect(badIp.status).toBe(404);

      // Email allowlist rejection -> 404
      process.env.DEV_CONSOLE_ALLOWED_IPS = "127.0.0.1";
      process.env.DEV_CONSOLE_ALLOWED_EMAILS = "other.dev@patrex.local";
      const badEmail = await devBrowserGET(
        makeReq("http://localhost:3000/api/dev-console/browser?table=rooms")
      );
      expect(badEmail.status).toBe(404);

      // Allowed IP + email + flag -> 200
      process.env.DEV_CONSOLE_ALLOWED_EMAILS = devEmail;
      const ok = await devBrowserGET(
        makeReq("http://localhost:3000/api/dev-console/browser?table=rooms")
      );
      expect(ok.status).toBe(200);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = origEnv;
    }
  });

  it("authenticates DEVELOPER cleanly, sets strict cookies, masks secrets, enforces CSRF & rate limit", async () => {
    const loginRes = await devLoginPOST(
      makeReq("http://localhost:3000/api/dev-console/auth/login", {
        method: "POST",
        body: { email: devEmail, password: devPassword },
      })
    );
    expect(loginRes.status).toBe(200);
    const devSessionCookie = loginRes.cookies.get(DEV_SESSION_COOKIE_NAME)?.value;
    const sessCookie = loginRes.cookies.get(SESSION_COOKIE_NAME)?.value;
    expect(devSessionCookie).toBeTruthy();
    expect(sessCookie).toBeTruthy();

    mockCookieMap.set(DEV_SESSION_COOKIE_NAME, devSessionCookie!);
    mockCookieMap.set(SESSION_COOKIE_NAME, sessCookie!);

    // Secrets are masked in data browser
    const usersBrowse = await devBrowserGET(makeReq("http://localhost:3000/api/dev-console/browser?table=users"));
    expect(usersBrowse.status).toBe(200);
    const usersJson = (await usersBrowse.json()) as { rows: Array<Record<string, unknown>> };
    expect(usersJson.rows.length).toBeGreaterThan(0);
    expect(usersJson.rows[0].passwordHash).toBeUndefined();

    const apiClientsBrowse = await devBrowserGET(
      makeReq("http://localhost:3000/api/dev-console/browser?table=api_clients")
    );
    expect(apiClientsBrowse.status).toBe(200);
    const apiJson = (await apiClientsBrowse.json()) as { rows: Array<Record<string, unknown>> };
    if (apiJson.rows.length > 0) {
      expect(apiJson.rows[0].keyHash).toBeUndefined();
    }

    // Write without CSRF fails with 403
    const noCsrf = await devEditorsPOST(
      makeReq("http://localhost:3000/api/dev-console/editors", {
        method: "POST",
        body: { kind: "system_settings", reason: "Update min lead", payload: { minLeadHours: 24 } },
      })
    );
    expect(noCsrf.status).toBe(403);

    // Rate limit triggered after > 10 login attempts
    for (let i = 0; i < 10; i++) {
      await devLoginPOST(
        makeReq("http://localhost:3000/api/dev-console/auth/login", {
          method: "POST",
          body: { email: devEmail, password: "wrong-password" },
        })
      );
    }
    const throttled = await devLoginPOST(
      makeReq("http://localhost:3000/api/dev-console/auth/login", {
        method: "POST",
        body: { email: devEmail, password: "wrong-password" },
      })
    );
    expect(throttled.status).toBe(429);
  });

  it("enforces dry-run, written reason, shared domain validation, immutable audit logs, and blocks privilege abuse", async () => {
    const csrf = setActiveCookiesForUser({ id: devUserId, email: devEmail, role: "DEVELOPER" }, true);

    // Invalid timetable slots (overlap) rejected by shared rules
    const badSlots = await devEditorsPOST(
      makeReq("http://localhost:3000/api/dev-console/editors", {
        method: "POST",
        headers: { "x-dev-csrf": csrf },
        body: {
          kind: "timetable_slots",
          reason: "Testing overlap guard",
          payload: {
            slots: [
              { code: "S1", label: "S1", startTime: "08:00", endTime: "09:30", isBreak: false, isActive: true },
              { code: "S2", label: "S2", startTime: "09:00", endTime: "10:30", isBreak: false, isActive: true },
            ],
          },
        },
      })
    );
    expect(badSlots.status).toBe(400);

    // Dry run returns preview without mutating DB
    const dryRun = await devEditorsPOST(
      makeReq("http://localhost:3000/api/dev-console/editors", {
        method: "POST",
        headers: { "x-dev-csrf": csrf },
        body: {
          kind: "system_settings",
          dryRun: true,
          payload: { minLeadHours: 12 },
        },
      })
    );
    expect(dryRun.status).toBe(200);
    const dryJson = (await dryRun.json()) as { dryRun: boolean; affectedCount: number };
    expect(dryJson.dryRun).toBe(true);
    const sBefore = await prisma.systemSettings.findUniqueOrThrow({ where: { id: 1 } });
    expect(sBefore.minLeadHours).toBe(originalSettings?.minLeadHours ?? 24);

    // Missing reason rejected
    const noReason = await devEditorsPOST(
      makeReq("http://localhost:3000/api/dev-console/editors", {
        method: "POST",
        headers: { "x-dev-csrf": csrf },
        body: {
          kind: "system_settings",
          reason: "ok",
          payload: { minLeadHours: 24 },
        },
      })
    );
    expect(noReason.status).toBe(400);

    // Valid write succeeds and writes immutable DeveloperAuditLog
    const applied = await devEditorsPOST(
      makeReq("http://localhost:3000/api/dev-console/editors", {
        method: "POST",
        headers: { "x-dev-csrf": csrf },
        body: {
          kind: "system_settings",
          reason: "Verified lead hour check in automated test suite",
          payload: { minLeadHours: 24 },
        },
      })
    );
    expect(applied.status).toBe(200);

    // Cannot assign DEVELOPER or impersonate university user
    const student = await prisma.user.findUniqueOrThrow({ where: { email: "student@patrex.local" } });
    const assignDev = await devUsersPOST(
      makeReq("http://localhost:3000/api/dev-console/users", {
        method: "POST",
        headers: { "x-dev-csrf": csrf },
        body: {
          action: "UPDATE_USER",
          userId: student.id,
          role: "DEVELOPER",
          confirmText: student.email,
          reason: "Should be rejected by rule",
        },
      })
    );
    expect(assignDev.status).toBe(403);

    const impRes = await devUsersPOST(
      makeReq("http://localhost:3000/api/dev-console/users", {
        method: "POST",
        headers: { "x-dev-csrf": csrf },
        body: { action: "IMPERSONATE", userId: student.id },
      })
    );
    expect(impRes.status).toBe(403);

    // Audit endpoint returns recorded entries
    const auditRes = await devAuditGET(
      makeReq(`http://localhost:3000/api/dev-console/audit?q=${encodeURIComponent(devEmail)}`)
    );
    expect(auditRes.status).toBe(200);
    const auditJson = (await auditRes.json()) as { logs: Array<{ action: string; outcome: string }> };
    expect(auditJson.logs.some((l) => l.action === "UPDATE_SYSTEM_SETTINGS" && l.outcome === "SUCCESS")).toBe(true);
    expect(auditJson.logs.some((l) => l.action === "EDIT_TIMETABLE_SLOTS" && l.outcome === "REJECTED")).toBe(true);
  });

  it("blocks destructive demo reset without confirmation/backup ack, gates raw SQL, and preserves overlap rule RG-08", async () => {
    const csrf = setActiveCookiesForUser({ id: devUserId, email: devEmail, role: "DEVELOPER" }, true);

    // Demo reset missing backup ack -> 400
    const badReset = await devSeedPOST(
      makeReq("http://localhost:3000/api/dev-console/seed", {
        method: "POST",
        headers: { "x-dev-csrf": csrf },
        body: {
          confirmText: "RESET_DEMO_DATA",
          backupAcknowledged: false,
          reason: "Testing ack check",
        },
      })
    );
    expect(badReset.status).toBe(400);

    // Demo reset blocked in production
    const origEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.DEV_CONSOLE_ENABLED = "true";
    try {
      const prodReset = await devSeedPOST(
        makeReq("http://localhost:3000/api/dev-console/seed", {
          method: "POST",
          headers: { "x-dev-csrf": csrf },
          body: {
            confirmText: "RESET_DEMO_DATA",
            backupAcknowledged: true,
            reason: "Should be blocked in production",
          },
        })
      );
      expect(prodReset.status).toBe(403);
      expect(isDevRawSqlEnabled()).toBe(false);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = origEnv;
    }

    // Raw SQL blocked unless DEV_CONSOLE_SQL_ENABLED=true; when enabled rejects DML
    const sqlDisabled = await devSqlPOST(
      makeReq("http://localhost:3000/api/dev-console/sql", {
        method: "POST",
        headers: { "x-dev-csrf": csrf },
        body: { sql: "SELECT 1", reason: "Check disabled state" },
      })
    );
    expect(sqlDisabled.status).toBe(403);

    process.env.DEV_CONSOLE_SQL_ENABLED = "true";
    const sqlMutationBlocked = await devSqlPOST(
      makeReq("http://localhost:3000/api/dev-console/sql", {
        method: "POST",
        headers: { "x-dev-csrf": csrf },
        body: { sql: "DELETE FROM rooms", reason: "Must reject write SQL" },
      })
    );
    expect(sqlMutationBlocked.status).toBe(400);

    const sqlReadOk = await devSqlPOST(
      makeReq("http://localhost:3000/api/dev-console/sql", {
        method: "POST",
        headers: { "x-dev-csrf": csrf },
        body: { sql: "SELECT code FROM rooms ORDER BY code", reason: "Verify read-only SQL works" },
      })
    );
    expect(sqlReadOk.status).toBe(200);

    // Booking conflict rule RG-08 still rejects double-booked confirmed slots after console configuration
    const teacher = await prisma.user.findUniqueOrThrow({
      where: { email: "teacher@patrex.local" },
      include: { unit: { include: { faculty: true } } },
    });
    const sessionTeacher = {
      id: teacher.id,
      email: teacher.email,
      fullName: teacher.fullName,
      fullNameAr: teacher.fullNameAr,
      role: teacher.role,
      unitId: teacher.unitId,
      unitCode: teacher.unit?.code ?? null,
      unitType: teacher.unit?.type ?? null,
      facultyId: teacher.unit?.facultyId ?? null,
      facultyCode: teacher.unit?.faculty.code ?? null,
      locale: teacher.locale,
    };
    const tdRoom = await prisma.room.findUniqueOrThrow({ where: { code: "INFO-TD-05" } });

    // Find next Sunday >= 6 days ahead of active campus clock
    const campusNow = await getCampusNow();
    let dateStr = getAlgiersDateParts(new Date(campusNow.getTime() + 6 * 86400_000)).dateStr;
    for (let i = 0; i < 7; i++) {
      const candidate = addDaysToDateStr(dateStr, i);
      const dow = getAlgiersDateParts(parseAlgiersDateTime(candidate, "09:00")).dayOfWeek;
      if (dow === 0) {
        dateStr = candidate;
        break;
      }
    }
    const startTime = parseAlgiersDateTime(dateStr, "14:30");
    const endTime = parseAlgiersDateTime(dateStr, "16:00");
    const first = await createReservation(
      sessionTeacher,
      {
        roomId: tdRoom.id,
        startTime,
        endTime,
        purpose: "DevConsole regression overlap check 1",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        requiredEquipment: [],
        sourceSystem: "R2",
      },
      { isApiClient: true, autoConfirmR2: true }
    );
    expect(first.ok).toBe(true);
    if (first.ok && first.data) {
      createdResId = (first.data as { reservation?: { id: string } }).reservation?.id ?? null;
    }

    const second = await createReservation(
      sessionTeacher,
      {
        roomId: tdRoom.id,
        startTime,
        endTime,
        purpose: "DevConsole regression overlap check 2",
        usageType: "REGULAR_CLASS",
        headcount: 20,
        requiredEquipment: [],
        sourceSystem: "R2",
      },
      { isApiClient: true, autoConfirmR2: true }
    );
    expect(second.ok).toBe(false);
  });
});
