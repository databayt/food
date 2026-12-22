/**
 * How customers are grouped. The restaurant hasn't said where it draws these
 * lines, so they are our starting point: change them here and every screen follows.
 */
export const NEW_DAYS = 30
export const FREQUENT_ORDERS = 5
export const FREQUENT_DAYS = 90
export const INACTIVE_DAYS = 60

export const SEGMENTS = ["ALL", "NEW", "RETURNING", "FREQUENT", "TOP", "INACTIVE"] as const
export type Segment = (typeof SEGMENTS)[number]

export function parseSegment(value: unknown): Segment {
  return SEGMENTS.find((s) => s === value) ?? "ALL"
}

/** Paid orders only; one refunded later doesn't count. */
export type CustomerFigures = { orders: number; spent: number; first: Date | null; last: Date | null; recent: number }

const DAY = 86_400_000
export const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * DAY)

/** Whether a customer belongs to a group. TOP is an order, not a line: everyone who has paid, biggest first. */
export function inSegment(segment: Segment, c: CustomerFigures, now: Date): boolean {
  switch (segment) {
    case "ALL":
      return true
    case "NEW":
      return c.first !== null && c.first >= daysAgo(now, NEW_DAYS)
    case "RETURNING":
      return c.orders >= 2
    case "FREQUENT":
      return c.recent >= FREQUENT_ORDERS
    case "TOP":
      return c.spent > 0
    case "INACTIVE":
      return c.last !== null && c.last < daysAgo(now, INACTIVE_DAYS)
  }
}

/** Of everyone who ever paid, the share who paid again. Null while nobody has. */
export function retention(buyers: number, returning: number): number | null {
  return buyers > 0 ? Math.round((returning / buyers) * 100) : null
}

/** Stored when a guest leaves the name empty (order/checkout/actions.ts): a real name replaces it. */
const PLACEHOLDER = /^Guest ··\d{4}$/
export const isUnnamed = (name: string) => name === "" || PLACEHOLDER.test(name)
