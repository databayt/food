import type { FulfillmentType, OrderStatus, UserRole } from "@/generated/prisma/client"

import { can } from "@/lib/permissions"

/**
 * The order state machine — the single source of truth for which transitions
 * exist and who may perform them. Server actions consult it before writing;
 * the UI uses it to pick the one "next action" button.
 *
 *   NEW → CONFIRMED → PREPARING → READY → COMPLETED
 *   any non-terminal → CANCELLED (owner, admin, manager)
 *
 * AWAITING_PAYMENT sits before the flow: a MoMo push-to-pay order no staff
 * screen shows. Only the system moves it — MTN's confirmation places it as
 * CONFIRMED (payment/settle.ts), "pay cash instead" releases it as NEW, and
 * an unpaid one expires to CANCELLED.
 */
export const ORDER_FLOW = ["NEW", "CONFIRMED", "PREPARING", "READY", "COMPLETED"] as const satisfies readonly OrderStatus[]

export const TERMINAL_STATUSES: readonly OrderStatus[] = ["COMPLETED", "CANCELLED"]
/** What staff work on. AWAITING_PAYMENT is deliberately absent. */
export const ACTIVE_STATUSES: readonly OrderStatus[] = ["NEW", "CONFIRMED", "PREPARING", "READY"]

const NEXT: Partial<Record<OrderStatus, OrderStatus>> = {
  NEW: "CONFIRMED",
  CONFIRMED: "PREPARING",
  PREPARING: "READY",
  READY: "COMPLETED",
}

/** Forward transitions the kitchen may perform. */
const KITCHEN_TRANSITIONS: ReadonlyArray<[OrderStatus, OrderStatus]> = [
  ["CONFIRMED", "PREPARING"],
  ["PREPARING", "READY"],
]

export function nextStatus(status: OrderStatus): OrderStatus | null {
  return NEXT[status] ?? null
}

export function isTerminal(status: OrderStatus): boolean {
  return TERMINAL_STATUSES.includes(status)
}

/** Is `from → to` a legal edge of the state machine (ignoring roles)? */
export function isValidTransition(from: OrderStatus, to: OrderStatus): boolean {
  if (to === "CANCELLED") return !isTerminal(from)
  return NEXT[from] === to
}

/** Is `role` allowed to move an order `from → to`? */
export function canTransition(from: OrderStatus, to: OrderStatus, role: UserRole): boolean {
  if (!isValidTransition(from, to)) return false
  // Staff never touch an order the guest hasn't paid for yet.
  if (from === "AWAITING_PAYMENT") return false
  // A cashier asks for a cancellation (lib/pos/cancellation.ts); only an approver cancels.
  if (to === "CANCELLED") return can(role, "order.cancel.approve")
  if (role === "KITCHEN") return KITCHEN_TRANSITIONS.some(([f, t]) => f === from && t === to)
  // They hand the food over: delivered, or served at the table (see fulfillmentScope).
  if (role === "DISPATCHER" || role === "WAITER") return from === "READY" && to === "COMPLETED"
  return can(role, "pos.sell")
}

export type NextStep = {
  action: "PAY" | "DISPATCH" | "DELIVER" | OrderStatus
  /** Whose job it is. Others allowed by `canTransition` may still do it. */
  who: UserRole | "RIDER" | "CUSTOMER"
}

/** Who finishes each kind of order. Delivery is split: dispatched first, then delivered by the rider. */
const FINISHED_BY: Record<Exclude<FulfillmentType, "DELIVERY">, UserRole> = { PICKUP: "CASHIER", DINE_IN: "WAITER" }

/** What an order waits for, and from whom. Null once it is over. */
export function nextStep(order: { status: OrderStatus; fulfillment: FulfillmentType; dispatchedAt: unknown }): NextStep | null {
  switch (order.status) {
    case "AWAITING_PAYMENT":
      return { action: "PAY", who: "CUSTOMER" }
    case "NEW":
      return { action: "CONFIRMED", who: "CASHIER" }
    case "CONFIRMED":
      return { action: "PREPARING", who: "KITCHEN" }
    case "PREPARING":
      return { action: "READY", who: "KITCHEN" }
    case "READY":
      if (order.fulfillment !== "DELIVERY") return { action: "COMPLETED", who: FINISHED_BY[order.fulfillment] }
      return order.dispatchedAt ? { action: "DELIVER", who: "RIDER" } : { action: "DISPATCH", who: "DISPATCHER" }
    default:
      return null
  }
}

/** Timestamp column stamped when an order enters `status`. */
export const STATUS_TIMESTAMP: Partial<Record<OrderStatus, "confirmedAt" | "preparingAt" | "readyAt" | "completedAt" | "cancelledAt">> = {
  CONFIRMED: "confirmedAt",
  PREPARING: "preparingAt",
  READY: "readyAt",
  COMPLETED: "completedAt",
  CANCELLED: "cancelledAt",
}

/**
 * The rider's "Delivered" button on /r/[token] has no user account: the link's
 * token is the credential, and it may only close a READY order.
 */
export function canRiderComplete(from: OrderStatus, to: OrderStatus): boolean {
  return from === "READY" && to === "COMPLETED"
}
