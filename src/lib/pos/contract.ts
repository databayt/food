/**
 * The desktop POS ↔ server contract (`/api/pos/*`). Pure zod + types: no
 * server-only imports, so the desktop app can import this file as is.
 * Documented in ./README.md — keep the two in step.
 *
 * Every response is an ActionResponse:
 *   { success: true, data } | { success: false, error: CODE, errors?, details? }
 * Money is whole francs (RWF). Ids are opaque strings. Timestamps are ISO 8601.
 */
import * as z from "zod"

export const LOCALES = ["en", "rw", "ar"] as const
export const Locale = z.enum(LOCALES)
export type PosLocale = z.infer<typeof Locale>

const Francs = z.number().int().min(0).max(10_000_000)

// ---- envelope ------------------------------------------------------------

export type ApiFailure = {
  success: false
  error: string
  errors?: Record<string, string>
  details?: Record<string, unknown>
}
export type ApiResponse<T> = { success: true; data: T } | ApiFailure

/** Zod schema of a response carrying `data`. */
export function apiResponse<T extends z.ZodType>(data: T) {
  return z.union([
    z.object({ success: z.literal(true), data }),
    z.object({
      success: z.literal(false),
      error: z.string(),
      errors: z.record(z.string(), z.string()).optional(),
      details: z.record(z.string(), z.unknown()).optional(),
    }),
  ])
}

// ---- POST /api/pos/pair --------------------------------------------------

export const PairRequestSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "PAIRING_CODE_INVALID"),
  name: z.string().trim().min(1, "NAME_REQUIRED").max(60, "TOO_LONG"),
})
export type PairRequest = z.infer<typeof PairRequestSchema>

export const PairDataSchema = z.object({
  /** Shown once. Send it as `Authorization: Bearer <token>` on every other call. */
  token: z.string(),
  device: z.object({ id: z.string(), name: z.string() }),
  restaurant: z.object({ name: z.string() }),
})
export type PairData = z.infer<typeof PairDataSchema>

// ---- GET /api/pos/menu ---------------------------------------------------

export const MenuOptionSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  imageUrl: z.string().nullable(),
  price: z.number(),
  isAvailable: z.boolean(),
})
export const MenuModifierGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  minSelect: z.number(),
  maxSelect: z.number(),
  options: z.array(MenuOptionSchema),
})
export const MenuItemSchema = z.object({
  id: z.string(),
  slug: z.string(),
  /** Category slug. */
  category: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  price: z.number(),
  imageUrl: z.string().nullable(),
  isAvailable: z.boolean(),
  isNew: z.boolean(),
  sortOrder: z.number(),
  modifierGroups: z.array(MenuModifierGroupSchema),
})
export const MenuSchema = z.object({
  categories: z.array(
    z.object({ id: z.string(), slug: z.string(), name: z.string(), items: z.array(MenuItemSchema) })
  ),
})
export type PosMenu = z.infer<typeof MenuSchema>

export const PosSettingsSchema = z.object({
  restaurant: z.object({ name: z.string(), address: z.string().nullable(), phone: z.string().nullable() }),
  cashEnabled: z.boolean(),
  /** The restaurant accepts MoMo AND the MTN API is configured: the app may offer MoMo. */
  momoEnabled: z.boolean(),
  deliveryEnabled: z.boolean(),
  /** Whole francs added to a delivery. */
  deliveryFee: z.number(),
})
export type PosSettings = z.infer<typeof PosSettingsSchema>

export const MenuDataSchema = z.object({
  /** Stable hash of {menu, settings}. Send it back as `If-None-Match: "<version>"` → 304. */
  version: z.string(),
  menu: MenuSchema,
  settings: PosSettingsSchema,
})
export type MenuData = z.infer<typeof MenuDataSchema>

// ---- POST /api/pos/orders ------------------------------------------------

export const CartLineSchema = z.object({
  itemId: z.string().min(1).max(40),
  optionIds: z.array(z.string().min(1).max(40)).max(20).default([]),
  quantity: z.number().int().min(1).max(99),
  note: z.string().max(140).default(""),
})

export const PosOrderRequestSchema = z.object({
  /** One uuid per ticket. A re-send returns the order already stored. */
  idempotencyKey: z.uuid(),
  locale: Locale,
  lines: z.array(CartLineSchema).min(1).max(50),
  fulfillment: z.enum(["PICKUP", "DELIVERY"]),
  name: z.string().max(60).optional(),
  /** Required for DELIVERY and MOMO. */
  phone: z.string().max(20).optional(),
  /** Required (5+ chars) for DELIVERY. */
  address: z.string().max(200).optional(),
  note: z.string().max(280).optional(),
  method: z.enum(["CASH", "MOMO"]),
  /** Cash handed over (francs). Pickup cash is paid + CONFIRMED in this call. */
  tendered: Francs.optional(),
  /** The desktop's own ticket number for an order rung up offline. */
  offlineTicket: z.string().trim().min(1).max(64).optional(),
  /** When the counter sold it (ISO). Decides the 12 h offline grace. */
  createdAtLocal: z.iso.datetime({ offset: true }).optional(),
})
export type PosOrderRequest = z.input<typeof PosOrderRequestSchema>

