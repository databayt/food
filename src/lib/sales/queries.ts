import "server-only"

import { Prisma, type FulfillmentType, type PaymentMethod, type StockUnit } from "@/generated/prisma/client"

import type { Locale } from "@/components/internationalization/config"
import { db } from "@/lib/db"
import { pickTranslation, snapshotName } from "@/lib/order/localize"

import { comparison, neighbour, type Period, type Step } from "./period"
import { total, type MoneyRow } from "./summary"

/**
 * Reports are worked out from payments, orders and drawer records each time
 * they are opened. Nothing is stored, so a report can't drift from the money.
 */
export type ReportFilters = {
  shift: string
  cashier: string
  item: string
  category: string
  type: FulfillmentType | ""
  method: PaymentMethod | ""
}

const TYPES: FulfillmentType[] = ["PICKUP", "DELIVERY", "DINE_IN"]
const METHODS: PaymentMethod[] = ["CASH", "MOMO"]
/** Rows in the shift table; the difference total always covers every shift. */
export const SHIFT_ROWS = 100

export function parseReportFilters(sp: Record<string, string | string[] | undefined>): ReportFilters {
  const id = (key: string) => (typeof sp[key] === "string" && /^[\w-]{1,40}$/.test(sp[key] as string) ? (sp[key] as string) : "")
  return {
    shift: id("shift"),
    cashier: id("cashier"),
    item: id("item"),
    category: id("category"),
    type: TYPES.find((t) => t === sp.type) ?? "",
    method: METHODS.find((m) => m === sp.method) ?? "",
  }
}

type Window = { from: Date; to: Date }

/** Columns are UTC without a zone, so bind a bare UTC timestamp. */
const at = (d: Date) => Prisma.sql`${d.toISOString().slice(0, 23)}::timestamp`
const within = (column: Prisma.Sql, w: Window) => Prisma.sql`${column} >= ${at(w.from)} AND ${column} < ${at(w.to)}`
const all = (parts: Prisma.Sql[]) => (parts.length ? Prisma.join(parts, " AND ") : Prisma.sql`TRUE`)

const BUCKET: Record<Step, string> = { hour: "YYYY-MM-DD HH24", day: "YYYY-MM-DD", month: "YYYY-MM" }

/** Which order lines count (alias i, its current menu item m); null = whole orders. */
function lineMatch(f: ReportFilters): Prisma.Sql | null {
  if (!f.item && !f.category) return null
  return all([...(f.item ? [Prisma.sql`i."menuItemId" = ${f.item}`] : []), ...(f.category ? [Prisma.sql`m."categoryId" = ${f.category}`] : [])])
}
const linesOf = (match: Prisma.Sql) => Prisma.sql`FROM order_items i LEFT JOIN menu_items m ON m.id = i."menuItemId" WHERE i."orderId" = o.id AND ${match}`

/** Conditions on the order (o) and its payment (p), apart from time and shift. */
function scope(f: ReportFilters): Prisma.Sql[] {
  const lines = lineMatch(f)
  return [
    ...(f.cashier ? [Prisma.sql`p."recordedById" = ${f.cashier}`] : []),
    ...(f.type ? [Prisma.sql`o.fulfillment::text = ${f.type}`] : []),
    ...(f.method ? [Prisma.sql`p.method::text = ${f.method}`] : []),
    ...(lines ? [Prisma.sql`EXISTS (SELECT 1 ${linesOf(lines)})`] : []),
  ]
}

/** With an item or category filter only those lines count, and no delivery fee. */
function value(f: ReportFilters, whole: Prisma.Sql): Prisma.Sql {
  const lines = lineMatch(f)
  return lines ? Prisma.sql`(SELECT COALESCE(SUM(i."lineTotal"), 0) ${linesOf(lines)})` : whole
}

/** A shift is reported whole, whatever the date; the same rule as `shiftTotals`. */
const saleWhen = (f: ReportFilters, w: Window) => (f.shift ? Prisma.sql`p."shiftId" = ${f.shift}` : within(Prisma.sql`p."paidAt"`, w))
const refundWhen = (f: ReportFilters, w: Window) => (f.shift ? Prisma.sql`p."refundShiftId" = ${f.shift}` : within(Prisma.sql`p."refundedAt"`, w))

