import * as z from "zod"

import { francs, slug, sortOrder, translationsSchema } from "../validation"

/** "HH:mm" to minutes of the day; empty = no limit. */
const time = z
  .string()
  .regex(/^(?:([01]\d|2[0-3]):[0-5]\d)?$/, "HOURS_INVALID")
  .default("")
  .transform((v) => (v ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) : null))

export const ItemSchema = z.object({
  slug,
  categoryId: z.string().min(1, "VALIDATION").max(40),
  price: francs,
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https:\/\/\S+$/.test(v) || /^\/[\w\-./]+$/.test(v), "URL_INVALID"),
  sortOrder,
  isAvailable: z.boolean(),
  isNew: z.boolean(),
  /** Kigali wall time, "YYYY-MM-DDTHH:mm"; empty = not paused. */
  pausedUntil: z
    .union([z.literal(""), z.iso.datetime({ local: true, precision: -1, error: "DATE_INVALID" })])
    .default("")
    .transform((v) => (v ? new Date(`${v}:00+02:00`) : null)),
  availableFrom: time,
  availableTo: time,
  availableDays: z.array(z.number().int().min(0).max(6)).max(7).default([]).transform((d) => (new Set(d).size === 7 ? [] : [...new Set(d)].sort())),
  ignoreStock: z.boolean().default(false),
  groupIds: z.array(z.string().min(1).max(40)).max(10),
  translations: translationsSchema(true),
}).refine((v) => (v.availableFrom === null) === (v.availableTo === null) && (v.availableFrom === null || v.availableFrom !== v.availableTo), { message: "HOURS_INVALID", path: ["availableFrom"] })

export type ItemInput = z.input<typeof ItemSchema>
