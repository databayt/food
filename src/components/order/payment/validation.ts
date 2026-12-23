import * as z from "zod"

import { TRACKING_TOKEN_PATTERN } from "@/lib/order/token"
import { sanitizeInput } from "@/lib/sanitization"

/** Guest asks for a MoMo prompt. No phone = use the number from checkout. */
export const StartMomoSchema = z.object({
  token: z.string().regex(TRACKING_TOKEN_PATTERN),
  phone: z.string().trim().max(20, "MOMO_NUMBER_INVALID").optional(),
})

/** Guest says they sent the money to the merchant code. */
export const ClaimPaymentSchema = z.object({
  token: z.string().regex(TRACKING_TOKEN_PATTERN),
  reference: z.string().max(60, "TOO_LONG").optional().transform((v) => (v ? sanitizeInput(v) || null : null)),
})

/** Guest switches an order still waiting for its MoMo PIN to cash. */
export const PayCashSchema = z.object({
  token: z.string().regex(TRACKING_TOKEN_PATTERN),
})
