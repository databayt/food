import * as z from "zod"

import { i18n } from "@/components/internationalization/config"
import { MAX_LINES, MAX_QUANTITY } from "@/lib/order/pricing"
import { normalizeRwandaPhone } from "@/lib/order/phone"
import { sanitizeInput, sanitizeMultiline } from "@/lib/sanitization"

/**
 * Guest checkout payload. Error messages are CODES mapped by dict.errors.
 * Unknown keys (e.g. a manipulated `price` or `total`) are stripped — the
 * server never reads prices from the client.
 */
export const CartLineInputSchema = z.object({
  itemId: z.string().min(1).max(40),
  optionIds: z.array(z.string().min(1).max(40)).max(20).default([]),
  quantity: z.number().int().min(1, "QUANTITY_INVALID").max(MAX_QUANTITY, "QUANTITY_INVALID"),
  note: z.string().max(140, "TOO_LONG").default("").transform(sanitizeMultiline),
})

/** Optional delivery pin from the browser's geolocation — both coordinates or none. */
export const DeliveryPinSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100_000).transform(Math.round).nullable().default(null),
})

export const CreateOrderSchema = z
  .object({
    idempotencyKey: z.uuid(),
    locale: z.enum(i18n.locales),
    /** Optional: a returning guest pays with a phone number alone. Empty is fine; one letter is not. */
    name: z
      .string()
      .optional()
      .transform((v) => (v ? sanitizeInput(v) : ""))
      .pipe(z.string().max(60, "NAME_INVALID").refine((v) => v === "" || v.length >= 2, "NAME_INVALID")),
    phone: z.string().max(20, "PHONE_INVALID").transform((value, ctx) => {
      const normalized = normalizeRwandaPhone(value)
      if (!normalized) {
        ctx.addIssue({ code: "custom", message: "PHONE_INVALID" })
        return z.NEVER
      }
      return normalized
    }),
    fulfillment: z.enum(["PICKUP", "DELIVERY", "DINE_IN"]),
    /** The table QR's code — required for DINE_IN (the server resolves it), ignored otherwise. */
    tableCode: z.string().trim().toLowerCase().max(20, "TABLE_UNAVAILABLE").optional().transform((v) => v ?? ""),
    address: z.string().max(200, "TOO_LONG").optional().transform((v) => (v ? sanitizeInput(v) : "")),
    location: DeliveryPinSchema.nullable().default(null),
    paymentMethod: z.enum(["CASH", "MOMO"]),
    /** MoMo push-to-pay from another number; empty = the phone above. Checked against MTN rules in the action. */
    momoPhone: z.string().trim().max(20, "MOMO_NUMBER_INVALID").optional().transform((v) => v ?? ""),
    note: z.string().max(280, "TOO_LONG").optional().transform((v) => (v ? sanitizeMultiline(v) : "")),
    lines: z.array(CartLineInputSchema).min(1, "EMPTY_CART").max(MAX_LINES, "TOO_LONG"),
  })
  .superRefine((data, ctx) => {
    if (data.fulfillment === "DELIVERY" && data.address.length < 5) {
      ctx.addIssue({ code: "custom", path: ["address"], message: "ADDRESS_REQUIRED" })
    }
    if (data.fulfillment === "DINE_IN" && !data.tableCode) {
      ctx.addIssue({ code: "custom", path: ["tableCode"], message: "TABLE_REQUIRED" })
    }
  })

export type CreateOrderInput = z.input<typeof CreateOrderSchema>
export type CreateOrderData = z.output<typeof CreateOrderSchema>

/** First error code per field path — the shape ActionResponse.errors carries. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_"
    if (!out[key]) out[key] = /^[A-Z_]+$/.test(issue.message) ? issue.message : "VALIDATION"
  }
  return out
}

/**
 * Client-side mirror of the customer fields, for instant feedback in the
 * checkout form. The server re-validates everything with CreateOrderSchema.
 */
export const CheckoutFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .max(60, "NAME_INVALID")
      .refine((v) => v === "" || v.length >= 2, "NAME_INVALID"),
    phone: z.string().refine((v) => !!normalizeRwandaPhone(v), "PHONE_INVALID"),
    fulfillment: z.enum(["PICKUP", "DELIVERY", "DINE_IN"]),
    address: z.string().max(200, "TOO_LONG"),
    paymentMethod: z.enum(["CASH", "MOMO"]),
    momoPhone: z.string().max(20, "MOMO_NUMBER_INVALID"),
    note: z.string().max(280, "TOO_LONG"),
  })
  .superRefine((data, ctx) => {
    if (data.fulfillment === "DELIVERY" && data.address.trim().length < 5) {
      ctx.addIssue({ code: "custom", path: ["address"], message: "ADDRESS_REQUIRED" })
    }
  })

export type CheckoutFormValues = z.infer<typeof CheckoutFormSchema>
