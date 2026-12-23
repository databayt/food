import "server-only"

import type { Prisma, StockCategory, StockEvent, StockMovementKind, StockUnit } from "@/generated/prisma/client"
import type { Locale } from "@/components/internationalization/config"
import { db } from "@/lib/db"
import { pickTranslation } from "@/lib/order/localize"
import { startOfTodayKigali } from "@/lib/site"
import { alertsFor, type Alert, type Lot } from "@/lib/stock/rules"
import { loadFree } from "@/lib/stock/shortage"

const num = (v: { toNumber(): number } | null) => (v === null ? null : v.toNumber())
const DAY = 86_400_000
export const today = (now = new Date()) => new Date(startOfTodayKigali(now).getTime() + 2 * 3_600_000).toISOString().slice(0, 10)

export type StockRow = {
  id: string
  name: string
  sku: string | null
  category: StockCategory
  unit: StockUnit
  quantity: number
  avgCost: number | null
  minStock: number | null
  maxStock: number | null
  reorderAt: number | null
  supplierId: string | null
  supplier: string | null
  location: string | null
  countedAt: Date | null
  isActive: boolean
  hasHistory: boolean
  usedBy: number
  alerts: Alert[]
}

/** Stock items with their alerts, worked out from the ledger. */
export async function getStock(where: Prisma.StockItemWhereInput = {}): Promise<StockRow[]> {
  const now = new Date()
  const items = await db.stockItem.findMany({
    where,
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    include: { supplier: { select: { name: true } }, _count: { select: { recipes: true, movements: true } } },
  })
  const ids = items.map((i) => i.id)
  const [use, counts, lots] = await Promise.all([
    db.$queryRaw<{ stockItemId: string; usedToday: number; usedBefore: number; daysBefore: number }[]>`
      SELECT "stockItemId",
             COALESCE(-SUM(quantity) FILTER (WHERE "createdAt" >= (now() AT TIME ZONE 'UTC') - interval '1 day'), 0)::float8 AS "usedToday",
             COALESCE(-SUM(quantity) FILTER (WHERE "createdAt" < (now() AT TIME ZONE 'UTC') - interval '1 day'), 0)::float8 AS "usedBefore",
             COUNT(DISTINCT ("createdAt" + interval '2 hours')::date) FILTER (WHERE "createdAt" < (now() AT TIME ZONE 'UTC') - interval '1 day')::int AS "daysBefore"
      FROM stock_movements
      WHERE "stockItemId" = ANY(${ids}) AND kind IN ('SALE', 'SALE_RETURN') AND "createdAt" >= (now() AT TIME ZONE 'UTC') - interval '15 days'
      GROUP BY 1`,
    db.stockMovement.findMany({
      where: { stockItemId: { in: ids }, kind: "COUNT" },
      orderBy: { createdAt: "desc" },
      distinct: ["stockItemId"],
      select: { stockItemId: true, quantity: true, balanceAfter: true, opening: true },
    }),
    db.stockMovement.findMany({
      where: { stockItemId: { in: ids }, kind: "PURCHASE", createdAt: { gte: new Date(now.getTime() - 400 * DAY) } },
      orderBy: { createdAt: "desc" },
      select: { stockItemId: true, quantity: true, expiresOn: true },
    }),
  ])
  return items.map(({ supplier, _count, ...i }) => {
    const used = use.find((u) => u.stockItemId === i.id)
    const last = counts.find((c) => c.stockItemId === i.id)
    const quantity = i.quantity.toNumber()
    const row = { ...i, quantity, avgCost: num(i.avgCost), minStock: num(i.minStock), maxStock: num(i.maxStock), reorderAt: num(i.reorderAt) }
    return {
      ...row,
      supplier: supplier?.name ?? null,
      hasHistory: _count.movements + _count.recipes > 0,
      usedBy: _count.recipes,
      alerts: i.isActive
        ? alertsFor(
            {
              counted: i.countedAt !== null,
              quantity,
              minStock: row.minStock,
              reorderAt: row.reorderAt,
              lots: lots.filter((l) => l.stockItemId === i.id).map((l): Lot => ({ quantity: l.quantity.toNumber(), expiresOn: l.expiresOn?.toISOString().slice(0, 10) ?? null })),
              lastCount: last && !last.opening ? { difference: last.quantity.toNumber(), expected: last.balanceAfter.minus(last.quantity).toNumber() } : null,
              usedToday: used?.usedToday ?? 0,
              usedBefore: used?.usedBefore ?? 0,
              daysBefore: used?.daysBefore ?? 0,
            },
            today(now)
          )
        : [],
    }
  })
}