export function moneyRows(f: ReportFilters, w: Window, step: Step): Promise<MoneyRow[]> {
  const amount = value(f, Prisma.sql`p.amount`)
  const fee = lineMatch(f) ? Prisma.sql`0` : Prisma.sql`o."deliveryFee"`
  const conditions = scope(f)
  return db.$queryRaw<MoneyRow[]>`
    SELECT kind, to_char(moved_at + interval '2 hours', ${BUCKET[step]}) AS bucket, method, fulfillment, "cashierId",
           COUNT(*)::int AS orders, SUM(amount)::float8 AS amount, SUM(fee)::float8 AS fee
    FROM (
      SELECT 'sale' AS kind, p."paidAt" AS moved_at, p.method::text AS method, o.fulfillment::text AS fulfillment, p."recordedById" AS "cashierId", ${amount} AS amount, ${fee} AS fee
      FROM payments p JOIN orders o ON o.id = p."orderId"
      WHERE p.status IN ('PAID', 'REFUNDED') AND ${all([saleWhen(f, w), ...conditions])}
      UNION ALL
      SELECT 'refund', p."refundedAt", p.method::text, o.fulfillment::text, p."recordedById", ${amount}, ${fee}
      FROM payments p JOIN orders o ON o.id = p."orderId"
      WHERE p.status = 'REFUNDED' AND ${all([refundWhen(f, w), ...conditions])}
    ) moved
    GROUP BY 1, 2, 3, 4, 5
    ORDER BY 2`
}

type ProductSales = { itemId: string | null; categoryId: string | null; names: unknown; quantity: number; amount: number }

/** What was sold and kept: orders paid in the period and not refunded since. */
function productSales(f: ReportFilters, w: Window): Promise<ProductSales[]> {
  return db.$queryRaw<ProductSales[]>`
    SELECT i."menuItemId" AS "itemId", m."categoryId" AS "categoryId", (array_agg(i.names ORDER BY p."paidAt" DESC))[1] AS names,
           SUM(i.quantity)::int AS quantity, SUM(i."lineTotal")::float8 AS amount
    FROM order_items i JOIN orders o ON o.id = i."orderId" JOIN payments p ON p."orderId" = o.id LEFT JOIN menu_items m ON m.id = i."menuItemId"
    WHERE p.status = 'PAID' AND ${all([saleWhen(f, w), ...scope(f), ...(lineMatch(f) ? [lineMatch(f)!] : [])])}
    GROUP BY i."menuItemId", m."categoryId", CASE WHEN i."menuItemId" IS NULL THEN i.names->>'en' END
    ORDER BY quantity DESC, amount DESC`
}

export type GoodsCost = {
  /** What the sold lines cost, as far as it is known. */
  cost: number
  /** Sales value of every line, of the lines whose whole cost is known, and what those cost. */
  sold: number
  costed: number
  costedCost: number
}

/**
 * Cost of what was sold: the same orders as gross sales, at the ingredient
 * prices of the day they were made. A refund gives money back, not food, so
 * it does not lower the cost. An order cancelled before the kitchen started
 * cost nothing, so it is left out of the share of sales with a known cost.
 */
async function goodsCost(f: ReportFilters, w: Window): Promise<GoodsCost> {
  const [row] = await db.$queryRaw<GoodsCost[]>`
    SELECT COALESCE(SUM(c.cost), 0)::float8 AS cost, COALESCE(SUM(i."lineTotal") FILTER (WHERE NOT (o.status = 'CANCELLED' AND o."preparingAt" IS NULL AND o."stockAt" IS NULL)), 0)::float8 AS sold,
           COALESCE(SUM(i."lineTotal") FILTER (WHERE c.known), 0)::float8 AS costed, COALESCE(SUM(c.cost) FILTER (WHERE c.known), 0)::float8 AS "costedCost"
    FROM order_items i JOIN orders o ON o.id = i."orderId" JOIN payments p ON p."orderId" = o.id LEFT JOIN menu_items m ON m.id = i."menuItemId"
    LEFT JOIN LATERAL (
      SELECT SUM(-v.quantity * v."unitCost") AS cost, bool_and(v."unitCost" IS NOT NULL) AS known
      FROM stock_movements v WHERE v."orderItemId" = i.id AND v.kind IN ('SALE', 'SALE_RETURN')
    ) c ON TRUE
    WHERE p.status IN ('PAID', 'REFUNDED') AND ${all([saleWhen(f, w), ...scope(f), ...(lineMatch(f) ? [lineMatch(f)!] : [])])}`
  const n = (v: number) => Math.round(v)
  return { cost: n(row!.cost), sold: row!.sold, costed: row!.costed, costedCost: n(row!.costedCost) }
}

