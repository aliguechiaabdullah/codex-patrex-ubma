import { NextRequest, NextResponse } from "next/server";
import {
  checkDevRateLimit,
  isDevConsoleEnabled,
  isDeveloperIpAllowed,
  requireDeveloperContext,
  verifyDevCsrf,
  type DeveloperContext,
} from "./security";

const SECURITY_HEADERS = {
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
} as const;

export function devJson(body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return NextResponse.json(body, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      ...(extraHeaders ?? {}),
    },
  });
}

export function devNotFound() {
  return devJson({ error: "Not found" }, 404);
}

export async function guardDevApi(
  req: NextRequest,
  opts: { write?: boolean; limit?: number; windowMs?: number; bucketPrefix?: string } = {}
): Promise<{ ok: true; ctx: DeveloperContext } | { ok: false; response: NextResponse }> {
  if (!isDevConsoleEnabled() || !isDeveloperIpAllowed(req)) {
    return { ok: false, response: devNotFound() };
  }

  const ctx = await requireDeveloperContext(req);
  if (!ctx) {
    return { ok: false, response: devNotFound() };
  }

  if (opts.write) {
    if (!verifyDevCsrf(req, ctx.csrfToken)) {
      return { ok: false, response: devJson({ error: "Invalid or missing developer CSRF token." }, 403) };
    }
  }

  const limit = opts.limit ?? (opts.write ? 40 : 120);
  const windowMs = opts.windowMs ?? 60_000;
  const rl = checkDevRateLimit(
    `${opts.bucketPrefix || "dev-api"}:${ctx.user.id}:${ctx.ipAddress}`,
    limit,
    windowMs
  );
  if (!rl.allowed) {
    return {
      ok: false,
      response: devJson(
        { error: "Developer console rate limit exceeded. Try again shortly." },
        429,
        { "Retry-After": String(rl.retryAfterSeconds) }
      ),
    };
  }

  return { ok: true, ctx };
}