/** Menu number: items that are out or due for reorder. Light, because every admin page shows it. */
export async function countStockWarnings(): Promise<number> {
  const [row] = await db.$queryRaw<{ n: number }[]>`
    SELECT COUNT(*)::int AS n FROM stock_items
    WHERE "isActive" AND "countedAt" IS NOT NULL AND (quantity <= 0 OR quantity <= "minStock" OR quantity <= "reorderAt")`
  return row?.n ?? 0
}

export type StockRules = { deductAt: StockEvent | null; autoHide: boolean }
export async function getStockRules(): Promise<StockRules> {
  const row = await db.restaurant.findUnique({ where: { id: "default" }, select: { stockDeductAt: true, stockAutoHide: true } })
  return { deductAt: row?.stockDeductAt ?? null, autoHide: row?.stockAutoHide ?? true }
}

/** Dishes no recipe describes: they never deduct, never run out and have no cost. */
export async function countWithoutRecipe(): Promise<number> {
  return db.menuItem.count({ where: { isArchived: false, recipe: { none: {} } } })
}

export const getSuppliers = () => db.supplier.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, name: true, phone: true, note: true, isActive: true } })

export type StockChoice = { id: string; name: string; unit: StockUnit; avgCost: number | null; free: number | null }
export async function getStockChoices(): Promise<StockChoice[]> {
  const [items, free] = await Promise.all([db.stockItem.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, unit: true, avgCost: true } }), loadFree()])
  return items.map((i) => ({ ...i, avgCost: num(i.avgCost), free: free.get(i.id) ?? null }))
}

export type RecipeRow = { stockItemId: string; quantity: number }
export async function getRecipes(target: { menuItemId: string } | "options"): Promise<Map<string, RecipeRow[]>> {
  const rows = await db.recipeLine.findMany({ where: target === "options" ? { modifierOptionId: { not: null } } : target, include: { stockItem: { select: { name: true } } }, orderBy: { stockItem: { name: "asc" } } })
  const out = new Map<string, RecipeRow[]>()
  for (const r of rows) {
    const key = (r.menuItemId ?? r.modifierOptionId)!
    out.set(key, [...(out.get(key) ?? []), { stockItemId: r.stockItemId, quantity: r.quantity.toNumber() }])
  }
  return out
}

/** Menu items and options that use a stock item. */
export async function getUses(stockItemId: string, locale: Locale) {
  const rows = await db.recipeLine.findMany({
    where: { stockItemId },
    include: { menuItem: { include: { translations: true } }, modifierOption: { include: { translations: true } } },
  })
  return rows.map((r) => {
    const name = r.menuItem ? (pickTranslation(r.menuItem.translations, locale)?.name ?? r.menuItem.slug) : (pickTranslation(r.modifierOption!.translations, locale)?.name ?? r.modifierOption!.slug)
    return { id: r.id, menuItemId: r.menuItemId, name, quantity: r.quantity.toNumber() }
  })
}

export const HISTORY_SIZE = 50
export const KINDS = ["PURCHASE", "SALE", "SALE_RETURN", "WASTE", "EXPIRED", "TRANSFER", "COUNT", "SUPPLIER_RETURN"] as const satisfies readonly StockMovementKind[]

export async function getMovements({ item, kind, page = 1 }: { item?: string; kind?: StockMovementKind | ""; page?: number }) {
  const where = { ...(item ? { stockItemId: item } : {}), ...(kind ? { kind } : {}) }
  const [rows, total] = await Promise.all([
    db.stockMovement.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * HISTORY_SIZE,
      take: HISTORY_SIZE,
      include: { stockItem: { select: { name: true, unit: true } }, purchase: { select: { supplierName: true, reference: true } } },
    }),
    db.stockMovement.count({ where }),
  ])
  const orderIds = [...new Set(rows.flatMap((r) => r.orderId ?? []))]
  const orders = orderIds.length ? await db.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, number: true } }) : []
  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      stockItemId: r.stockItemId,
      name: r.stockItem.name,
      unit: r.stockItem.unit,
      kind: r.kind,
      quantity: r.quantity.toNumber(),
      balanceAfter: r.balanceAfter.toNumber(),
      paid: r.paid,
      expiresOn: r.expiresOn?.toISOString().slice(0, 10) ?? null,
      reason: r.reason,
      by: r.createdByName,
      supplier: [r.purchase?.supplierName, r.purchase?.reference].filter(Boolean).join(" · ") || null,
      order: orders.find((o) => o.id === r.orderId) ?? null,
      createdAt: r.createdAt,
    })),
  }
}
export type MovementView = Awaited<ReturnType<typeof getMovements>>["rows"][number]
