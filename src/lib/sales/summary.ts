import type { FulfillmentType, PaymentMethod } from "@/generated/prisma/client"

/**
 * One line of money that moved: sales when the payment was received, refunds
 * when the money went back. Every breakdown folds the same rows, so methods,
 * order types, cashiers and hours always add up to the same total.
 */
export type MoneyRow = {
  kind: "sale" | "refund"
  bucket: string
  method: PaymentMethod
  fulfillment: FulfillmentType
  /** Who recorded the payment; null = MTN confirmed it, a rider or a paired till. */
  cashierId: string | null
  orders: number
  amount: number
  /** The delivery-fee part of `amount`. */
  fee: number
}

export type Totals = { orders: number; gross: number; fees: number; refunds: number; refundCount: number; net: number }

export const noTotals = (): Totals => ({ orders: 0, gross: 0, fees: 0, refunds: 0, refundCount: 0, net: 0 })

function add(t: Totals, row: MoneyRow): Totals {
  if (row.kind === "sale") {
    t.orders += row.orders
    t.gross += row.amount
    t.fees += row.fee
  } else {
    t.refundCount += row.orders
    t.refunds += row.amount
  }
  t.net = t.gross - t.refunds
  return t
}

export function total(rows: readonly MoneyRow[]): Totals {
  return rows.reduce(add, noTotals())
}

export function totalsBy<K extends string>(rows: readonly MoneyRow[], key: (row: MoneyRow) => K): Map<K, Totals> {
  const out = new Map<K, Totals>()
  for (const row of rows) out.set(key(row), add(out.get(key(row)) ?? noTotals(), row))
  return out
}

/** Percent change, or null when there is nothing to compare with. */
export function growth(now: number, before: number): number | null {
  return before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null
}

export const average = (t: Totals): number => (t.orders > 0 ? Math.round(t.gross / t.orders) : 0)
