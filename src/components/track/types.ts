import type { FulfillmentType, OrderStatus, PaymentAttemptStatus, PaymentMethod, PaymentStatus } from "@/generated/prisma/client"

/** Customer-safe order view. Never carries phone numbers or addresses. */
export type TrackedOrder = {
  number: number
  status: OrderStatus
  fulfillment: FulfillmentType
  firstName: string
  createdAt: string
  updatedAt: string
  /** Delivery only: the rider left with the order. */
  dispatchedAt: string | null
  /** First name only — never a phone number. */
  riderFirstName: string | null
  /** Dine-in: the table label. */
  tableLabel: string | null
  /** Staff have seen it. False while AWAITING_PAYMENT, and for one cancelled unpaid. */
  placed: boolean
  subtotal: number
  deliveryFee: number
  total: number
  payment: {
    method: PaymentMethod
    status: PaymentStatus
    /** MoMo receipt number once paid (financialTransactionId or cashier entry). */
    reference: string | null
    /** Latest MoMo PIN prompt, if one was sent. The payer number is never exposed. */
    attempt: { status: PaymentAttemptStatus; reason: string | null; createdAt: string } | null
    /** The guest said they paid to the merchant code; `denied` = staff looked and didn't find it. */
    claim: { denied: boolean } | null
  } | null
  items: {
    id: string
    name: string
    quantity: number
    lineTotal: number
    note: string | null
    modifiers: string[]
  }[]
}
