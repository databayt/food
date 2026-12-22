import { beforeEach, describe, expect, it, vi } from "vitest"

import { MENU, SETTINGS } from "../helpers/menu-fixtures"

// ---- mocks ---------------------------------------------------------------
const state = vi.hoisted(() => ({
  committed: [] as Array<[string, unknown]>,
  failOrderCreate: false as false | "unique" | "boom",
  existingByKey: new Map<string, { number: number; publicToken: string }>(),
  settings: null as Record<string, unknown> | null,
  menu: [] as unknown[],
  rateLimited: false,
  /** MTN Request-to-Pay configured (sandbox). */
  momo: false,
  /** Name on the row the upsert finds; null = the phone is new. */
  storedName: null as string | null,
  /** The customer row already stored for the phone, if any. */
  knownCustomer: null as { name: string } | null,
  /** Tables the QR codes point at (code → row). */
  tables: new Map<string, { id: string; code: string; label: string; active: boolean }>(),
}))

vi.mock("@/lib/momo/config", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/momo/config")>()
  return {
    ...real,
    getMomoConfig: () =>
      state.momo
        ? { baseUrl: "x", targetEnv: "mtnrwanda", subscriptionKey: "s", apiUser: "u", apiKey: "k", callbackUrl: null, currency: "RWF" }
        : null,
  }
})

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }))

vi.mock("@/components/order/payment/prompt", () => ({
  sendMomoPrompt: vi.fn(async () => ({ ok: true, attemptId: "att-1" })),
}))

vi.mock("@/generated/prisma/client", () => {
  class PrismaClientKnownRequestError extends Error {
    code: string
    meta?: unknown
    constructor(message: string, { code, meta }: { code: string; meta?: unknown }) {
      super(message)
      this.code = code
      this.meta = meta
    }
  }
  return { Prisma: { PrismaClientKnownRequestError } }
})

vi.mock("@/lib/rate-limit", () => {
  class RateLimitError extends Error {
    constructor(public retryAfter: number) {
      super("RATE_LIMITED")
    }
  }
  return {
    RateLimitError,
    getClientId: vi.fn(async () => "127.0.0.1"),
    assertRateLimit: vi.fn(async () => {
      if (state.rateLimited) throw new RateLimitError(30)
    }),
  }
})

vi.mock("@/lib/db", async () => {
  const { Prisma } = await import("@/generated/prisma/client")
  let seq = 1000
  const db = {
    restaurant: { findUnique: vi.fn(async () => state.settings) },
    menuItem: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        (state.menu as Array<{ id: string }>).filter((i) => where.id.in.includes(i.id))
      ),
    },
    customer: { findUnique: vi.fn(async () => state.knownCustomer) },
    table: {
      findFirst: vi.fn(async ({ where }: { where: { code: string; active: boolean } }) => {
        const t = state.tables.get(where.code)
        return t && t.active === where.active ? { id: t.id, code: t.code, label: t.label } : null
      }),
    },
    order: {
      findUnique: vi.fn(async ({ where }: { where: { idempotencyKey: string } }) => state.existingByKey.get(where.idempotencyKey) ?? null),
    },
    // Fake interactive transaction: writes are staged and only "commit" if
    // the callback resolves — a throw anywhere leaves nothing behind.
    $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
      const staged: Array<[string, unknown]> = []
      const tx = {
        customer: {
          upsert: vi.fn(async (args: unknown) => {
            staged.push(["customer.upsert", args])
            return { id: "cust-1", name: state.storedName ?? (args as { create: { name: string } }).create.name }
          }),
          updateMany: vi.fn(async (args: unknown) => {
            staged.push(["customer.rename", args])
            return { count: 1 }
          }),
        },
        order: {
          create: vi.fn(async (args: { data: { idempotencyKey: string; publicToken: string } }) => {
            if (state.failOrderCreate === "boom") throw new Error("connection reset")
            if (state.failOrderCreate === "unique") {
              // Another request committed the same key between fast path and insert.
              state.existingByKey.set(args.data.idempotencyKey, { number: 1500, publicToken: "winner-token-aaaaaaaaaa" })
              throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "test", meta: { target: ["idempotencyKey"] } })
            }
            staged.push(["order.create", args])
            seq += 1
            const data = args.data as unknown as { status: string }
            return { id: `ord-${seq}`, number: seq, publicToken: args.data.publicToken, status: data.status, payment: { id: `pay-${seq}` } }
          }),
        },
      }
      const result = await cb(tx)
      state.committed.push(...staged)
      return result
    }),
  }
  return { db }
})

