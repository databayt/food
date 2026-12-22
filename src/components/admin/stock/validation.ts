import * as z from "zod"

import { francs } from "../validation"

const id = z.string().min(1, "VALIDATION").max(40)
const text = (max: number) => z.string().trim().max(max, "TOO_LONG").default("")

/** In the item's own unit. Three decimals, like the database. */
const amount = z.number({ error: "STOCK_QUANTITY_INVALID" }).min(0, "STOCK_QUANTITY_INVALID").max(1_000_000_000, "STOCK_QUANTITY_INVALID")
const positive = amount.gt(0, "STOCK_QUANTITY_INVALID").refine((n) => n >= 0.001, "STOCK_QUANTITY_INVALID")

export const UNITS = ["G", "ML", "PIECE"] as const
export const CATEGORIES = ["INGREDIENT", "RAW_MATERIAL", "FINISHED", "PACKAGING", "CONSUMABLE"] as const
export const EVENTS = ["CONFIRMED", "PREPARING", "COMPLETED"] as const
/** What a person can record on one item. Purchases have their own form, sales are automatic. */
export const MANUAL_KINDS = ["COUNT", "WASTE", "EXPIRED", "TRANSFER", "SUPPLIER_RETURN"] as const

export const StockItemSchema = z
  .object({
    name: z.string().trim().min(1, "NAME_REQUIRED").max(80, "TOO_LONG"),
    sku: text(40),
    category: z.enum(CATEGORIES),
    unit: z.enum(UNITS),
    minStock: amount.nullable(),
    maxStock: amount.nullable(),
    reorderAt: amount.nullable(),
    /** Francs per unit (per gram, not per kilo). */
    avgCost: z.number({ error: "PRICE_INVALID" }).min(0, "PRICE_INVALID").max(10_000_000, "PRICE_INVALID").nullable(),
    supplierId: z.string().max(40).default(""),
    location: text(80),
    /** First count, only when the item is created. Null = count it later. */
    opening: amount.nullable().default(null),
  })
  .refine((v) => v.maxStock === null || Math.max(v.minStock ?? 0, v.reorderAt ?? 0) <= v.maxStock, { message: "STOCK_LEVELS_INVALID", path: ["maxStock"] })

export const MoveSchema = z
  .object({
    key: z.uuid(),
    stockItemId: id,
    kind: z.enum(MANUAL_KINDS),
    quantity: amount,
    /** TRANSFER only: true = it came in from the other place. */
    incoming: z.boolean().default(false),
    reason: text(200),
  })
  .superRefine((v, ctx) => {
    if (v.kind !== "COUNT" && v.quantity < 0.001) ctx.addIssue({ code: "custom", path: ["quantity"], message: "STOCK_QUANTITY_INVALID" })
    if (v.kind !== "COUNT" && v.kind !== "EXPIRED" && v.reason.length < 3) ctx.addIssue({ code: "custom", path: ["reason"], message: "REASON_REQUIRED" })
  })

export const ReceiveSchema = z.object({
  key: z.uuid(),
  supplierId: z.string().max(40).default(""),
  reference: text(80),
  lines: z
    .array(
      z.object({
        stockItemId: id,
        quantity: positive,
        /** Francs for the whole line; empty = not known. */
        paid: z.union([z.literal("").transform(() => null), francs]),
        expiresOn: z.union([z.literal("").transform(() => null), z.iso.date("DATE_INVALID")]),
      })
    )
    .min(1, "STOCK_LINES_REQUIRED")
    .max(60),
})

export const RecipeSchema = z.object({
  target: z.union([z.object({ menuItemId: id }), z.object({ modifierOptionId: id })]),
  lines: z
    .array(z.object({ stockItemId: id, quantity: positive }))
    .max(40)
    .refine((lines) => new Set(lines.map((l) => l.stockItemId)).size === lines.length, "STOCK_DUPLICATE"),
})
export type RecipeTarget = z.infer<typeof RecipeSchema>["target"]

export const StockRulesSchema = z.object({ deductAt: z.enum(EVENTS).nullable(), autoHide: z.boolean() })

export const SupplierSchema = z.object({
  name: z.string().trim().min(1, "NAME_REQUIRED").max(80, "TOO_LONG"),
  phone: text(20),
  note: text(200),
  isActive: z.boolean(),
})
