import * as z from "zod"

import { i18n } from "@/components/internationalization/config"
import { sanitizeInput, sanitizeMultiline } from "@/lib/sanitization"

export const LookupSchema = z.object({ phone: z.string().trim().max(20), locale: z.enum(i18n.locales) })

export const SuggestSchema = z.string().max(60)

const text = (max: number) => z.string().trim().max(max, "TOO_LONG").transform((v) => sanitizeMultiline(v) || null)

/** The phone is the customer's identity, so it isn't editable here. */
export const CustomerSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().max(60, "NAME_INVALID").transform((v) => sanitizeInput(v)),
  email: z.union([z.literal(""), z.email("EMAIL_INVALID").max(120, "TOO_LONG")]).transform((v) => v || null),
  comments: text(280),
  preferences: text(280),
})
export type CustomerInput = z.input<typeof CustomerSchema>
