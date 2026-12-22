import type { StockUnit } from "@/generated/prisma/client"

/** Stock arithmetic. Pure; quantities are plain numbers in the item's unit, kept to three decimals. */

export const round3 = (n: number) => Math.round(n * 1000) / 1000

/** Grams and millilitres read better as kilos and litres from 1,000 up. */
export type ShownUnit = StockUnit | "KG" | "L"
const BIG: Partial<Record<StockUnit, ShownUnit>> = { G: "KG", ML: "L" }
export const bigUnit = (unit: StockUnit): ShownUnit | null => BIG[unit] ?? null

export function shownQuantity(quantity: number, unit: StockUnit): { value: number; unit: ShownUnit } {
  const big = bigUnit(unit)
  return big && Math.abs(quantity) >= 1000 ? { value: round3(quantity / 1000), unit: big } : { value: round3(quantity), unit }
}

// ---- can an order be made? -------------------------------------------------

export type RecipeNeed = { menuItemId: string | null; modifierOptionId: string | null; stockItemId: string; quantity: number; free: number }
export type NeedLine = { menuItemId: string; optionIds: string[]; quantity: number; ignoreStock: boolean }

/**
 * Menu items that can't be made in these quantities. Everything in the order
 * counts together: two burgers and an extra slice compete for the same cheese.
 */
export function shortItems(lines: NeedLine[], recipes: RecipeNeed[]): string[] {
  const uses = lines.map((line) => ({
    line,
    needs: recipes.filter((r) => r.menuItemId === line.menuItemId || (r.modifierOptionId !== null && line.optionIds.includes(r.modifierOptionId))),
  }))
  const wanted = new Map<string, number>()
  for (const { line, needs } of uses) for (const n of needs) wanted.set(n.stockItemId, round3((wanted.get(n.stockItemId) ?? 0) + n.quantity * line.quantity))
  return [...new Set(uses.filter(({ line, needs }) => !line.ignoreStock && needs.some((n) => wanted.get(n.stockItemId)! > n.free)).map(({ line }) => line.menuItemId))]
}

/** How many portions the stock still allows; null = no recipe, no limit. */
export function portions(recipe: { quantity: number; free: number }[]): number | null {
  if (recipe.length === 0) return null
  return Math.max(0, Math.min(...recipe.map((r) => Math.floor(round3(r.free / r.quantity)))))
}

// ---- alerts ----------------------------------------------------------------

/** Our own starting points, not the restaurant's rules. */
export const EXPIRY_WARNING_DAYS = 3
/** Unusual: a day's use over twice the daily average of the two weeks before, with at least five days of sales to compare. */
export const UNUSUAL_FACTOR = 2
export const UNUSUAL_MIN_DAYS = 5
/** Mismatch: the last count was this far from what the records said. */
export const MISMATCH_SHARE = 0.1

export type Lot = { quantity: number; expiresOn: string | null }

/** What is probably left of each delivery, if the oldest is used first. `lots` newest first. */
export function lotsLeft(quantity: number, lots: Lot[]): Lot[] {
  let left = quantity
  const out: Lot[] = []
  for (const lot of lots) {
    if (left <= 0) break
    const part = Math.min(left, lot.quantity)
    out.push({ quantity: round3(part), expiresOn: lot.expiresOn })
    left = round3(left - part)
  }
  return out
}

export const ALERTS = ["OUT", "EXPIRED", "BELOW_MIN", "LOW", "EXPIRING", "MISMATCH", "UNUSUAL"] as const
export type Alert = (typeof ALERTS)[number]

export type AlertInput = {
  counted: boolean
  quantity: number
  minStock: number | null
  reorderAt: number | null
  lots: Lot[]
  /** The latest count that wasn't the first one. */
  lastCount: { difference: number; expected: number } | null
  /** Used by sales in the last 24 hours, and in the 14 days before that. */
  usedToday: number
  usedBefore: number
  daysBefore: number
}

/** Most urgent first. An item never counted has no balance to warn about. */
export function alertsFor(i: AlertInput, today: string): Alert[] {
  if (!i.counted) return []
  const found = new Set<Alert>()
  if (i.quantity <= 0) found.add("OUT")
  else if (i.minStock !== null && i.quantity <= i.minStock) found.add("BELOW_MIN")
  else if (i.reorderAt !== null && i.quantity <= i.reorderAt) found.add("LOW")
  const soon = new Date(new Date(`${today}T00:00:00Z`).getTime() + EXPIRY_WARNING_DAYS * 86_400_000).toISOString().slice(0, 10)
  for (const lot of lotsLeft(i.quantity, i.lots)) {
    if (!lot.expiresOn) continue
    if (lot.expiresOn < today) found.add("EXPIRED")
    else if (lot.expiresOn <= soon) found.add("EXPIRING")
  }
  // Below zero means more was sold than was ever recorded coming in.
  if (i.quantity < 0 || (i.lastCount && Math.abs(i.lastCount.difference) > Math.abs(i.lastCount.expected) * MISMATCH_SHARE)) found.add("MISMATCH")
  if (i.daysBefore >= UNUSUAL_MIN_DAYS && i.usedToday > (i.usedBefore / i.daysBefore) * UNUSUAL_FACTOR) found.add("UNUSUAL")
  return ALERTS.filter((a) => found.has(a))
}
