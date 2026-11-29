import * as z from "zod"

import { normalizeRwandaPhone } from "@/lib/order/phone"

export const RiderSchema = z.object({
  name: z.string().trim().min(2, "NAME_REQUIRED").max(60, "TOO_LONG"),
  /** Typed locally (078…) or +250…; stored as E.164. */
  phone: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const normalized = normalizeRwandaPhone(v)
      if (!normalized) ctx.addIssue({ code: "custom", message: "PHONE_INVALID" })
      return normalized ?? v
    }),
  active: z.boolean(),
})
