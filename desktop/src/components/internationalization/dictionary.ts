// One dictionary per locale: the web app's own JSON (so a word is translated once, in food) plus
// the few strings only the till needs (desk.*.json).
import ar from "@food/components/internationalization/ar.json"
import en from "@food/components/internationalization/en.json"
import rw from "@food/components/internationalization/rw.json"

import deskAr from "./desk.ar.json"
import deskEn from "./desk.en.json"
import deskRw from "./desk.rw.json"

import type { Locale } from "@/lib/locale"

export const dictionaries: Record<Locale, Record<string, unknown>> = {
  en: { ...en, desk: deskEn },
  rw: { ...rw, desk: deskRw },
  ar: { ...ar, desk: deskAr },
}

/** `lookup(dict, "pos.charge")` — a dotted path, or undefined. */
export function lookup(dict: unknown, path: string): string | undefined {
  let cur: unknown = dict
  for (const key of path.split(".")) {
    if (cur == null || typeof cur !== "object") return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return typeof cur === "string" ? cur : undefined
}

/** A translated string with `{params}` filled; the English one when this locale lacks it; the path as a last resort. */
export function translate(locale: Locale, path: string, params?: Record<string, string | number>): string {
  const raw = lookup(dictionaries[locale], path) ?? lookup(dictionaries.en, path) ?? path
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m))
}
