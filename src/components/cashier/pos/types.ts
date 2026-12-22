import type { FulfillmentType, OrderStatus, PaymentAttemptStatus, PaymentMethod, PaymentStatus } from "@/generated/prisma/client"

export type ReceiptItem = {
  id: string
  name: string
  quantity: number
  unitPrice: number
  lineTotal: number
  modifiers: string[]
  note: string | null
}

/** What is printed: the order as stored, never the client's numbers. */
export type PosReceipt = {
  number: number
  /** Given by the database when the order was placed. */
  invoiceNumber: number | null
  placedAt: string
  fulfillment: FulfillmentType
  customerName: string
  customerPhone: string | null
  deliveryAddress: string | null
  /** Dine-in table label, null otherwise. */
  tableLabel: string | null
  /** Who took the money, else who rang it up; null for a web order nobody has touched, or a paired till. */
  cashierName: string | null
  note: string | null
  items: ReceiptItem[]
  subtotal: number
  deliveryFee: number
  total: number
  /** Cash handed over; null when it wasn't recorded. */
  tendered: number | null
}

/** A rung-up ticket as the POS follows it: waiting for MoMo, then placed. */
export type PosResult = {
  orderId: string
  token: string
  number: number
  status: OrderStatus
  fulfillment: FulfillmentType
  total: number
  payment: { method: PaymentMethod; status: PaymentStatus; reference: string | null }
  /** Latest MoMo prompt (payer number not exposed). */
  attempt: { status: PaymentAttemptStatus; reason: string | null; createdAt: string } | null
  /** Set once the order reached the kitchen. */
  receipt: PosReceipt | null
  /** Cash handed back, when the cashier took cash. */
  change: number | null
}
