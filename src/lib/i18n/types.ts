export type Locale = "fr" | "en" | "ar";

export const SUPPORTED_LOCALES: Locale[] = ["fr", "en", "ar"];
export const DEFAULT_LOCALE: Locale = "fr";

export function isRtlLocale(locale: Locale): boolean {
  return locale === "ar";
}

export function normalizeLocale(value?: string | null): Locale {
  if (value === "en" || value === "ar" || value === "fr") return value;
  return DEFAULT_LOCALE;
}
