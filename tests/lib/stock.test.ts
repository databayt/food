import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }))
vi.mock("next/server", () => ({ connection: vi.fn() }))
vi.mock("@/lib/db", () => ({ db: {} }))

import { applyAvailability } from "@/components/order/menu/queries"
import { hoursLabel, offReason } from "@/lib/menu/availability"
import { alertsFor, lotsLeft, portions, shortItems, shownQuantity, type AlertInput, type RecipeNeed } from "@/lib/stock/rules"
import { ItemSchema } from "@/components/admin/menu/validation"
import { MoveSchema, ReceiveSchema, RecipeSchema, StockItemSchema } from "@/components/admin/stock/validation"

/** Kigali wall time on Wednesday 23 December 2026. */
const at = (time: string, day = 23) => new Date(`2026-12-${day}T${time}:00+02:00`)

describe("when a menu item is sold", () => {
  const item = { isAvailable: true }
  it("keeps the four reasons apart, the person's switch first", () => {
    expect(offReason(item, at("12:00"))).toBeNull()
    expect(offReason({ ...item, isAvailable: false }, at("12:00"), true)).toBe("OFF")
    expect(offReason({ ...item, pausedUntil: at("13:00") }, at("12:00"), true)).toBe("PAUSED")
    expect(offReason({ ...item, pausedUntil: at("13:00").getTime() }, at("13:00"))).toBeNull()
    expect(offReason(item, at("12:00"), true)).toBe("OUT_OF_STOCK")
  })

  it("follows Kigali hours and days", () => {
    const lunch = { ...item, availableFrom: 11 * 60, availableTo: 15 * 60, availableDays: [3] }
    expect(offReason(lunch, at("10:59"))).toBe("SCHEDULED")
    expect(offReason(lunch, at("11:00"))).toBeNull()
    expect(offReason(lunch, at("15:00"))).toBe("SCHEDULED")
    expect(offReason(lunch, at("12:00", 24))).toBe("SCHEDULED")
    expect(hoursLabel(lunch)).toBe("11:00–15:00")
  })

  it("counts the hours after midnight as the evening before", () => {
    const late = { ...item, availableFrom: 20 * 60, availableTo: 2 * 60, availableDays: [3] }
    expect(offReason(late, at("23:30"))).toBeNull()
    expect(offReason(late, at("01:30", 24))).toBeNull()
    expect(offReason(late, at("01:30"))).toBe("SCHEDULED")
    expect(offReason(late, at("02:00", 24))).toBe("SCHEDULED")
  })
})

describe("the menu with today's stock", () => {
  const rules = { isAvailable: true, ignoreStock: false }
  const item = (id: string, extra = {}) =>
    ({ id, name: id, isAvailable: true, modifierGroups: [{ id: "g", minSelect: 1, maxSelect: 1, options: [{ id: "cola", isAvailable: true }, { id: "fanta", isAvailable: true }] }], rules: { ...rules, ...extra } }) as never
  const view = (short: { items?: string[]; options?: string[] }, extra = {}) =>
    applyAvailability({ categories: [{ id: "c", slug: "c", name: "c", items: [item("burger", extra)] }] }, { items: new Set(short.items), options: new Set(short.options) }, at("12:00")).categories[0]!.items[0]!

  it("sells out an item or an option, and an item with no required choice left", () => {
    expect(view({}).isAvailable).toBe(true)
    expect(view({ items: ["burger"] }).isAvailable).toBe(false)
    const cola = view({ options: ["cola"] })
    expect([cola.isAvailable, cola.modifierGroups[0]!.options.map((o) => o.isAvailable)]).toEqual([true, [false, true]])
    expect(view({ options: ["cola", "fanta"] }).isAvailable).toBe(false)
  })

  it("lets an item be sold anyway, and never sends its rules to the browser", () => {
    const v = view({ items: ["burger"], options: ["cola", "fanta"] }, { ignoreStock: true })
    expect(v.isAvailable).toBe(true)
    expect(v).not.toHaveProperty("rules")
  })
})

describe("recipes", () => {
  const need = (menuItemId: string | null, modifierOptionId: string | null, quantity: number, free: number): RecipeNeed => ({ menuItemId, modifierOptionId, stockItemId: "cheese", quantity, free })
  const line = (menuItemId: string, quantity: number, optionIds: string[] = [], ignoreStock = false) => ({ menuItemId, quantity, optionIds, ignoreStock })

  it("adds up everything in the order that uses the same ingredient", () => {
    const recipes = [need("burger", null, 20, 100), need(null, "extra", 30, 100)]
    expect(shortItems([line("burger", 5)], recipes)).toEqual([])
    expect(shortItems([line("burger", 6)], recipes)).toEqual(["burger"])
    expect(shortItems([line("burger", 2, ["extra"])], recipes)).toEqual([])
    expect(shortItems([line("burger", 2, ["extra"]), line("burger", 1)], recipes)).toEqual(["burger"])
    expect(shortItems([line("burger", 9, [], true)], recipes)).toEqual([])
    expect(shortItems([line("water", 50)], recipes)).toEqual([])
  })

  it("is exact with fractions", () => {
    expect(shortItems([line("a", 3)], [need("a", null, 0.1, 0.3)])).toEqual([])
    expect(portions([{ quantity: 0.1, free: 0.3 }])).toBe(3)
  })

  it("counts portions by the scarcest ingredient", () => {
    expect(portions([{ quantity: 150, free: 1000 }, { quantity: 1, free: 4 }])).toBe(4)
    expect(portions([{ quantity: 1, free: -2 }])).toBe(0)
    expect(portions([])).toBeNull()
  })

  it("shows grams as kilos from 1,000", () => {
    expect([shownQuantity(999, "G"), shownQuantity(-1500, "G"), shownQuantity(2000, "ML"), shownQuantity(2000, "PIECE")]).toEqual([
      { value: 999, unit: "G" },
      { value: -1.5, unit: "KG" },
      { value: 2, unit: "L" },
      { value: 2000, unit: "PIECE" },
    ])
  })
})

