"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { isRtlLocale, normalizeLocale, type Locale } from "@/lib/i18n/types";
import { t as translateKey } from "@/lib/i18n/translations";

interface I18nContextValue {
  locale: Locale;
  isRtl: boolean;
  setLocale: (next: Locale) => void;
  t: (key: string, fallback?: string) => string;
  pickName: (item: { name: string; nameEn?: string | null; nameAr?: string | null }) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(normalizeLocale(initialLocale));

  useEffect(() => {
    const saved = typeof window !== "undefined" ? window.localStorage.getItem("patrex_locale") : null;
    if (saved && (saved === "fr" || saved === "en" || saved === "ar") && saved !== locale) {
      setLocaleState(saved);
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = isRtlLocale(locale) ? "rtl" : "ltr";
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    const normalized = normalizeLocale(next);
    setLocaleState(normalized);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("patrex_locale", normalized);
    }
    document.documentElement.lang = normalized;
    document.documentElement.dir = isRtlLocale(normalized) ? "rtl" : "ltr";
    fetch("/api/auth/locale", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale: normalized }),
    }).catch(() => {});
  }, []);

  const t = useCallback(
    (key: string, fallback?: string) => translateKey(locale, key, fallback),
    [locale]
  );

  const pickName = useCallback(
    (item: { name: string; nameEn?: string | null; nameAr?: string | null }) => {
      if (locale === "ar" && item.nameAr) return item.nameAr;
      if (locale === "en" && item.nameEn) return item.nameEn;
      return item.name;
    },
    [locale]
  );

  return (
    <I18nContext.Provider
      value={{
        locale,
        isRtl: isRtlLocale(locale),
        setLocale,
        t,
        pickName,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}
