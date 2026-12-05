import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { requireDeveloperContext } from "@/lib/dev-console/security";
import { DevConsoleClient } from "@/components/DevConsoleClient";

export const dynamic = "force-dynamic";

export default async function DevConsolePage() {
  const hdrs = await headers();
  const fakeReq = { headers: hdrs } as Parameters<typeof requireDeveloperContext>[0];
  const ctx = await requireDeveloperContext(fakeReq);
  if (!ctx) {
    notFound();
  }

  return (
    <DevConsoleClient
      developer={{
        id: ctx.user.id,
        email: ctx.user.email,
        fullName: ctx.user.fullName,
        csrfToken: ctx.csrfToken,
        exp: ctx.exp,
        mfaConfigured: Boolean(process.env.DEV_CONSOLE_TOTP_SECRET?.trim()),
        nodeEnv: process.env.NODE_ENV || "development",
        sqlEnabled:
          process.env.NODE_ENV !== "production" && process.env.DEV_CONSOLE_SQL_ENABLED === "true",
      }}
    />
  );
}