describe("stock alerts", () => {
  const base: AlertInput = { counted: true, quantity: 50, minStock: 5, reorderAt: 10, lots: [], lastCount: null, usedToday: 0, usedBefore: 0, daysBefore: 0 }
  const alerts = (patch: Partial<AlertInput>) => alertsFor({ ...base, ...patch }, "2026-12-23")

  it("goes from reorder to minimum to out", () => {
    expect([50, 10, 5, 0].map((quantity) => alerts({ quantity }))).toEqual([[], ["LOW"], ["BELOW_MIN"], ["OUT"]])
    expect(alerts({ quantity: -1 })).toEqual(["OUT", "MISMATCH"])
    expect(alerts({ counted: false, quantity: 0 })).toEqual([])
  })

  it("looks at the deliveries that are probably still there", () => {
    const lots = [{ quantity: 30, expiresOn: "2027-01-30" }, { quantity: 40, expiresOn: "2026-12-20" }]
    expect(lotsLeft(50, lots)).toEqual([{ quantity: 30, expiresOn: "2027-01-30" }, { quantity: 20, expiresOn: "2026-12-20" }])
    expect(alerts({ lots })).toEqual(["EXPIRED"])
    expect(alerts({ lots, quantity: 30 })).toEqual([])
    expect(alerts({ lots: [{ quantity: 50, expiresOn: "2026-12-26" }] })).toEqual(["EXPIRING"])
    expect(alerts({ lots: [{ quantity: 50, expiresOn: "2026-12-27" }] })).toEqual([])
  })

  it("flags a count that is off and a day unlike the others, but not without enough days to compare", () => {
    expect(alerts({ lastCount: { difference: -11, expected: 100 } })).toEqual(["MISMATCH"])
    expect(alerts({ lastCount: { difference: -10, expected: 100 } })).toEqual([])
    expect(alerts({ usedToday: 21, usedBefore: 100, daysBefore: 10 })).toEqual(["UNUSUAL"])
    expect(alerts({ usedToday: 20, usedBefore: 100, daysBefore: 10 })).toEqual([])
    expect(alerts({ usedToday: 99, usedBefore: 4, daysBefore: 4 })).toEqual([])
  })
})

describe("stock forms", () => {
  const key = crypto.randomUUID()
  const message = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues[0]?.message
  it("wants an amount, and a reason for what a person takes out", () => {
    const move = { key, stockItemId: "s", kind: "WASTE", quantity: 2, reason: "Dropped" }
    expect(MoveSchema.safeParse(move).success).toBe(true)
    expect(message(MoveSchema.safeParse({ ...move, reason: "" }))).toBe("REASON_REQUIRED")
    for (const quantity of [0, -1, Number.NaN]) expect(message(MoveSchema.safeParse({ ...move, quantity }))).toBe("STOCK_QUANTITY_INVALID")
    expect(MoveSchema.safeParse({ ...move, kind: "COUNT", quantity: 0, reason: "" }).success).toBe(true)
    // Sales are the system's to record.
    expect(MoveSchema.safeParse({ ...move, kind: "SALE" }).success).toBe(false)
  })

  it("takes a delivery with or without price and expiry", () => {
    const line = { stockItemId: "s", quantity: 5, paid: "", expiresOn: "" }
    expect(ReceiveSchema.parse({ key, lines: [line] }).lines[0]).toMatchObject({ paid: null, expiresOn: null })
    expect(message(ReceiveSchema.safeParse({ key, lines: [{ ...line, expiresOn: "2026-02-31" }] }))).toBe("DATE_INVALID")
    expect(message(ReceiveSchema.safeParse({ key, lines: [] }))).toBe("STOCK_LINES_REQUIRED")
  })

  it("lists an ingredient once and keeps the maximum on top", () => {
    const l = { stockItemId: "s", quantity: 1 }
    expect(message(RecipeSchema.safeParse({ target: { menuItemId: "m" }, lines: [l, l] }))).toBe("STOCK_DUPLICATE")
    const item = { name: "Bun", category: "INGREDIENT", unit: "PIECE", minStock: 5, maxStock: 4, reorderAt: null, avgCost: null }
    expect(message(StockItemSchema.safeParse(item))).toBe("STOCK_LEVELS_INVALID")
  })

  it("reads menu hours, and refuses half of them", () => {
    const item = { slug: "x-item", categoryId: "c", price: "1000", imageUrl: "", isAvailable: true, isNew: false, groupIds: [], translations: { en: { name: "X", description: "" }, rw: { name: "X", description: "" }, ar: { name: "X", description: "" } } }
    const parsed = ItemSchema.parse({ ...item, availableFrom: "11:00", availableTo: "15:30", availableDays: [5, 1, 1], pausedUntil: "2026-12-24T09:00" })
    expect(parsed).toMatchObject({ availableFrom: 660, availableTo: 930, availableDays: [1, 5] })
    expect(parsed.pausedUntil?.toISOString()).toBe("2026-12-24T07:00:00.000Z")
    expect(ItemSchema.parse({ ...item, availableDays: [0, 1, 2, 3, 4, 5, 6] }).availableDays).toEqual([])
    expect(message(ItemSchema.safeParse({ ...item, availableFrom: "11:00" }))).toBe("HOURS_INVALID")
  })
})
