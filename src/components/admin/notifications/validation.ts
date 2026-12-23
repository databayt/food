import * as z from "zod"

import { i18n } from "@/components/internationalization/config"
import { TOPICS } from "@/lib/notifications/topics"
import { normalizeRwandaPhone } from "@/lib/order/phone"

export const AlertsSchema = z
  .object({
    phone: z.string().trim().max(20).refine((v) => v === "" || !!normalizeRwandaPhone(v), "PHONE_INVALID"),
    locale: z.enum(i18n.locales),
    topics: z.array(z.enum(TOPICS)).max(TOPICS.length),
    amounts: z.boolean(),
  })
  .refine((v) => v.topics.length === 0 || v.phone !== "", { message: "PHONE_REQUIRED", path: ["phone"] })

export const ReportHourSchema = z.number().int().min(0).max(23)