import { createOrder } from "@/components/order/checkout/actions"
import { sendMomoPrompt } from "@/components/order/payment/prompt"
import { revalidateTag } from "next/cache"
import { db } from "@/lib/db"
import { assertRateLimit } from "@/lib/rate-limit"

// ---- helpers ---------------------------------------------------------------
const KEY = "5b0c3a7e-8d2f-4a61-9f3c-2e7b1d4c9a10"

function input(overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: KEY,
    locale: "en",
    name: "Aline Uwase",
    phone: "078 123 4567",
    fulfillment: "PICKUP",
    address: "",
    paymentMethod: "CASH",
    note: "",
    lines: [{ itemId: "i-classic", optionIds: ["o-cheese"], quantity: 2, note: "no onions" }],
    ...overrides,
  }
}

type CreateArgs = {
  data: {
    subtotal: number
    deliveryFee: number
    total: number
    customerPhone: string
    deliveryAddress: string | null
    deliveryLat: number | null
    deliveryLng: number | null
    deliveryAccuracy: number | null
    items: { create: Array<{ unitPrice: number; lineTotal: number; names: Record<string, string>; modifiers: { create: Array<{ price: number }> } }> }
    payment: { create: { method: string; status: string; amount: number } }
    history: { create: { to: string } }
  }
}

function committedOrder(): CreateArgs["data"] {
  const entry = state.committed.find(([k]) => k === "order.create")
  if (!entry) throw new Error("no order committed")
  return (entry[1] as CreateArgs).data
}

beforeEach(() => {
  vi.clearAllMocks()
  state.committed = []
  state.failOrderCreate = false
  state.existingByKey = new Map()
  state.settings = { ...SETTINGS }
  state.menu = structuredClone(MENU)
  state.rateLimited = false
  state.momo = false
  state.knownCustomer = null
  state.storedName = null
  state.tables = new Map([
    ["abcdefgh23", { id: "t-4", code: "abcdefgh23", label: "4", active: true }],
    ["inactive23", { id: "t-9", code: "inactive23", label: "9", active: false }],
  ])
})

