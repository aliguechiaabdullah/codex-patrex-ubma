import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { isDevConsoleEnabled, isDeveloperIpAllowed } from "@/lib/dev-console/security";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "PATREX — Developer Console",
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function DevConsoleLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (!isDevConsoleEnabled()) {
    notFound();
  }
  const hdrs = await headers();
  if (!isDeveloperIpAllowed({ headers: hdrs })) {
    notFound();
  }

  return <div className="min-h-screen bg-[var(--ubma-canvas)] text-[var(--ubma-ink)]">{children}</div>;
}
