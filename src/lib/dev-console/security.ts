import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import {
  DEV_SESSION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifyDevConsoleToken,
  verifySessionToken,
} from "../auth";
import type { SessionUser } from "../permissions";

const rateStore = new Map<string, { count: number; resetAt: number }>();

export function isDevConsoleEnabled(): boolean {
  if (process.env.NODE_ENV === "production") {
    return process.env.DEV_CONSOLE_ENABLED === "true";
  }
  return process.env.DEV_CONSOLE_ENABLED !== "false";
}

export function isDevRawSqlEnabled(): boolean {
  return (
    isDevConsoleEnabled() &&
    process.env.NODE_ENV !== "production" &&
    process.env.DEV_CONSOLE_SQL_ENABLED === "true"
  );
}

export function isDemoResetEnvironmentAllowed(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.PATREX_DEMO_MODE !== "false";
}

export function extractClientIp(req?: Pick<NextRequest, "headers">): string {
  if (!req) return "127.0.0.1";
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}

export function isDeveloperIpAllowed(req?: Pick<NextRequest, "headers">): boolean {
  const raw = process.env.DEV_CONSOLE_ALLOWED_IPS?.trim();
  if (!raw) return true;
  const allowlist = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowlist.length === 0) return true;
  const ip = extractClientIp(req);
  if (allowlist.includes(ip)) return true;
  if ((ip === "::1" || ip === "::ffff:127.0.0.1") && allowlist.includes("127.0.0.1")) return true;
  return false;
}

export function isDeveloperEmailAllowed(email: string): boolean {
  const raw = process.env.DEV_CONSOLE_ALLOWED_EMAILS?.trim();
  if (!raw) return true;
  const allowlist = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowlist.length === 0) return true;
  return allowlist.includes(email.trim().toLowerCase());
}

/**
 * Optional zero-dependency RFC-6238 TOTP check when DEV_CONSOLE_TOTP_SECRET (Base32) is set.
 * When unset, password MFA gap is explicitly documented in /dev-console and README.
 */
export function verifyOptionalTotpCode(code?: string): { ok: boolean; mfaConfigured: boolean } {
  const secretBase32 = process.env.DEV_CONSOLE_TOTP_SECRET?.trim();
  if (!secretBase32) {
    return { ok: true, mfaConfigured: false };
  }
  const clean = (code || "").trim();
  if (!/^\d{6}$/.test(clean)) {
    return { ok: false, mfaConfigured: true };
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secretBase32.toUpperCase().replace(/=+$/, "")) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    bits += idx.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  const key = Buffer.from(bytes);
  const nowStep = Math.floor(Date.now() / 1000 / 30);
  for (const stepOffset of [-1, 0, 1]) {
    const buf = Buffer.alloc(8);
    buf.writeBigInt64BE(BigInt(nowStep + stepOffset));
    const hmac = crypto.createHmac("sha1", key).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const bin =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);
    const otp = String(bin % 1000000).padStart(6, "0");
    if (crypto.timingSafeEqual(Buffer.from(otp), Buffer.from(clean))) {
      return { ok: true, mfaConfigured: true };
    }
  }
  return { ok: false, mfaConfigured: true };
}

export function checkDevRateLimit(
  bucketKey: string,
  limit: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const entry = rateStore.get(bucketKey);
  if (!entry || entry.resetAt <= now) {
    rateStore.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: Math.ceil(windowMs / 1000) };
  }
  entry.count += 1;
  if (entry.count > limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000) };
}

export function resetDevRateLimitsForTest() {
  rateStore.clear();
}

export interface DeveloperContext {
  user: SessionUser;
  csrfToken: string;
  requestId: string;
  ipAddress: string;
  userAgent: string;
  exp: number;
}

/**
 * Strict server guard for all /dev-console pages and /api/dev-console/* routes.
 * Enforces: feature flag enabled, valid short-lived dev token + session, role === DEVELOPER,
 * active user account, email allowlist, and IP allowlist.
 * Returns null so unauthorized/disabled requests return a generic 404 Not Found.
 */
export async function requireDeveloperContext(
  req?: NextRequest
): Promise<DeveloperContext | null> {
  if (!isDevConsoleEnabled()) return null;
  if (!isDeveloperIpAllowed(req)) return null;

  const cookieStore = await cookies();
  const devTokenRaw = cookieStore.get(DEV_SESSION_COOKIE_NAME)?.value;
  const sessionTokenRaw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!devTokenRaw || !sessionTokenRaw) return null;

  const devPayload = verifyDevConsoleToken(devTokenRaw);
  const sessPayload = verifySessionToken(sessionTokenRaw);
  if (!devPayload || !sessPayload || devPayload.uid !== sessPayload.uid) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: devPayload.uid },
    include: { unit: { include: { faculty: true } } },
  });
  if (!user || !user.isActive || user.role !== "DEVELOPER") {
    return null;
  }
  if (!isDeveloperEmailAllowed(user.email)) {
    return null;
  }

  return {
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      fullNameAr: user.fullNameAr,
      role: user.role,
      unitId: user.unitId,
      unitCode: user.unit?.code ?? null,
      unitType: user.unit?.type ?? null,
      facultyId: user.unit?.facultyId ?? null,
      facultyCode: user.unit?.faculty.code ?? null,
      locale: user.locale,
    },
    csrfToken: devPayload.csrf,
    requestId: crypto.randomUUID(),
    ipAddress: extractClientIp(req),
    userAgent: req?.headers.get("user-agent")?.slice(0, 200) || "internal",
    exp: devPayload.exp,
  };
}

export function verifyDevCsrf(req: NextRequest, expectedCsrf: string): boolean {
  const headerToken = req.headers.get("x-dev-csrf")?.trim();
  if (!headerToken) return false;
  const a = Buffer.from(headerToken);
  const b = Buffer.from(expectedCsrf);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

const SENSITIVE_KEYS = new Set([
  "passwordHash",
  "password",
  "keyHash",
  "secret",
  "sessionSecret",
  "token",
  "webhookUrl",
]);

export function maskSensitiveData<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => maskSensitiveData(item)) as unknown as T;
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = v ? "[MASKED]" : null;
      } else {
        out[k] = maskSensitiveData(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function recordDeveloperAudit(params: {
  requestId: string;
  actorId: string | null;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason: string;
  ipAddress?: string;
  userAgent?: string;
  outcome: "SUCCESS" | "REJECTED" | "FAILED";
  errorMessage?: string;
}) {
  return prisma.developerAuditLog.create({
    data: {
      requestId: params.requestId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? null,
      beforeJson:
        params.before !== undefined
          ? (maskSensitiveData(JSON.parse(JSON.stringify(params.before))) as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      afterJson:
        params.after !== undefined
          ? (maskSensitiveData(JSON.parse(JSON.stringify(params.after))) as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      reason: params.reason.trim().slice(0, 1000) || "No reason provided",
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      outcome: params.outcome,
      errorMessage: params.errorMessage?.slice(0, 500) ?? null,
    },
  });
}
