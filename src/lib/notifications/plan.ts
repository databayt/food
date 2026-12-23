import { addDays, parsePeriod, type Period } from "@/lib/sales/period"

import { isMoment, type Kind } from "./topics"

/** The decisions of the notification job, without a database, so they are tested on their own. */

export type Fact = {
  kind: Kind
  /** `<what>:<id>`, the same every time the job looks. */
  subject: string
  data?: Record<string, unknown>
  /** True but old news: keeps an open notification open, never opens one. */
  quiet?: boolean
}
export type Open = { id: string; kind: string; subject: string }
export type Ended = Open & { resolvedAt: Date }

const HOUR = 3_600_000
/** Something that ends and returns within this time is the same event, not a new message. */
const returnsWithin = (kind: string) => (kind === "STOCK_UNUSUAL" ? 24 * HOUR : 2 * HOUR)

/**
 * What changes, given what is true now, what is open and what ended lately.
 * Running it twice on the same facts changes nothing the second time.
 */
export function plan(facts: Fact[], open: Open[], ended: Ended[], now: Date) {
  const isTrue = new Set(facts.map((f) => f.subject))
  const isOpen = new Set(open.map((o) => o.subject))
  const close = open.filter((o) => !isMoment(o.kind) && !isTrue.has(o.subject)).map((o) => o.id)
  const reopen: Open[] = []
  const create: Fact[] = []
  for (const fact of facts) {
    if (isOpen.has(fact.subject)) continue
    const back = ended.find((e) => e.subject === fact.subject && now.getTime() - e.resolvedAt.getTime() < returnsWithin(e.kind))
    if (back) reopen.push({ id: back.id, kind: back.kind, subject: back.subject })
    else if (!fact.quiet) create.push(fact)
    isOpen.add(fact.subject)
  }
  return { close, reopen, create }
}

/** A month or a year is still announced this many days late, if the job was down. */
const LATE_DAYS = 3

/** Reports that are complete and may be announced now. `hour` is Kigali time. */
export function reportsDue(now: Date, hour: number): { kind: Kind; subject: string; period: Period }[] {
  const local = new Date(now.getTime() + 2 * HOUR)
  if (local.getUTCHours() < hour) return []
  const today = local.toISOString().slice(0, 10)
  const yesterday = addDays(today, -1)
  const lately = Number(today.slice(8)) <= LATE_DAYS
  const report = (kind: Kind, period: "day" | "month" | "year", date: string) => ({ kind, subject: `report-${period}:${date}`, period: parsePeriod({ period, date }, now) })
  return [
    report("REPORT_DAY", "day", yesterday),
    ...(lately ? [report("REPORT_MONTH", "month", addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7))] : []),
    ...(lately && today.slice(5, 7) === "01" ? [report("REPORT_YEAR", "year", String(Number(today.slice(0, 4)) - 1))] : []),
  ]
}

/** Minutes to wait before attempt n+1. After the last one we give up. */
const RETRY_MINUTES = [5, 15, 60, 240]
export const retryAt = (attempts: number, now: Date): Date | null => {
  const minutes = RETRY_MINUTES[attempts - 1]
  return minutes === undefined ? null : new Date(now.getTime() + minutes * 60_000)
}
