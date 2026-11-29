"use client"

import { createContext, useCallback, useContext, useMemo } from "react"

import { isRTL, type Locale } from "@/lib/locale"

import { lookup, dictionaries, translate } from "./dictionary"

export type T = (path: string, params?: Record<string, string | number>) => string

type Ctx = { locale: Locale; dir: "ltr" | "rtl"; t: T; /** Is there a string for this path (in this locale or English)? */ has: (path: string) => boolean }

const I18nContext = createContext<Ctx>({ locale: "en", dir: "ltr", t: (p) => translate("en", p), has: (p) => lookup(dictionaries.en, p) !== undefined })

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const t = useCallback<T>((path, params) => translate(locale, path, params), [locale])
  const has = useCallback((path: string) => lookup(dictionaries[locale], path) !== undefined || lookup(dictionaries.en, path) !== undefined, [locale])
  const value = useMemo(() => ({ locale, dir: isRTL(locale) ? ("rtl" as const) : ("ltr" as const), t, has }), [locale, t, has])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

/** `const { t, locale } = useI18n()` — `t("desk.sell.noMenu")`, `t("pos.charge", { total })`. */
export const useI18n = () => useContext(I18nContext)
