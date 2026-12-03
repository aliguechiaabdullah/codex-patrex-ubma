import type { Metadata } from "next";
import { cookies } from "next/headers";
import { I18nProvider } from "@/components/I18nProvider";
import { isRtlLocale, normalizeLocale } from "@/lib/i18n/types";
import "./globals.css";

export const metadata: Metadata = {
  title: "Patrex — Gestion universitaire des salles & maintenance",
  description:
    "Patrex (R13) — Plateforme universitaire de disponibilité des salles, réservations, maintenance et patrimoine.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  const initialLocale = normalizeLocale(cookieStore.get("patrex_locale")?.value);

  return (
    <html
      lang={initialLocale}
      dir={isRtlLocale(initialLocale) ? "rtl" : "ltr"}
      suppressHydrationWarning
    >
      <body>
        <I18nProvider initialLocale={initialLocale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