type StockUse = { id: string; name: string; unit: StockUnit; used: number; usedCost: number; lost: number; lostCost: number; counted: number; countedCost: number }

/** What left the stock in the period: used by sales, lost, or missing at a count. */
function stockUse(w: Window): Promise<StockUse[]> {
  const sum = (kinds: Prisma.Sql, sign: Prisma.Sql) => Prisma.sql`COALESCE(${sign} SUM(v.quantity) FILTER (WHERE ${kinds}), 0)::float8`
  const cost = (kinds: Prisma.Sql, sign: Prisma.Sql) => Prisma.sql`ROUND(COALESCE(${sign} SUM(v.quantity * v."unitCost") FILTER (WHERE ${kinds}), 0))::float8`
  const sold = Prisma.sql`v.kind IN ('SALE', 'SALE_RETURN')`
  const lost = Prisma.sql`v.kind IN ('WASTE', 'EXPIRED')`
  const count = Prisma.sql`v.kind = 'COUNT' AND NOT v.opening`
  const [minus, plus] = [Prisma.sql`-`, Prisma.sql`+`]
  return db.$queryRaw<StockUse[]>`
    SELECT s.id, s.name, s.unit::text AS unit, ${sum(sold, minus)} AS used, ${cost(sold, minus)} AS "usedCost", ${sum(lost, minus)} AS lost, ${cost(lost, minus)} AS "lostCost",
           ${sum(count, plus)} AS counted, ${cost(count, plus)} AS "countedCost"
    FROM stock_movements v JOIN stock_items s ON s.id = v."stockItemId"
    WHERE ${within(Prisma.sql`v."createdAt"`, w)} AND (${sold} OR ${lost} OR (${count}))
    GROUP BY s.id ORDER BY 5 DESC, 7 DESC, s.name`
}

type OrderFacts = { cancelled: number; cancelledValue: number; owed: number; owedValue: number; unpaid: number; unpaidValue: number }

/** Placed orders that did not end as a sale. Never part of net sales. */
async function orderFacts(f: ReportFilters, w: Window): Promise<OrderFacts> {
  const amount = value(f, Prisma.sql`o.total`)
  const conditions = all(scope(f))
  const [row] = await db.$queryRaw<OrderFacts[]>`
    SELECT COUNT(*) FILTER (WHERE cancelled AND placed)::int AS cancelled,
           COALESCE(SUM(amount) FILTER (WHERE cancelled AND placed), 0)::float8 AS "cancelledValue",
           COUNT(*) FILTER (WHERE cancelled AND payment = 'PAID')::int AS owed,
           COALESCE(SUM(amount) FILTER (WHERE cancelled AND payment = 'PAID'), 0)::float8 AS "owedValue",
           COUNT(*) FILTER (WHERE unpaid)::int AS unpaid,
           COALESCE(SUM(amount) FILTER (WHERE unpaid), 0)::float8 AS "unpaidValue"
    FROM (
      SELECT o.status = 'CANCELLED' AND ${within(Prisma.sql`o."cancelledAt"`, w)} AS cancelled, o."placedAt" IS NOT NULL AS placed, p.status::text AS payment,
             o.status <> 'CANCELLED' AND p.status = 'PENDING' AND ${within(Prisma.sql`o."placedAt"`, w)} AS unpaid, ${amount} AS amount
      FROM orders o JOIN payments p ON p."orderId" = o.id
      WHERE ((${within(Prisma.sql`o."cancelledAt"`, w)}) OR (${within(Prisma.sql`o."placedAt"`, w)})) AND ${conditions}
    ) facts`
  return row!
}

