import type { Metadata } from "next";
import { cookies } from "next/headers";
import { I18nProvider } from "@/components/I18nProvider";
import { isRtlLocale, normalizeLocale } from "@/lib/i18n/types";
import "./globals.css";

export const metadata: Metadata = {
  title: "Patrex — Université Badji Mokhtar – Annaba",
  description:
    "Patrex (Module R13) — Portail universitaire UBMA de gestion des affectations, disponibilités, réservations, maintenance et patrimoine.",
  icons: {
    icon: "/brand/ubma-logo.png",
    shortcut: "/brand/ubma-logo.png",
    apple: "/brand/ubma-logo.png",
  },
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
