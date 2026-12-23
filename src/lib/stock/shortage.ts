import "server-only"

import type { ResolvedOrderLine } from "@/components/order/checkout/resolve-order"
import { Prisma } from "@/generated/prisma/client"
import { db } from "@/lib/db"

import { shortItems, type RecipeNeed } from "./rules"

/**
 * What can be sold from today's stock, worked out when asked and never stored,
 * so a delivery or a count puts an item back on the menu by itself.
 *
 * Free = the balance minus what open orders still have to take. Only items
 * that were counted at least once take part.
 */
function freeStock() {
  return Prisma.sql`
    free AS (
      SELECT s.id, s.quantity - COALESCE(taken.quantity, 0) AS free
      FROM stock_items s LEFT JOIN (
        SELECT n."stockItemId", SUM(n.quantity) AS quantity
        FROM order_stock_needs n JOIN orders o ON o.id = n."orderId"
        WHERE o.status IN ('NEW', 'CONFIRMED', 'PREPARING', 'READY') AND o."stockAt" IS NULL
          AND o."placedAt" > (now() AT TIME ZONE 'UTC') - interval '24 hours'
          AND o."placedAt" >= (SELECT "stockStartedAt" FROM restaurants WHERE id = 'default')
        GROUP BY 1
      ) taken ON taken."stockItemId" = s.id
      WHERE s."countedAt" IS NOT NULL
    )`
}

export type Shortages = { items: Set<string>; options: Set<string> }

/** Menu items and options that can't be made even once. */
export async function loadShortages(): Promise<Shortages> {
  const rows = await db.$queryRaw<{ menuItemId: string | null; modifierOptionId: string | null }[]>`
    WITH ${freeStock()}
    SELECT DISTINCT r."menuItemId", r."modifierOptionId"
    FROM recipe_lines r JOIN free ON free.id = r."stockItemId"
    WHERE r.quantity > free.free`
  return {
    items: new Set(rows.flatMap((r) => r.menuItemId ?? [])),
    options: new Set(rows.flatMap((r) => r.modifierOptionId ?? [])),
  }
}

/** Which stock item keeps which dish off the menu, for the alert that says so. */
export async function loadBlocked(settings: StockSettings): Promise<{ stockItemId: string; menuItemId: string }[]> {
  if (!stockLimits(settings)) return []
  return db.$queryRaw`
    WITH ${freeStock()}
    SELECT r."stockItemId", r."menuItemId"
    FROM recipe_lines r JOIN free ON free.id = r."stockItemId" JOIN menu_items m ON m.id = r."menuItemId"
    WHERE r.quantity > free.free AND NOT m."isArchived" AND m."isAvailable" AND NOT m."ignoreStock"
    ORDER BY m."sortOrder", m.id`
}

/** Free stock per stock item, for the recipe editor. */
export async function loadFree(): Promise<Map<string, number>> {
  const rows = await db.$queryRaw<{ id: string; free: number }[]>`WITH ${freeStock()} SELECT id, free::float8 AS free FROM free`
  return new Map(rows.map((r) => [r.id, r.free]))
}

type StockSettings = { stockDeductAt?: unknown; stockAutoHide?: boolean } | null

/** Does running out hide an item? Not until the restaurant has chosen when stock is deducted. */
export const stockLimits = (settings: StockSettings) => !!settings?.stockDeductAt && settings.stockAutoHide !== false

/** Items of this order the stock can't cover. Empty when the restaurant doesn't use stock. */
export async function findShort(settings: StockSettings, lines: ResolvedOrderLine[]): Promise<string[]> {
  if (!stockLimits(settings)) return []
  const items = [...new Set(lines.map((l) => l.menuItemId))]
  const options = [...new Set(lines.flatMap((l) => l.modifiers.map((m) => m.modifierOptionId)))]
  const recipes = await db.$queryRaw<RecipeNeed[]>`
    WITH ${freeStock()}
    SELECT r."menuItemId", r."modifierOptionId", r."stockItemId", r.quantity::float8 AS quantity, free.free::float8 AS free
    FROM recipe_lines r JOIN free ON free.id = r."stockItemId"
    WHERE r."menuItemId" = ANY(${items}) OR r."modifierOptionId" = ANY(${options})`
  return shortItems(
    lines.map((l) => ({ menuItemId: l.menuItemId, optionIds: l.modifiers.map((m) => m.modifierOptionId), quantity: l.quantity, ignoreStock: l.ignoreStock })),
    recipes
  )
}