// ---- tests -----------------------------------------------------------------
describe("createOrder — server-side totals", () => {
  it("prices every line from the database", async () => {
    const res = await createOrder(input())
    expect(res).toMatchObject({ success: true, data: { number: 1001 } })
    const order = committedOrder()
    // (3000 + 500 cheese) × 2
    expect(order.subtotal).toBe(7000)
    expect(order.deliveryFee).toBe(0)
    expect(order.total).toBe(7000)
    expect(order.items.create[0]).toMatchObject({ unitPrice: 3000, lineTotal: 7000 })
    expect(order.items.create[0]!.modifiers.create[0]!.price).toBe(500)
  })

  it("ignores manipulated client prices and totals", async () => {
    const res = await createOrder(
      input({
        total: 1,
        subtotal: 1,
        lines: [{ itemId: "i-classic", optionIds: ["o-cheese"], quantity: 2, note: "", price: 1, unitPrice: 1, lineTotal: 1 }],
      })
    )
    expect(res.success).toBe(true)
    expect(committedOrder().total).toBe(7000)
  })

  it("adds the delivery fee only for delivery", async () => {
    await createOrder(input({ fulfillment: "DELIVERY", address: "KG 11 Ave, near the market" }))
    const order = committedOrder()
    expect(order.deliveryFee).toBe(1000)
    expect(order.total).toBe(8000)
    expect(order.deliveryAddress).toBe("KG 11 Ave, near the market")
  })

  it("stores a shared delivery pin with its rounded accuracy", async () => {
    const res = await createOrder(
      input({ fulfillment: "DELIVERY", address: "KG 11 Ave, near the market", location: { lat: -1.9441, lng: 30.0619, accuracy: 24.6 } })
    )
    expect(res.success).toBe(true)
    expect(committedOrder()).toMatchObject({ deliveryLat: -1.9441, deliveryLng: 30.0619, deliveryAccuracy: 25 })
  })

  it("delivers without a pin — the address alone is enough", async () => {
    await createOrder(input({ fulfillment: "DELIVERY", address: "KG 11 Ave, near the market" }))
    expect(committedOrder()).toMatchObject({ deliveryLat: null, deliveryLng: null, deliveryAccuracy: null })
  })

  it("never stores a pin on a pickup order", async () => {
    await createOrder(input({ fulfillment: "PICKUP", location: { lat: -1.9441, lng: 30.0619, accuracy: 10 } }))
    expect(committedOrder()).toMatchObject({ deliveryLat: null, deliveryLng: null, deliveryAccuracy: null })
  })

  it("snapshots localized names for every locale", async () => {
    await createOrder(input())
    expect(committedOrder().items.create[0]!.names).toEqual({
      en: "Classic Beef Burger",
      rw: "Classic Beef Burger", // falls back to English
      ar: "Classic Beef Burger (ar)",
    })
  })

  it("stores the phone in E.164", async () => {
    await createOrder(input())
    expect(committedOrder().customerPhone).toBe("+250781234567")
  })
})

describe("createOrder — optional name", () => {
  const customerName = () => ((state.committed.find(([k]) => k === "order.create")![1] as { data: { customerName: string } }).data.customerName)

  it("accepts an empty name and labels the guest by the phone's last 4 digits", async () => {
    expect((await createOrder(input({ name: "" }))).success).toBe(true)
    expect(customerName()).toBe("Guest ··4567")
  })

  it("accepts a missing name", async () => {
    const rest: Record<string, unknown> = input()
    delete rest.name
    expect((await createOrder(rest)).success).toBe(true)
  })

  it("keeps the name already known for that phone", async () => {
    state.knownCustomer = { name: "Aline Uwase" }
    await createOrder(input({ name: "" }))
    expect(customerName()).toBe("Aline Uwase")
  })

  it("never renames a customer staff already know, whoever types their number", async () => {
    state.storedName = "Aline Uwase"
    await createOrder(input({ name: "Someone Else" }))
    const [, upsert] = state.committed.find(([k]) => k === "customer.upsert")!
    expect((upsert as { update: object }).update).toEqual({ lastOrderAt: expect.any(Date) })
    expect(state.committed.some(([k]) => k === "customer.rename")).toBe(false)
    expect(customerName()).toBe("Someone Else") // the order keeps what was typed
  })

  it.each(["", "Guest ··4567"])("fills in a name for someone stored as %j", async (stored) => {
    state.storedName = stored
    await createOrder(input({ name: "Aline Uwase" }))
    expect(state.committed.find(([k]) => k === "customer.rename")![1]).toEqual({ where: { id: "cust-1", name: stored }, data: { name: "Aline Uwase" } })
  })

  it("still rejects a one-letter name", async () => {
    expect(await createOrder(input({ name: "A" }))).toMatchObject({ success: false, errors: { name: "NAME_INVALID" } })
  })
})

