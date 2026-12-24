import "server-only"

import type { Locale } from "@/components/internationalization/config"
import { Prisma, type FulfillmentType } from "@/generated/prisma/client"
import { daysAgo, FREQUENT_DAYS, FREQUENT_ORDERS, INACTIVE_DAYS, INNER_DIGITS, isUnnamed, NEW_DAYS, retention, type CustomerSearch, type Segment, type Suggestion } from "@/lib/customers"
import { db } from "@/lib/db"
import { snapshotName } from "@/lib/order/localize"
import { normalizeRwandaPhone } from "@/lib/order/phone"

import type { KnownCustomer } from "./types"

export const PAGE_SIZE = 25

/** Columns are UTC without a zone, so bind a bare UTC timestamp. */
const at = (d: Date) => Prisma.sql`${d.toISOString().slice(0, 23)}::timestamp`

/** Figures come from paid orders each time, never from a stored total, so they match the reports. */
const figures = (now: Date) => Prisma.sql`
  SELECT c.id, c.name, c.phone, COUNT(p.id)::int AS orders, COALESCE(SUM(p.amount), 0)::int AS spent,
         MIN(p."paidAt") AS first, MAX(o."placedAt") AS last,
         (COUNT(p.id) FILTER (WHERE p."paidAt" >= ${at(daysAgo(now, FREQUENT_DAYS))}))::int AS recent
  FROM customers c
  LEFT JOIN orders o ON o."customerId" = c.id AND o."placedAt" IS NOT NULL
  LEFT JOIN payments p ON p."orderId" = o.id AND p.status = 'PAID'
  GROUP BY c.id`

/** The same lines as `inSegment` in lib/customers.ts, in SQL so paging works. */
function segmentWhere(segment: Segment, now: Date): Prisma.Sql {
  switch (segment) {
    case "ALL":
      return Prisma.sql`TRUE`
    case "NEW":
      return Prisma.sql`f.first >= ${at(daysAgo(now, NEW_DAYS))}`
    case "RETURNING":
      return Prisma.sql`f.orders >= 2`
    case "FREQUENT":
      return Prisma.sql`f.recent >= ${FREQUENT_ORDERS}`
    case "TOP":
      return Prisma.sql`f.spent > 0`
    case "INACTIVE":
      return Prisma.sql`f.last < ${at(daysAgo(now, INACTIVE_DAYS))}`
  }
}

export type CustomerRow = { id: string; name: string; phone: string; orders: number; spent: number; last: Date | null }

export async function listCustomers(f: { q: string; segment: Segment; page: number }, now = new Date()) {
  const phone = normalizeRwandaPhone(f.q)
  const like = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`
  const digits = f.q.replace(/\D/g, "").replace(/^(250|0)/, "")
  const search = !f.q
    ? Prisma.sql`TRUE`
    : phone
      ? Prisma.sql`f.phone = ${phone}`
      : digits.length >= 3
        ? Prisma.sql`(f.name ILIKE ${like} OR f.phone LIKE ${`%${digits}%`})`
        : Prisma.sql`f.name ILIKE ${like}`
  const where = Prisma.sql`${segmentWhere(f.segment, now)} AND ${search}`
  const order = f.segment === "TOP" ? Prisma.sql`f.spent DESC, f.id` : Prisma.sql`f.last DESC NULLS LAST, f.id`
  const [rows, [count], [sum]] = await Promise.all([
    db.$queryRaw<CustomerRow[]>`SELECT f.id, f.name, f.phone, f.orders, f.spent, f.last FROM (${figures(now)}) f WHERE ${where} ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET ${(f.page - 1) * PAGE_SIZE}`,
    db.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM (${figures(now)}) f WHERE ${where}`,
    db.$queryRaw<Record<"ALL" | "NEW" | "RETURNING" | "FREQUENT" | "TOP" | "INACTIVE", number>[]>`
      SELECT COUNT(*)::int AS "ALL",
             (COUNT(*) FILTER (WHERE ${segmentWhere("NEW", now)}))::int AS "NEW",
             (COUNT(*) FILTER (WHERE ${segmentWhere("RETURNING", now)}))::int AS "RETURNING",
             (COUNT(*) FILTER (WHERE ${segmentWhere("FREQUENT", now)}))::int AS "FREQUENT",
             (COUNT(*) FILTER (WHERE ${segmentWhere("TOP", now)}))::int AS "TOP",
             (COUNT(*) FILTER (WHERE ${segmentWhere("INACTIVE", now)}))::int AS "INACTIVE"
      FROM (${figures(now)}) f`,
  ])
  const counts = sum!
  return { rows, total: count?.n ?? 0, counts, retention: retention(counts.TOP, counts.RETURNING) }
}

/** As many as the list shows without scrolling: another digit is quicker than looking further down. */
const SUGGESTIONS = 6

