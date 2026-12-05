import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireDeveloperContext } from "@/lib/dev-console/security";
import { DevConsoleLoginClient } from "@/components/DevConsoleLoginClient";

export const dynamic = "force-dynamic";

export default async function DevConsoleLoginPage() {
  const hdrs = await headers();
  const ctx = await requireDeveloperContext({ headers: hdrs } as Parameters<
    typeof requireDeveloperContext
  >[0]);
  if (ctx) {
    redirect("/dev-console");
  }

  return (
    <DevConsoleLoginClient
      mfaConfigured={Boolean(process.env.DEV_CONSOLE_TOTP_SECRET?.trim())}
      nodeEnv={process.env.NODE_ENV || "development"}
    />
  );
}
