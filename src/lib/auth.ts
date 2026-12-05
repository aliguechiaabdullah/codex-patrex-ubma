import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { prisma } from "./prisma";
import type { SessionUser } from "./permissions";

export const SESSION_COOKIE_NAME = "patrex_session";
export const DEV_SESSION_COOKIE_NAME = "patrex_dev_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function getDevSessionTtlSeconds(): number {
  const mins = Number(process.env.DEV_CONSOLE_SESSION_TTL_MINUTES || 20);
  const clamped = Number.isFinite(mins) && mins >= 5 && mins <= 60 ? mins : 20;
  return Math.floor(clamped * 60);
}

let ephemeralProdSecret: string | null = null;

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured !== "replace-with-a-random-64-char-hex-secret") {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    if (!ephemeralProdSecret) {
      console.warn("[security] SESSION_SECRET missing or default in production; using ephemeral per-boot secret.");
      ephemeralProdSecret = crypto.randomBytes(32).toString("hex");
    }
    return ephemeralProdSecret;
  }
  return "patrex-dev-fallback-secret-do-not-use-in-prod";
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey).digest("hex");
}

interface TokenPayload {
  uid: string;
  exp: number;
}

export function signSessionToken(userId: string): string {
  const payload: TokenPayload = {
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TokenPayload;
    if (!parsed.uid || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const now = new Date();
  const user = await prisma.user.findUnique({
    where: { id: payload.uid },
    include: {
      unit: { include: { faculty: true } },
      memberships: {
        where: {
          isActive: true,
          AND: [
            { OR: [{ startDate: null }, { startDate: { lte: now } }] },
            { OR: [{ endDate: null }, { endDate: { gte: now } }] },
          ],
        },
        include: { unit: { include: { faculty: true } } },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      },
    },
  });
  if (!user || !user.isActive) return null;

  const isRectorateUnit = user.role === "RECTORATE" || user.unit?.type === "RECTORATE";
  const activeMemberships = user.memberships.map((m) => ({
    id: m.id,
    unitId: m.unitId,
    unitCode: m.unit.code,
    unitName: m.unit.name,
    unitType: m.unit.type,
    facultyId: m.unit.facultyId,
    facultyCode: m.unit.faculty.code,
    membershipRole: m.membershipRole,
    isPrimary: m.isPrimary,
    startDate: m.startDate ? m.startDate.toISOString() : null,
    endDate: m.endDate ? m.endDate.toISOString() : null,
  }));
  const unitIdSet = new Set<string>(activeMemberships.map((m) => m.unitId));
  if (user.unitId && user.role !== "STUDENT" && !isRectorateUnit) {
    unitIdSet.add(user.unitId);
  }

  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    fullNameAr: user.fullNameAr,
    role: user.role,
    unitId: user.unitId,
    unitCode: user.unit?.code ?? null,
    unitType: user.unit?.type ?? null,
    facultyId: isRectorateUnit ? null : (user.unit?.facultyId ?? activeMemberships[0]?.facultyId ?? null),
    facultyCode: isRectorateUnit ? null : (user.unit?.faculty.code ?? activeMemberships[0]?.facultyCode ?? null),
    locale: user.locale,
    unitIds: Array.from(unitIdSet),
    memberships: activeMemberships,
  };
}

export function isDemoAccountsEnabled(): boolean {
  return process.env.ENABLE_DEMO_ACCOUNTS === "true" || process.env.NODE_ENV !== "production";
}

export async function setSessionCookie(userId: string) {
  const cookieStore = await cookies();
  const token = signSessionToken(userId);
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete(DEV_SESSION_COOKIE_NAME);
}

interface DevTokenPayload {
  uid: string;
  role: "DEVELOPER";
  csrf: string;
  exp: number;
}

export function signDevConsoleToken(userId: string): { token: string; csrf: string; maxAge: number } {
  const maxAge = getDevSessionTtlSeconds();
  const csrf = crypto.randomBytes(24).toString("base64url");
  const payload: DevTokenPayload = {
    uid: userId,
    role: "DEVELOPER",
    csrf,
    exp: Math.floor(Date.now() / 1000) + maxAge,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", `${getSessionSecret()}:dev-console`)
    .update(encoded)
    .digest("base64url");
  return { token: `${encoded}.${sig}`, csrf, maxAge };
}

export function verifyDevConsoleToken(token: string): DevTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac("sha256", `${getSessionSecret()}:dev-console`)
    .update(encoded)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as DevTokenPayload;
    if (
      !parsed.uid ||
      parsed.role !== "DEVELOPER" ||
      !parsed.csrf ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function applyDevSessionCookiesToResponse(
  res: { cookies: { set: (name: string, val: string, opts: Record<string, unknown>) => unknown } },
  userId: string
): { csrf: string; maxAge: number } {
  const { token, csrf, maxAge } = signDevConsoleToken(userId);
  const sessionToken = signSessionToken(userId);
  const opts = {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
  res.cookies.set(SESSION_COOKIE_NAME, sessionToken, opts);
  res.cookies.set(DEV_SESSION_COOKIE_NAME, token, opts);
  return { csrf, maxAge };
}

export function clearDevSessionCookiesOnResponse(res: {
  cookies: { delete: (name: string) => unknown };
}) {
  res.cookies.delete(DEV_SESSION_COOKIE_NAME);
  res.cookies.delete(SESSION_COOKIE_NAME);
}

export async function setDevConsoleSessionCookies(userId: string) {
  const cookieStore = await cookies();
  const { token, csrf, maxAge } = signDevConsoleToken(userId);
  const sessionToken = signSessionToken(userId);
  cookieStore.set(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
  cookieStore.set(DEV_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
  return { csrf, maxAge };
}

export async function clearDevConsoleSessionCookies() {
  const cookieStore = await cookies();
  cookieStore.delete(DEV_SESSION_COOKIE_NAME);
  cookieStore.delete(SESSION_COOKIE_NAME);
}