type CustomerFacts = { fresh: number; returning: number; walkIns: number; before: number; cameBack: number }

/** Customers are phone numbers; "new" = the first order they ever paid for is in this period. */
async function customerFacts(f: ReportFilters, w: Window, previous: Window): Promise<CustomerFacts> {
  const conditions = scope(f)
  const buyers = (when: Window) => Prisma.sql`SELECT o."customerId" AS id FROM payments p JOIN orders o ON o.id = p."orderId" WHERE p.status IN ('PAID', 'REFUNDED') AND ${all([within(Prisma.sql`p."paidAt"`, when), ...conditions])}`
  const [row] = await db.$queryRaw<CustomerFacts[]>`
    WITH bought AS (${buyers(w)}),
         now_ids AS (SELECT DISTINCT id FROM bought WHERE id IS NOT NULL),
         before_ids AS (SELECT DISTINCT id FROM (${buyers(previous)}) b WHERE id IS NOT NULL),
         firsts AS (
           SELECT n.id, MIN(p."paidAt") AS first FROM now_ids n JOIN orders o ON o."customerId" = n.id JOIN payments p ON p."orderId" = o.id
           WHERE p.status IN ('PAID', 'REFUNDED') GROUP BY n.id
         )
    SELECT (SELECT COUNT(*) FROM firsts WHERE first >= ${at(w.from)})::int AS fresh,
           (SELECT COUNT(*) FROM firsts WHERE first < ${at(w.from)})::int AS returning,
           (SELECT COUNT(*) FROM bought WHERE id IS NULL)::int AS "walkIns",
           (SELECT COUNT(*) FROM before_ids)::int AS before,
           (SELECT COUNT(*) FROM before_ids WHERE id IN (SELECT id FROM now_ids))::int AS "cameBack"`
  return row!
}

async function expenses(f: ReportFilters, w: Window): Promise<number> {
  const sum = await db.cashMovement.aggregate({
    where: { kind: "EXPENSE", ...(f.shift ? { shiftId: f.shift } : { createdAt: { gte: w.from, lt: w.to } }), ...(f.cashier ? { createdById: f.cashier } : {}) },
    _sum: { amount: true },
  })
  return sum._sum.amount ?? 0
}

/** Shifts opened in the period, each with everything that went through it. */
async function shiftRows(f: ReportFilters, w: Window) {
  const where: Prisma.ShiftWhereInput = f.shift ? { id: f.shift } : { openedAt: { gte: w.from, lt: w.to }, ...(f.cashier ? { userId: f.cashier } : {}) }
  const counted: Prisma.ShiftWhereInput = { ...where, countedCash: { not: null } }
  const [shifts, count, sums, corrections] = await Promise.all([
    db.shift.findMany({
      where,
      orderBy: { openedAt: "desc" },
      take: SHIFT_ROWS,
      select: { id: true, userName: true, status: true, openedAt: true, closedAt: true, expectedCash: true, countedCash: true },
    }),
    db.shift.count({ where }),
    db.shift.aggregate({ where: counted, _sum: { expectedCash: true, countedCash: true } }),
    db.cashMovement.aggregate({ where: { kind: "ADJUSTMENT", shift: counted }, _sum: { amount: true } }),
  ])
  const ids = shifts.map((s) => s.id)
  const [sales, refunds, moves] = await Promise.all([
    db.payment.groupBy({ by: ["shiftId", "method"], where: { shiftId: { in: ids }, status: { in: ["PAID", "REFUNDED"] } }, _sum: { amount: true }, _count: true }),
    db.payment.groupBy({ by: ["refundShiftId"], where: { refundShiftId: { in: ids }, status: "REFUNDED" }, _sum: { amount: true } }),
    db.cashMovement.groupBy({ by: ["shiftId", "kind"], where: { shiftId: { in: ids } }, _sum: { amount: true } }),
  ])
  const move = (id: string, kind: string) => moves.find((m) => m.shiftId === id && m.kind === kind)?._sum.amount ?? 0
  return {
    count,
    difference: (sums._sum.countedCash ?? 0) - (sums._sum.expectedCash ?? 0) - (corrections._sum.amount ?? 0),
    rows: shifts.map((s) => {
      const mine = sales.filter((p) => p.shiftId === s.id)
      return {
        ...s,
        orders: mine.reduce((n, p) => n + p._count, 0),
        cash: mine.find((p) => p.method === "CASH")?._sum.amount ?? 0,
        momo: mine.find((p) => p.method === "MOMO")?._sum.amount ?? 0,
        refunds: refunds.find((r) => r.refundShiftId === s.id)?._sum.amount ?? 0,
        expenses: move(s.id, "EXPENSE"),
        difference: s.countedCash === null || s.expectedCash === null ? null : s.countedCash - s.expectedCash - move(s.id, "ADJUSTMENT"),
      }
    }),
  }
}