describe("createOrder — rejections", () => {
  it("rejects an unavailable item", async () => {
    const res = await createOrder(input({ lines: [{ itemId: "i-soldout", optionIds: [], quantity: 1, note: "" }] }))
    expect(res).toMatchObject({ success: false, error: "ITEM_UNAVAILABLE", details: { itemIds: ["i-soldout"] } })
    expect(db.$transaction).not.toHaveBeenCalled()
    // The guest saw a stale (cached) menu: it expires, so the refresh shows Sold out.
    expect(revalidateTag).toHaveBeenCalledWith("menu", { expire: 0 })
  })

  it("rejects archived and unknown items", async () => {
    const res = await createOrder(
      input({
        lines: [
          { itemId: "i-archived", optionIds: [], quantity: 1, note: "" },
          { itemId: "i-missing", optionIds: [], quantity: 1, note: "" },
        ],
      })
    )
    expect(res).toMatchObject({ success: false, error: "ITEM_UNAVAILABLE" })
  })

  it.each([
    ["an option from another item", ["o-fanta"]],
    ["a sold-out option", ["o-fries"]],
    ["a duplicated option", ["o-cheese", "o-cheese"]],
    ["too many options (max 2)", ["o-cheese", "o-sauce", "o-fries"]],
    ["an unknown option", ["o-nope"]],
  ])("rejects %s", async (_label, optionIds) => {
    const res = await createOrder(input({ lines: [{ itemId: "i-classic", optionIds, quantity: 1, note: "" }] }))
    expect(res).toMatchObject({ success: false, error: "INVALID_MODIFIER" })
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it("rejects a missing required choice (min 1)", async () => {
    const res = await createOrder(input({ lines: [{ itemId: "i-drink", optionIds: [], quantity: 1, note: "" }] }))
    expect(res).toMatchObject({ success: false, error: "INVALID_MODIFIER" })
  })

  it("rejects an empty cart", async () => {
    const res = await createOrder(input({ lines: [] }))
    expect(res).toMatchObject({ success: false, error: "EMPTY_CART" })
  })

  it("rejects delivery without an address", async () => {
    const res = await createOrder(input({ fulfillment: "DELIVERY", address: "" }))
    expect(res).toMatchObject({ success: false, error: "VALIDATION", errors: { address: "ADDRESS_REQUIRED" } })
  })

  it("accepts pickup without an address and never stores one", async () => {
    const res = await createOrder(input({ fulfillment: "PICKUP", address: "should be dropped" }))
    expect(res.success).toBe(true)
    expect(committedOrder().deliveryAddress).toBeNull()
  })

  it.each([
    ["latitude out of range", { lat: 91, lng: 30, accuracy: 10 }],
    ["longitude out of range", { lat: -1.9, lng: 181, accuracy: 10 }],
    ["a pin without a longitude", { lat: -1.9, accuracy: 10 }],
    ["text coordinates", { lat: "-1.9", lng: "30.06", accuracy: 10 }],
  ])("rejects a delivery pin with %s", async (_label, location) => {
    const res = await createOrder(input({ fulfillment: "DELIVERY", address: "KG 11 Ave, near the market", location }))
    expect(res).toMatchObject({ success: false, error: "VALIDATION" })
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it("rejects an invalid phone number", async () => {
    const res = await createOrder(input({ phone: "12345" }))
    expect(res).toMatchObject({ success: false, errors: { phone: "PHONE_INVALID" } })
  })

  it("rejects when the restaurant is closed", async () => {
    state.settings = { ...SETTINGS, isOpen: false }
    expect(await createOrder(input())).toMatchObject({ success: false, error: "RESTAURANT_CLOSED" })
  })

  it("rejects a disabled fulfillment type or payment method", async () => {
    state.settings = { ...SETTINGS, deliveryEnabled: false, momoEnabled: false }
    expect(await createOrder(input({ fulfillment: "DELIVERY", address: "Somewhere 12" }))).toMatchObject({
      error: "FULFILLMENT_DISABLED",
    })
    expect(await createOrder(input({ paymentMethod: "MOMO" }))).toMatchObject({ error: "PAYMENT_METHOD_DISABLED" })
  })

  it("rejects quantities outside 1–20", async () => {
    const res = await createOrder(input({ lines: [{ itemId: "i-classic", optionIds: [], quantity: 21, note: "" }] }))
    expect(res).toMatchObject({ success: false, error: "VALIDATION" })
  })

  it("returns RATE_LIMITED when over budget", async () => {
    state.rateLimited = true
    expect(await createOrder(input())).toMatchObject({ success: false, error: "RATE_LIMITED" })
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it("limits per IP (loose) and per normalized phone (tight)", async () => {
    await createOrder(input())
    expect(assertRateLimit).toHaveBeenCalledWith("order", "127.0.0.1")
    expect(assertRateLimit).toHaveBeenCalledWith("order-phone", "+250781234567")
  })
})

describe("createOrder — idempotency", () => {
  it("returns the existing order for a repeated key without writing", async () => {
    const first = await createOrder(input())
    expect(first.success).toBe(true)
    if (!first.success) return
    state.existingByKey.set(KEY, { number: first.data.number, publicToken: first.data.token })

    vi.mocked(assertRateLimit).mockClear()
    state.rateLimited = true // a retry of an existing order never burns budget
    const second = await createOrder(input())
    expect(second).toEqual(first)
    expect(assertRateLimit).not.toHaveBeenCalled()
    expect(db.$transaction).toHaveBeenCalledTimes(1)
    expect(state.committed.filter(([k]) => k === "order.create")).toHaveLength(1)
  })

  it("resolves a race on the unique key to the winner's order", async () => {
    state.failOrderCreate = "unique"
    const res = await createOrder(input())
    expect(res).toEqual({ success: true, data: { number: 1500, token: "winner-token-aaaaaaaaaa" } })
    expect(state.committed).toHaveLength(0)
  })
})

describe("createOrder — atomicity", () => {
  it("creates customer, order, item snapshots, modifiers, payment and history in ONE transaction", async () => {
    await createOrder(input({ paymentMethod: "MOMO" }))
    expect(db.$transaction).toHaveBeenCalledTimes(1)
    expect(state.committed.map(([k]) => k)).toEqual(["customer.upsert", "order.create"])
    const order = committedOrder()
    expect(order.items.create).toHaveLength(1)
    expect(order.payment.create).toEqual({ method: "MOMO", status: "PENDING", amount: 7000 })
    expect(order.history.create).toMatchObject({ to: "NEW" })
  })

  it("leaves nothing behind when the transaction fails", async () => {
    state.failOrderCreate = "boom"
    const res = await createOrder(input())
    expect(res).toMatchObject({ success: false, error: "GENERIC" })
    expect(state.committed).toEqual([])
  })
})

describe("createOrder — MoMo pay-then-place", () => {
  const momoOrder = () => committedOrder() as unknown as { status: string; placedAt: Date | null; payment: { create: Record<string, unknown> } }

  it("writes the order unplaced and sends the PIN prompt to the checkout phone", async () => {
    state.momo = true
    const res = await createOrder(input({ paymentMethod: "MOMO" }))
    expect(res).toMatchObject({ success: true, data: { awaitingPayment: true } })
    const number = res.success ? res.data.number : 0
    expect(momoOrder()).toMatchObject({ status: "AWAITING_PAYMENT", placedAt: null })
    expect(sendMomoPrompt).toHaveBeenCalledTimes(1)
    expect(vi.mocked(sendMomoPrompt).mock.calls[0]![1]).toEqual({ paymentId: `pay-${number}`, orderNumber: number, amount: 7000, payer: "+250781234567" })
  })

  it("pays from another number when one is given", async () => {
    state.momo = true
    await createOrder(input({ paymentMethod: "MOMO", phone: "073 123 4567", momoPhone: "079 555 0000" }))
    expect(vi.mocked(sendMomoPrompt).mock.calls[0]![1]).toMatchObject({ payer: "+250795550000" })
  })

  it("rejects a non-MTN payer before writing anything, asking for an MTN number to pay from", async () => {
    state.momo = true
    const res = await createOrder(input({ paymentMethod: "MOMO", phone: "073 123 4567" }))
    expect(res).toMatchObject({ success: false, error: "MOMO_NUMBER_INVALID", errors: { momoPhone: "MOMO_NUMBER_INVALID" } })
    expect(db.$transaction).not.toHaveBeenCalled()
    expect(sendMomoPrompt).not.toHaveBeenCalled()
  })

  it("flags the other-number field when that is the bad one", async () => {
    state.momo = true
    const res = await createOrder(input({ paymentMethod: "MOMO", momoPhone: "0731234567" }))
    expect(res).toMatchObject({ success: false, errors: { momoPhone: "MOMO_NUMBER_INVALID" } })
  })

  it("never sends a second prompt for a repeated submit", async () => {
    state.momo = true
    const first = await createOrder(input({ paymentMethod: "MOMO" }))
    if (!first.success) throw new Error("first submit failed")
    state.existingByKey.set(KEY, { number: first.data.number, publicToken: first.data.token, status: "AWAITING_PAYMENT" } as never)
    const second = await createOrder(input({ paymentMethod: "MOMO" }))
    expect(second).toEqual(first)
    expect(sendMomoPrompt).toHaveBeenCalledTimes(1)
  })

  it("keeps cash orders placed at once, with no prompt", async () => {
    state.momo = true
    const res = await createOrder(input({ paymentMethod: "CASH" }))
    expect(res.success && res.data.awaitingPayment).toBeFalsy()
    expect(momoOrder().status).toBe("NEW")
    expect(momoOrder().placedAt).toBeInstanceOf(Date)
    expect(sendMomoPrompt).not.toHaveBeenCalled()
  })

  it("falls back to the manual merchant code without the MTN keys", async () => {
    const res = await createOrder(input({ paymentMethod: "MOMO" }))
    expect(res.success && res.data.awaitingPayment).toBeFalsy()
    expect(momoOrder().status).toBe("NEW")
    expect(sendMomoPrompt).not.toHaveBeenCalled()
  })
})

describe("createOrder — dine-in by table QR", () => {
  const dineIn = (over: Record<string, unknown> = {}) => input({ fulfillment: "DINE_IN", tableCode: "abcdefgh23", ...over })

  it("resolves the table by code and snapshots its label", async () => {
    const res = await createOrder(dineIn())
    expect(res.success).toBe(true)
    const order = committedOrder() as unknown as { fulfillment: string; tableId: string; tableLabel: string; deliveryFee: number; deliveryAddress: string | null; status: string; total: number }
    expect(order).toMatchObject({ fulfillment: "DINE_IN", tableId: "t-4", tableLabel: "4", deliveryFee: 0, deliveryAddress: null, status: "NEW", total: 7000 })
  })

  it("cash dine-in waits for the cashier even when pickup and delivery are switched off", async () => {
    state.settings = { ...SETTINGS, pickupEnabled: false, deliveryEnabled: false }
    const res = await createOrder(dineIn({ paymentMethod: "CASH" }))
    expect(res.success).toBe(true)
    expect((committedOrder() as unknown as { status: string }).status).toBe("NEW")
  })

  it("takes MoMo push-to-pay like any order", async () => {
    state.momo = true
    const res = await createOrder(dineIn({ paymentMethod: "MOMO" }))
    expect(res.success && res.data.awaitingPayment).toBe(true)
    expect(sendMomoPrompt).toHaveBeenCalledTimes(1)
  })

  it("rejects an unknown, malformed or switched-off table", async () => {
    for (const tableCode of ["zzzzzzzzzz", "inactive23", "x"]) {
      const res = await createOrder(dineIn({ tableCode }))
      expect(res).toMatchObject({ success: false, error: "TABLE_UNAVAILABLE" })
    }
    expect(state.committed).toHaveLength(0)
  })

  it("requires a code for DINE_IN", async () => {
    const res = await createOrder(dineIn({ tableCode: undefined }))
    expect(res).toMatchObject({ success: false, errors: { tableCode: "TABLE_REQUIRED" } })
  })

  it("ignores a table code on a pickup order", async () => {
    await createOrder(input({ tableCode: "abcdefgh23" }))
    expect(committedOrder()).not.toMatchObject({ tableId: "t-4" })
  })
})
