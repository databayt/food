import type { FulfillmentType, OrderStatus, PaymentMethod, PaymentStatus } from "@/generated/prisma/client"

export type QueueItem = {
  id: string
  name: string
  quantity: number
  modifiers: string[]
  note: string | null
}

/** Cashier view of an order — includes contact details (cashier/admin only). */
export type CashierOrder = {
  id: string
  number: number
  status: OrderStatus
  fulfillment: FulfillmentType
  createdAt: string
  /** When it reached the staff screens — the clock the queue runs on. */
  placedAt: string
  /** Empty for a counter walk-in. */
  customerName: string
  /** Null for a counter walk-in who gave no phone. */
  customerPhone: string | null
  deliveryAddress: string | null
  deliveryLat: number | null
  deliveryLng: number | null
  deliveryAccuracy: number | null
  /** Delivery only: when the rider left (the order stays READY until delivered). */
  dispatchedAt: string | null
  /** Dine-in: the table the guest ordered from. */
  tableLabel?: string | null
  /** Delivery: who carries it (set when dispatched through the rider list). */
  riderName?: string | null
  /** The status before this one, and who moved it (a name, or a till's). */
  previous?: OrderStatus | null
  lastBy?: string | null
  note: string | null
  total: number
  cancelReason: string | null
  /** A cancellation waiting for an owner, admin or manager. */
  cancelRequest?: { id: string; reason: string; by: string } | null
  /** `provider` set = confirmed by MTN itself (no cashier step); `reference` is the receipt. */
  payment: { method: PaymentMethod; status: PaymentStatus; reference: string | null; provider: string | null } | null
  /** The guest says they paid to the merchant code; staff have not answered yet. */
  claim?: { reference: string | null } | null
  items: QueueItem[]
}

/** Kitchen view — deliberately without phone, address, payment or totals. */
export type KitchenOrder = {
  id: string
  number: number
  status: OrderStatus
  fulfillment: FulfillmentType
  createdAt: string
  placedAt: string
  note: string | null
  items: QueueItem[]
}

/** An active rider the cashier can hand a delivery to. */
export type RiderOption = { id: string; name: string }