/** Names for the filters and tables. Archived items stay: they have past sales. */
async function choices(locale: Locale) {
  const names = { select: { locale: true, name: true } } as const
  const [items, categories, people] = await Promise.all([
    db.menuItem.findMany({ orderBy: [{ category: { sortOrder: "asc" } }, { sortOrder: "asc" }], select: { id: true, categoryId: true, isArchived: true, createdAt: true, translations: names } }),
    db.menuCategory.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, translations: names } }),
    db.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ])
  const label = (row: { translations: { locale: string; name: string }[] }) => pickTranslation(row.translations, locale)?.name ?? ""
  return {
    items: items.map((i) => ({ id: i.id, categoryId: i.categoryId, isArchived: i.isArchived, createdAt: i.createdAt, name: label(i) })),
    categories: categories.map((c) => ({ id: c.id, name: label(c) })),
    people: people.map((p) => ({ id: p.id, name: p.name ?? p.id })),
  }
}

export async function getReport(period: Period, f: ReportFilters, locale: Locale, now: Date = new Date()) {
  const previous = comparison(period, now)
  // Drawer records say nothing about a dish, an order type or a method.
  const drawer = !f.item && !f.category && !f.type && !f.method
  // An unpaid or cancelled order belongs to no cashier or shift.
  const anyone = !f.shift && !f.cashier
  const [rows, before, sold, facts, customers, spent, shifts, names, goods, stock] = await Promise.all([
    moneyRows(f, period, f.shift ? "hour" : period.step),
    f.shift ? null : moneyRows(f, previous, period.step),
    productSales(f, period),
    anyone ? orderFacts(f, period) : null,
    f.shift ? null : customerFacts(f, period, neighbour(period, -1)),
    drawer ? expenses(f, period) : null,
    drawer ? shiftRows(f, period) : null,
    choices(locale),
    goodsCost(f, period),
    drawer && anyone ? stockUse(period) : null,
  ])

  const products = sold.map((p) => ({ ...p, name: names.items.find((i) => i.id === p.itemId)?.name || snapshotName(p.names, locale) }))
  // Items on the menu during the period, the ones nobody bought included.
  const slowest = names.items
    .filter((i) => !i.isArchived && (f.shift || i.createdAt < period.to) && (!f.item || i.id === f.item) && (!f.category || i.categoryId === f.category))
    .map((i) => ({ itemId: i.id, name: i.name, quantity: products.find((p) => p.itemId === i.id)?.quantity ?? 0, amount: products.find((p) => p.itemId === i.id)?.amount ?? 0 }))
    .sort((a, b) => a.quantity - b.quantity || a.amount - b.amount)
  const categories = [...names.categories, { id: null, name: null }]
    .map((c) => {
      const mine = products.filter((p) => p.categoryId === c.id)
      return { ...c, quantity: mine.reduce((n, p) => n + p.quantity, 0), amount: mine.reduce((n, p) => n + p.amount, 0) }
    })
    .filter((c) => c.quantity > 0)
    .sort((a, b) => b.amount - a.amount)

  return { rows, totals: total(rows), before, partial: previous.partial, products, slowest, categories, facts, customers, expenses: spent, shifts, choices: names, goods, stock }
}
export type Report = Awaited<ReturnType<typeof getReport>>
