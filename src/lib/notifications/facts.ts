import "server-only"

import { getStock } from "@/components/admin/stock/queries"
import { db } from "@/lib/db"
import { nameMap } from "@/lib/order/localize"
import { getReport, parseReportFilters } from "@/lib/sales/queries"
import { loadBlocked } from "@/lib/stock/shortage"
import type { Alert } from "@/lib/stock/rules"
import { instanceStatus, isWhatsAppConfigured } from "@/lib/whatsapp/evolution"

import { reportsDue, type Fact } from "./plan"
import type { Kind } from "./topics"

/**
 * What is true right now, read from the records themselves. Nothing here
 * writes, except the note of when WhatsApp was last connected.
 */
const DAY = 86_400_000
/** Older than this is history: Reports and Approvals list it, nobody is told. */
const NEWS_DAYS = 7
const old = (at: Date | null, now: Date) => !at || now.getTime() - at.getTime() > NEWS_DAYS * DAY

/** Waiting for a person: requests, money owed, counted drawers. */
export async function peopleFacts(now: Date): Promise<Fact[]> {
  const [requests, owed, doubles, shifts] = await Promise.all([
    db.cancellationRequest.findMany({ where: { status: "PENDING" }, select: { id: true, reason: true, requestedByName: true, createdAt: true, order: { select: { number: true } } } }),
    db.order.findMany({ where: { status: "CANCELLED", payment: { status: "PAID" } }, select: { id: true, number: true, cancelledAt: true, payment: { select: { amount: true, paidAt: true } } } }),
    db.orderStatusHistory.findMany({ where: { event: "PAYMENT_DUPLICATE", createdAt: { gte: new Date(now.getTime() - NEWS_DAYS * DAY) } }, select: { id: true, orderId: true, order: { select: { number: true } } } }),
    db.shift.findMany({ where: { status: "CLOSED" }, select: { id: true, userName: true, closedAt: true, expectedCash: true, countedCash: true, movements: { where: { kind: "ADJUSTMENT" }, select: { amount: true } } } }),
  ])
  return [
    ...requests.map((r): Fact => ({ kind: "CANCEL_REQUESTED", subject: `cancel:${r.id}`, data: { number: r.order.number, name: r.requestedByName, reason: r.reason }, quiet: old(r.createdAt, now) })),
    ...owed.map((o): Fact => ({ kind: "REFUND_DUE", subject: `refund:${o.id}`, data: { number: o.number, amount: o.payment?.amount ?? 0 }, quiet: old(o.cancelledAt, now) && old(o.payment?.paidAt ?? null, now) })),
    ...doubles.map((h): Fact => ({ kind: "PAYMENT_DUPLICATE", subject: `duplicate:${h.id}`, data: { number: h.order.number, orderId: h.orderId } })),
    ...shifts.map((s): Fact => ({
      kind: "SHIFT_CLOSED",
      subject: `shift:${s.id}`,
      data: { name: s.userName, difference: (s.countedCash ?? 0) - (s.expectedCash ?? 0) - s.movements.reduce((n, m) => n + m.amount, 0) },
      quiet: old(s.closedAt, now),
    })),
  ]
}

/** The first of these an item has decides; being out says more than being low. */
const STOCK: [Alert, Kind, string][] = [
  ["BELOW_MIN", "STOCK_LOW", "stock-low"],
  ["LOW", "STOCK_LOW", "stock-low"],
  ["EXPIRED", "STOCK_EXPIRED", "stock-expired"],
  ["EXPIRING", "STOCK_EXPIRING", "stock-expiring"],
  ["MISMATCH", "STOCK_MISMATCH", "stock-mismatch"],
  ["UNUSUAL", "STOCK_UNUSUAL", "stock-unusual"],
]
const DISHES_SHOWN = 3

