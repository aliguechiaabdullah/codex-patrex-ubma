import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { applyDevSessionCookiesToResponse } from "@/lib/auth";
import {
  checkDevRateLimit,
  extractClientIp,
  isDevConsoleEnabled,
  isDeveloperEmailAllowed,
  isDeveloperIpAllowed,
  recordDeveloperAudit,
  verifyOptionalTotpCode,
} from "@/lib/dev-console/security";
import { devJson, devNotFound } from "@/lib/dev-console/http";

export async function POST(req: NextRequest) {
  if (!isDevConsoleEnabled() || !isDeveloperIpAllowed(req)) {
    return devNotFound();
  }

  const ip = extractClientIp(req);
  const userAgent = req.headers.get("user-agent")?.slice(0, 200) || "unknown";
  const rl = checkDevRateLimit(`dev-login:${ip}`, 10, 15 * 60_000);
  if (!rl.allowed) {
    return devJson(
      { error: "Too many developer login attempts. Please wait before retrying." },
      429,
      { "Retry-After": String(rl.retryAfterSeconds) }
    );
  }

  try {
    const body = (await req.json()) as { email?: string; password?: string; totpCode?: string };
    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";
    const requestId = crypto.randomUUID();

    if (!email || !password) {
      return devJson({ error: "Email and password are required." }, 400);
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.isActive || user.role !== "DEVELOPER" || !isDeveloperEmailAllowed(user.email)) {
      await recordDeveloperAudit({
        requestId,
        actorId: user?.role === "DEVELOPER" ? user.id : null,
        actorEmail: email,
        action: "DEV_CONSOLE_LOGIN",
        entityType: "DeveloperSession",
        reason: "Developer console authentication attempt",
        ipAddress: ip,
        userAgent,
        outcome: "REJECTED",
        errorMessage: "Unauthorized account, inactive status, non-DEVELOPER role, or email allowlist denial.",
      });
      return devJson({ error: "Invalid developer credentials." }, 401);
    }

    const validPassword = await bcrypt.compare(password, user.passwordHash);
    if (!validPassword) {
      await recordDeveloperAudit({
        requestId,
        actorId: user.id,
        actorEmail: user.email,
        action: "DEV_CONSOLE_LOGIN",
        entityType: "DeveloperSession",
        reason: "Developer console authentication attempt",
        ipAddress: ip,
        userAgent,
        outcome: "REJECTED",
        errorMessage: "Password verification failed.",
      });
      return devJson({ error: "Invalid developer credentials." }, 401);
    }

    const mfa = verifyOptionalTotpCode(body.totpCode);
    if (!mfa.ok) {
      await recordDeveloperAudit({
        requestId,
        actorId: user.id,
        actorEmail: user.email,
        action: "DEV_CONSOLE_LOGIN",
        entityType: "DeveloperSession",
        reason: "Developer console MFA check",
        ipAddress: ip,
        userAgent,
        outcome: "REJECTED",
        errorMessage: "Invalid 6-digit TOTP MFA code.",
      });
      return devJson({ error: "Invalid 6-digit TOTP code." }, 401);
    }

    const res = devJson({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
      },
      mfaConfigured: mfa.mfaConfigured,
    });
    const { csrf: csrfToken } = applyDevSessionCookiesToResponse(res, user.id);

    await recordDeveloperAudit({
      requestId,
      actorId: user.id,
      actorEmail: user.email,
      action: "DEV_CONSOLE_LOGIN",
      entityType: "DeveloperSession",
      after: { mfaConfigured: mfa.mfaConfigured, csrfIssued: Boolean(csrfToken) },
      reason: "Developer console sign-in",
      ipAddress: ip,
      userAgent,
      outcome: "SUCCESS",
    });

    return res;
  } catch (err) {
    console.error("[dev-console/auth/login] error:", err);
    return devJson({ error: "Authentication failed." }, 500);
  }
}
