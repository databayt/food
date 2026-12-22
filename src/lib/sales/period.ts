import { kigaliDayStart } from "@/lib/site"

/**
 * What a report covers. A day is a Kigali calendar day (00:00 to 24:00); a
 * drawer that stays open past midnight is reported whole with the shift
 * filter instead. Pure, so the edges are tested on their own.
 */
export const PERIODS = ["day", "month", "year", "range"] as const
export type PeriodKind = (typeof PERIODS)[number]
export type Step = "hour" | "day" | "month"

export type Period = {
  kind: PeriodKind
  /** First and last calendar day, both included. */
  first: string
  last: string
  /** The same span as UTC instants: from <= t < to. */
  from: Date
  to: Date
  step: Step
}

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000
const KIGALI_MS = 2 * HOUR_MS
const FIRST_YEAR = 2000

const iso = (d: Date) => d.toISOString().slice(0, 10)
const utc = (date: string) => new Date(`${date}T00:00:00Z`)
export const addDays = (date: string, days: number) => iso(new Date(utc(date).getTime() + days * DAY_MS))
const kigaliDate = (now: Date) => iso(new Date(now.getTime() + KIGALI_MS))

/** A real date from year 2000 on; "2026-02-31" is not one. */
function realDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = utc(value)
  return !Number.isNaN(d.getTime()) && iso(d) === value && d.getUTCFullYear() >= FIRST_YEAR
}

function span(kind: PeriodKind, first: string, last: string): Period {
  const days = (utc(last).getTime() - utc(first).getTime()) / DAY_MS + 1
  const step: Step = days === 1 ? "hour" : kind === "year" || days > 62 ? "month" : "day"
  return { kind, first, last, from: kigaliDayStart(first), to: kigaliDayStart(addDays(last, 1)), step }
}

const lastOfMonth = (year: number, month: number) => iso(new Date(Date.UTC(year, month, 0)))

function around(kind: Exclude<PeriodKind, "range">, date: string): Period {
  const year = Number(date.slice(0, 4))
  if (kind === "year") return span(kind, `${date.slice(0, 4)}-01-01`, `${date.slice(0, 4)}-12-31`)
  if (kind === "month") return span(kind, `${date.slice(0, 7)}-01`, lastOfMonth(year, Number(date.slice(5, 7))))
  return span(kind, date, date)
}

/** Read the period from the URL; anything unreadable means today. `date` may be a day, a month or a year. */
export function parsePeriod(sp: Record<string, string | string[] | undefined>, now: Date = new Date()): Period {
  const str = (key: string) => (typeof sp[key] === "string" ? (sp[key] as string).trim() : "")
  const kind = PERIODS.find((p) => p === str("period")) ?? "day"
  const today = kigaliDate(now)
  if (kind === "range") {
    const from = realDate(str("from")) ? str("from") : addDays(today, -6)
    const to = realDate(str("to")) ? str("to") : today
    return from <= to ? span(kind, from, to) : span(kind, to, from)
  }
  const raw = str("date")
  const full = /^\d{4}$/.test(raw) ? `${raw}-01-01` : /^\d{4}-\d{2}$/.test(raw) ? `${raw}-01` : raw
  return around(kind, realDate(full) ? full : today)
}

/** The period just before (or after): last month for a month, the same number of days for a range. */
export function neighbour(p: Period, direction: -1 | 1): Period {
  if (p.kind === "range") {
    const days = Math.round((p.to.getTime() - p.from.getTime()) / DAY_MS)
    return span("range", addDays(p.first, direction * days), addDays(p.last, direction * days))
  }
  return around(p.kind, direction < 0 ? addDays(p.first, -1) : addDays(p.last, 1))
}

/**
 * What to compare with. A period still running is compared with the same
 * elapsed part of the previous one, never half a month against a whole one.
 */
export function comparison(p: Period, now: Date = new Date()): { period: Period; from: Date; to: Date; partial: boolean } {
  const period = neighbour(p, -1)
  const partial = now >= p.from && now < p.to
  const to = partial ? new Date(Math.min(period.to.getTime(), period.from.getTime() + (now.getTime() - p.from.getTime()))) : period.to
  return { period, from: period.from, to, partial }
}

/** Every column of the chart, empty ones included: "2026-12-22 09", "2026-12-22" or "2026-12". */
export function bucketKeys(p: Pick<Period, "first" | "last" | "step">): string[] {
  if (p.step === "hour") return Array.from({ length: 24 }, (_, h) => `${p.first} ${String(h).padStart(2, "0")}`)
  const keys = new Set<string>()
  for (let d = p.first; d <= p.last; d = addDays(d, 1)) keys.add(p.step === "month" ? d.slice(0, 7) : d)
  return [...keys]
}

/** Hours from the first sale of a shift to its last, across midnight. */
export function hoursBetween(first: string, last: string): string[] {
  const at = (key: string) => new Date(`${key.replace(" ", "T")}:00:00Z`).getTime()
  const keys: string[] = []
  for (let t = at(first); t <= at(last) && keys.length < 72; t += HOUR_MS) keys.push(new Date(t).toISOString().slice(0, 13).replace("T", " "))
  return keys
}