/** Who the cashier may be typing: a match at the start first, then whoever ordered last. */
export async function suggestCustomers(search: CustomerSearch): Promise<Suggestion[]> {
  const typed = (search.by === "phone" ? search.digits : search.text).replace(/[\\%_]/g, "\\$&")
  const starts = `${typed}%`
  const inside = `%${typed}%`
  const local = Prisma.sql`regexp_replace(phone, '^[+]250', '0')`
  const [where, first] =
    search.by === "name"
      ? [Prisma.sql`name ILIKE ${inside}`, Prisma.sql`name ILIKE ${starts}`]
      : [Prisma.sql`${local} LIKE ${search.digits.length >= INNER_DIGITS ? inside : starts}`, Prisma.sql`${local} LIKE ${starts}`]
  const rows = await db.$queryRaw<Suggestion[]>`
    SELECT id, name, phone FROM customers WHERE ${where}
    ORDER BY (${first}) DESC, "lastOrderAt" DESC, id LIMIT ${SUGGESTIONS}`
  return rows.map((r) => ({ ...r, name: isUnnamed(r.name) ? "" : r.name })).filter((r) => search.by === "phone" || r.name)
}

/** Most ordered, from what was sold (the item may since have been renamed or removed). */
async function favourites(customerId: string, locale: Locale): Promise<string[]> {
  const rows = await db.$queryRaw<{ names: unknown }[]>`
    SELECT (ARRAY_AGG(i.names ORDER BY o."placedAt" DESC))[1] AS names
    FROM order_items i JOIN orders o ON o.id = i."orderId" JOIN payments p ON p."orderId" = o.id
    WHERE o."customerId" = ${customerId} AND p.status = 'PAID'
    GROUP BY COALESCE(i."menuItemId", i.names->>'en')
    ORDER BY SUM(i.quantity) DESC, MAX(o."placedAt") DESC LIMIT 3`
  return rows.map((r) => snapshotName(r.names, locale))
}

async function addresses(customerId: string): Promise<string[]> {
  const rows = await db.$queryRaw<{ address: string }[]>`
    SELECT "deliveryAddress" AS address FROM orders
    WHERE "customerId" = ${customerId} AND "deliveryAddress" IS NOT NULL AND "placedAt" IS NOT NULL
    GROUP BY "deliveryAddress" ORDER BY MAX("placedAt") DESC LIMIT 3`
  return rows.map((r) => r.address)
}

const PROFILE = { id: true, phone: true, name: true, email: true, comments: true, preferences: true } as const

export async function findKnownCustomer(phone: string, locale: Locale): Promise<KnownCustomer | null> {
  const customer = await db.customer.findUnique({ where: { phone }, select: PROFILE })
  if (!customer) return null
  const [orders, latest, items, places] = await Promise.all([
    db.order.count({ where: { customerId: customer.id, payment: { status: "PAID" } } }),
    db.order.findFirst({ where: { customerId: customer.id, placedAt: { not: null } }, orderBy: { placedAt: "desc" }, select: { placedAt: true } }),
    favourites(customer.id, locale),
    addresses(customer.id),
  ])
  return { ...customer, name: isUnnamed(customer.name) ? "" : customer.name, orders, lastOrderAt: latest?.placedAt?.toISOString() ?? null, favourites: items, addresses: places }
}

export async function getCustomerProfile(id: string, locale: Locale) {
  const customer = await db.customer.findUnique({ where: { id }, select: { ...PROFILE, createdAt: true } })
  if (!customer) return null
  const [[facts], items, places, history] = await Promise.all([
    db.$queryRaw<{ orders: number; spent: number; last: Date | null; type: FulfillmentType | null; hour: number | null }[]>`
      SELECT COUNT(p.id)::int AS orders, COALESCE(SUM(p.amount), 0)::int AS spent, MAX(o."placedAt") AS last,
             (MODE() WITHIN GROUP (ORDER BY o.fulfillment) FILTER (WHERE p.id IS NOT NULL))::text AS type,
             (MODE() WITHIN GROUP (ORDER BY EXTRACT(HOUR FROM o."placedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Kigali')) FILTER (WHERE p.id IS NOT NULL))::int AS hour
      FROM orders o LEFT JOIN payments p ON p."orderId" = o.id AND p.status = 'PAID'
      WHERE o."customerId" = ${id} AND o."placedAt" IS NOT NULL`,
    favourites(id, locale),
    addresses(id),
    db.order.findMany({
      where: { customerId: id, placedAt: { not: null } },
      orderBy: { placedAt: "desc" },
      take: 50,
      select: { id: true, number: true, invoiceNumber: true, placedAt: true, status: true, fulfillment: true, total: true, payment: { select: { method: true, status: true } } },
    }),
  ])
  const f = facts!
  return { ...customer, ...f, average: f.orders ? Math.round(f.spent / f.orders) : null, favourites: items, addresses: places, history }
}
export type CustomerProfile = NonNullable<Awaited<ReturnType<typeof getCustomerProfile>>>