export const PosResultSchema = z.object({
  orderId: z.string(),
  token: z.string(),
  number: z.number(),
  status: z.enum(["AWAITING_PAYMENT", "NEW", "CONFIRMED", "PREPARING", "READY", "COMPLETED", "CANCELLED"]),
  fulfillment: z.enum(["PICKUP", "DELIVERY"]),
  total: z.number(),
  payment: z.object({
    method: z.enum(["CASH", "MOMO"]),
    status: z.string(),
    reference: z.string().nullable(),
  }),
  /** Latest MoMo prompt (payer number not exposed). */
  attempt: z
    .object({ status: z.string(), reason: z.string().nullable(), createdAt: z.string() })
    .nullable(),
  /** Set once the order reached the kitchen: print this. */
  receipt: z
    .object({
      number: z.number(),
      placedAt: z.string(),
      fulfillment: z.enum(["PICKUP", "DELIVERY"]),
      customerName: z.string(),
      /** Dine-in table label (print "Table N"), null otherwise. */
      tableLabel: z.string().nullable(),
      // Since 2026-12-22; optional so an app talking to an older server still reads the answer.
      invoiceNumber: z.number().nullable().optional(),
      customerPhone: z.string().nullable().optional(),
      deliveryAddress: z.string().nullable().optional(),
      cashierName: z.string().nullable().optional(),
      note: z.string().nullable().optional(),
      tendered: z.number().nullable().optional(),
      items: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          quantity: z.number(),
          lineTotal: z.number(),
          modifiers: z.array(z.string()),
          unitPrice: z.number().optional(),
          note: z.string().nullable().optional(),
        })
      ),
      subtotal: z.number(),
      deliveryFee: z.number(),
      total: z.number(),
    })
    .nullable(),
  /** Cash handed back, when cash was taken. */
  change: z.number().nullable(),
})
export type PosResult = z.infer<typeof PosResultSchema>

// ---- /api/pos/orders/[id]/* ----------------------------------------------

/** POST …/cash */
export const CashRequestSchema = z.object({ tendered: Francs.optional() })
export type CashRequest = z.infer<typeof CashRequestSchema>

/** POST …/momo/resend */
export const ResendRequestSchema = z.object({ phone: z.string().trim().max(20).optional() })
export type ResendRequest = z.infer<typeof ResendRequestSchema>

export const ORDER_STATUSES = ["NEW", "CONFIRMED", "PREPARING", "READY", "COMPLETED", "CANCELLED"] as const
const OrderStatusEnum = z.enum(ORDER_STATUSES)

/** POST …/status */
export const StatusRequestSchema = z.object({
  to: OrderStatusEnum,
  /** The status the app saw: a mismatch answers STALE_STATE. */
  expectedStatus: OrderStatusEnum,
  /** Only kept for `to: "CANCELLED"`. */
  reason: z.string().max(200).optional(),
})
export type StatusRequest = z.infer<typeof StatusRequestSchema>
export const StatusDataSchema = z.object({ status: z.string() })

/** POST …/cancel-request: a till asks, a manager decides in the web app. */
export const CancelRequestBodySchema = z.object({ reason: z.string().min(3).max(200) })
export type CancelRequestBody = z.infer<typeof CancelRequestBodySchema>

// ---- GET /api/pos/queue --------------------------------------------------

export const QueueItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  quantity: z.number(),
  modifiers: z.array(z.string()),
  note: z.string().nullable(),
})
export const QueueOrderSchema = z.object({
  id: z.string(),
  number: z.number(),
  status: z.enum(["AWAITING_PAYMENT", "NEW", "CONFIRMED", "PREPARING", "READY", "COMPLETED", "CANCELLED"]),
  fulfillment: z.enum(["PICKUP", "DELIVERY"]),
  createdAt: z.string(),
  /** The clock the queue runs on. */
  placedAt: z.string(),
  /** Empty for a walk-in. */
  customerName: z.string(),
  customerPhone: z.string().nullable(),
  deliveryAddress: z.string().nullable(),
  deliveryLat: z.number().nullable(),
  deliveryLng: z.number().nullable(),
  deliveryAccuracy: z.number().nullable(),
  /** Delivery: when the rider left (status stays READY). */
  dispatchedAt: z.string().nullable(),
  note: z.string().nullable(),
  total: z.number(),
  cancelReason: z.string().nullable(),
  /** A cancellation waiting for a manager. */
  cancelRequest: z.object({ id: z.string(), reason: z.string(), by: z.string() }).nullable().optional(),
  payment: z
    .object({
      method: z.enum(["CASH", "MOMO"]),
      status: z.string(),
      reference: z.string().nullable(),
      provider: z.string().nullable(),
    })
    .nullable(),
  items: z.array(QueueItemSchema),
})
export type QueueOrder = z.infer<typeof QueueOrderSchema>

// ---- responses by endpoint -----------------------------------------------

export const PairResponseSchema = apiResponse(PairDataSchema)
export const MenuResponseSchema = apiResponse(MenuDataSchema)
export const PosResultResponseSchema = apiResponse(PosResultSchema)
export const NullResponseSchema = apiResponse(z.null())
export const StatusResponseSchema = apiResponse(StatusDataSchema)
export const QueueResponseSchema = apiResponse(z.array(QueueOrderSchema))

/** Error codes the app should treat as final (do not retry the same request). */
export const PERMANENT_ERRORS = ["VALIDATION", "EMPTY_CART", "ITEM_UNAVAILABLE", "INVALID_MODIFIER", "TENDER_SHORT", "NOT_FOUND", "FORBIDDEN", "INVALID_TRANSITION", "STALE_STATE", "ALREADY_PAID"] as const