/** The same alerts as Admin → Stock, plus the dishes an empty shelf takes off the menu. */
export async function stockFacts(): Promise<Fact[]> {
  const settings = await db.restaurant.findUnique({ where: { id: "default" }, select: { stockDeductAt: true, stockAutoHide: true } })
  const [items, blocked] = await Promise.all([getStock({ isActive: true, countedAt: { not: null } }), loadBlocked(settings)])
  const dishes = blocked.length ? await db.menuItem.findMany({ where: { id: { in: blocked.map((b) => b.menuItemId) } }, select: { id: true, translations: { select: { locale: true, name: true } } } }) : []
  return items.flatMap((item): Fact[] => {
    const off = blocked.filter((b) => b.stockItemId === item.id)
    const about = { name: item.name, quantity: item.quantity, unit: item.unit }
    if (item.alerts.includes("OUT") || off.length > 0) {
      const names = off.slice(0, DISHES_SHOWN).flatMap((b) => dishes.find((d) => d.id === b.menuItemId) ?? []).map((d) => nameMap(d.translations))
      const mismatch: Fact[] = item.alerts.includes("MISMATCH") ? [{ kind: "STOCK_MISMATCH", subject: `stock-mismatch:${item.id}`, data: about }] : []
      return [{ kind: "STOCK_OUT", subject: `stock-out:${item.id}`, data: { ...about, dishes: names, count: off.length } }, ...mismatch]
    }
    const found = new Map<Kind, Fact>()
    for (const [alert, kind, key] of STOCK) if (item.alerts.includes(alert)) found.set(kind, { kind, subject: `${key}:${item.id}`, data: about })
    return [...found.values()]
  })
}

const MINUTE = 60_000
/** The job runs every five minutes; this is several missed in a row. */
export const JOB_LATE_MINUTES = 20
const STUCK_MINUTES = 30

/** Is the machinery itself healthy? */
export async function systemFacts(now: Date): Promise<Fact[]> {
  const since = (minutes: number) => new Date(now.getTime() - minutes * MINUTE)
  const facts: Fact[] = []

  const settle = await db.jobRun.findUnique({ where: { name: "settle" } })
  if (settle && (settle.lastOkAt ?? settle.lastRunAt) < since(JOB_LATE_MINUTES)) facts.push({ kind: "PAYMENTS_JOB_DOWN", subject: "job:settle" })

  const [stuck] = await db.$queryRaw<{ n: number }[]>`
    SELECT COUNT(*)::int AS n FROM orders o JOIN restaurants r ON r.id = 'default'
    WHERE o."stockAt" IS NULL AND o."placedAt" >= r."stockStartedAt" AND stock_due(o.status, r."stockDeductAt")
      AND o."updatedAt" < (now() AT TIME ZONE 'UTC') - make_interval(mins => ${STUCK_MINUTES}::int)`
  if (stuck && stuck.n > 0) facts.push({ kind: "STOCK_STUCK", subject: "stock:stuck", data: { count: stuck.n } })

  if (isWhatsAppConfigured()) {
    const state = await instanceStatus()
    const run = await db.jobRun.upsert({
      where: { name: "whatsapp" },
      update: { lastRunAt: now, error: state === "open" ? null : state, ...(state === "open" ? { lastOkAt: now } : {}) },
      create: { name: "whatsapp", lastRunAt: now, error: state === "open" ? null : state, lastOkAt: state === "open" ? now : null },
    })
    // A phone that was never paired is a choice, not a failure; one missed answer is not one either.
    if (run.lastOkAt && run.lastOkAt < since(JOB_LATE_MINUTES)) facts.push({ kind: "WHATSAPP_DOWN", subject: "job:whatsapp" })
  }
  return facts
}

/** Finished periods nobody was told about. A period in which nothing happened has no report. */
export async function reportFacts(now: Date): Promise<Fact[]> {
  const settings = await db.restaurant.findUnique({ where: { id: "default" }, select: { reportHour: true } })
  const due = reportsDue(now, settings?.reportHour ?? 7)
  if (due.length === 0) return []
  const told = await db.notification.findMany({ where: { openKey: { in: due.map((d) => d.subject) } }, select: { subject: true } })
  const facts: Fact[] = []
  for (const { kind, subject, period } of due.filter((d) => !told.some((n) => n.subject === d.subject))) {
    const when = { gte: period.from, lt: period.to }
    const active = await db.order.findFirst({ where: { placedAt: { not: null }, OR: [{ placedAt: when }, { cancelledAt: when }, { payment: { OR: [{ paidAt: when }, { refundedAt: when }] } }] }, select: { id: true } })
    const drawer = active ?? (await db.shift.findFirst({ where: { OR: [{ openedAt: when }, { closedAt: when }] }, select: { id: true } }))
    if (!drawer) continue
    const r = await getReport(period, parseReportFilters({}), "en", now)
    facts.push({
      kind,
      subject,
      data: { net: r.totals.net, orders: r.totals.orders, refunds: r.totals.refunds, cancelled: r.facts?.cancelled ?? 0, difference: r.shifts?.difference ?? 0, top: r.products[0]?.names ?? null },
    })
  }
  return facts
}
