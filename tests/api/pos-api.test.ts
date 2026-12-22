/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest"

import { MENU, SETTINGS } from "../helpers/menu-fixtures"

// ---- mocks ---------------------------------------------------------------
type DeviceRow = {
  id: string
  restaurantId: string
  name: string
  tokenHash: string
  pairingCode: string | null
  pairingExpiresAt: Date | null
  lastSeenAt: Date | null
  revokedAt: Date | null
}
type StoredOrder = { id: string; number: number; publicToken: string; status: string; payment: { id: string } }

const state = vi.hoisted(() => ({
  devices: [] as unknown[],
  committed: [] as Array<[string, any]>,
  byKey: new Map<string, unknown>(),
  menu: [] as any[],
  settings: null as Record<string, unknown> | null,
  rateLimited: false,
  orderStatus: "CONFIRMED" as string,
  history: [] as any[],
  requests: [] as any[],
  seq: 1000,
  result: null as { change: number | null } | null,
}))

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }))
vi.mock("@/lib/momo/config", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/momo/config")>()), getMomoConfig: () => null }))
vi.mock("@/components/order/payment/prompt", () => ({ sendMomoPrompt: vi.fn() }))
vi.mock("@/components/order/payment/settle", () => ({ refreshPendingAttempts: vi.fn(), refreshRecentPendingAttempts: vi.fn(async () => {}) }))
vi.mock("@/components/cashier/queries", () => ({ getCashierQueue: vi.fn(async () => []) }))
vi.mock("@/lib/whatsapp/order-updates", () => ({ notifyOrderLater: vi.fn(), updateForStatus: vi.fn(() => null) }))
vi.mock("@/components/cashier/pos/queries", () => ({
  // The real one works the change out from what was stored (pos-result.test.ts).
  loadPosResult: vi.fn(async (orderId: string) => {
    const change = null
    state.result = { change }
    return { orderId, change, status: "CONFIRMED" }
  }),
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
    getClientId: vi.fn(async () => "10.0.0.1"),
    assertRateLimit: vi.fn(async () => {
      if (state.rateLimited) throw new RateLimitError(30)
    }),
  }
})

vi.mock("@/lib/db", () => {
  const rows = () => state.devices as DeviceRow[]
  const db = {
    device: {
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => rows().find((d) => d.tokenHash === where.tokenHash) ?? null),
      findFirst: vi.fn(async ({ where }: { where: { pairingCode: string; revokedAt: null; pairingExpiresAt: { gt: Date } } }) => {
        const d = rows().find(
          (r) => r.pairingCode === where.pairingCode && r.revokedAt === null && r.pairingExpiresAt !== null && r.pairingExpiresAt > where.pairingExpiresAt.gt
        )
        return d ? { id: d.id, restaurant: { name: "Charles Burgers" } } : null
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<DeviceRow> }) => {
        Object.assign(rows().find((d) => d.id === where.id)!, data)
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string; pairingCode: string }; data: Partial<DeviceRow> }) => {
        const d = rows().find((r) => r.id === where.id && r.pairingCode === where.pairingCode && r.revokedAt === null)
        if (!d) return { count: 0 }
        Object.assign(d, data)
        return { count: 1 }
      }),
    },
    restaurant: { findUnique: vi.fn(async () => state.settings) },
    menuItem: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => state.menu.filter((i) => where.id.in.includes(i.id))),
    },
    order: {
      findUnique: vi.fn(async ({ where }: { where: { idempotencyKey?: string; id?: string } }) =>
        where.idempotencyKey ? ((state.byKey.get(where.idempotencyKey) as StoredOrder | undefined) ?? null) : { id: where.id, status: state.orderStatus, placedAt: new Date(), fulfillment: "PICKUP" }
      ),
    },
    $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
      const staged: Array<[string, any]> = []
      const tx = {
        customer: { upsert: vi.fn(async () => ({ id: "cust-1", name: "Aline" })) },
        order: {
          create: vi.fn(async (args: { data: { idempotencyKey: string; publicToken: string; status: string } }) => {
            staged.push(["order.create", args])
            state.seq += 1
            const stored = { id: `ord-${state.seq}`, number: state.seq, publicToken: args.data.publicToken, status: args.data.status, payment: { id: `pay-${state.seq}` } }
            state.byKey.set(args.data.idempotencyKey, stored)
            return stored
          }),
          updateMany: vi.fn(async ({ where }: { where: { status: string } }) => ({ count: where.status === state.orderStatus ? 1 : 0 })),
        },
        cancellationRequest: {
          create: vi.fn(async ({ data }: { data: unknown }) => {
            state.requests.push(data)
            return { id: "req-1" }
          }),
        },
        orderStatusHistory: { create: vi.fn(async ({ data }: { data: unknown }) => void state.history.push(data)) },
      }
      const result = await cb(tx)
      state.committed.push(...staged)
      return result
    }),
  }
  return { db }
})

import { POST as pair } from "@/app/api/pos/pair/route"
import { POST as postOrder } from "@/app/api/pos/orders/route"
import { POST as postStatus } from "@/app/api/pos/orders/[id]/status/route"
import { POST as postCancelRequest } from "@/app/api/pos/orders/[id]/cancel-request/route"
import { hashDeviceToken, requireDevice } from "@/lib/pos/device-auth"
import { PairRequestSchema, PosOrderRequestSchema } from "@/lib/pos/contract"
import { PosOrderSchema } from "@/components/cashier/pos/validation"
import { db } from "@/lib/db"

// ---- helpers ---------------------------------------------------------------
const TOKEN = "device-token-for-tests"
const KEY = "5b0c3a7e-8d2f-4a61-9f3c-2e7b1d4c9a10"
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()

async function addDevice(over: Partial<DeviceRow> = {}) {
  const row: DeviceRow = {
    id: "dev-1",
    restaurantId: "default",
    name: "Counter 1",
    tokenHash: await hashDeviceToken(TOKEN),
    pairingCode: null,
    pairingExpiresAt: null,
    lastSeenAt: new Date(),
    revokedAt: null,
    ...over,
  }
  state.devices.push(row)
  return row
}

function req(path: string, body?: unknown, headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` }) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function ticket(over: Record<string, unknown> = {}) {
  return {
    idempotencyKey: KEY,
    locale: "en",
    fulfillment: "PICKUP",
    method: "CASH",
    tendered: 10_000,
    lines: [{ itemId: "i-classic", optionIds: [], quantity: 2, note: "" }],
    ...over,
  }
}

const committed = () => state.committed.find(([k]) => k === "order.create")?.[1].data as any

beforeEach(() => {
  vi.clearAllMocks()
  state.devices = []
  state.committed = []
  state.byKey = new Map()
  state.menu = structuredClone(MENU)
  state.settings = { ...SETTINGS }
  state.rateLimited = false
  state.orderStatus = "CONFIRMED"
  state.history = []
  state.requests = []
  state.result = null
})

// ---- pairing ---------------------------------------------------------------
describe("POST /api/pos/pair", () => {
  const code = "123456"
  const soon = () => new Date(Date.now() + 5 * 60_000)

  it("trades a live code for a token, clears the code, names the device", async () => {
    const row = await addDevice({ tokenHash: "pending:x", pairingCode: code, pairingExpiresAt: soon() })
    const res = await pair(req("/api/pos/pair", { code, name: "  Front desk " }, {}))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toMatchObject({ success: true, data: { device: { id: "dev-1", name: "Front desk" }, restaurant: { name: "Charles Burgers" } } })
    expect(typeof body.data.token).toBe("string")
    // The database keeps only the hash; the code is single-use.
    expect(row.tokenHash).toBe(await hashDeviceToken(body.data.token))
    expect(row.pairingCode).toBeNull()
    const again = await pair(req("/api/pos/pair", { code, name: "x" }, {}))
    expect(await again.json()).toMatchObject({ success: false, error: "PAIRING_CODE_INVALID" })
  })

  it("rejects an expired code", async () => {
    await addDevice({ tokenHash: "pending:x", pairingCode: code, pairingExpiresAt: new Date(Date.now() - 1000) })
    const res = await pair(req("/api/pos/pair", { code, name: "Front desk" }, {}))
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ success: false, error: "PAIRING_CODE_INVALID" })
  })

  it("rejects a revoked device's code", async () => {
    await addDevice({ tokenHash: "pending:x", pairingCode: code, pairingExpiresAt: soon(), revokedAt: new Date() })
    const res = await pair(req("/api/pos/pair", { code, name: "Front desk" }, {}))
    expect(await res.json()).toMatchObject({ success: false, error: "PAIRING_CODE_INVALID" })
  })

  it("validates the body and rate limits by IP", async () => {
    expect((await pair(req("/api/pos/pair", { code: "12", name: "x" }, {}))).status).toBe(422)
    expect(PairRequestSchema.safeParse({ code: "123456", name: "" }).success).toBe(false)
    state.rateLimited = true
    const res = await pair(req("/api/pos/pair", { code, name: "x" }, {}))
    expect(res.status).toBe(429)
    expect(await res.json()).toMatchObject({ error: "RATE_LIMITED" })
  })
})

// ---- bearer auth -------------------------------------------------------------
describe("requireDevice", () => {
  it("401s without a header, with a bad token and for a revoked device", async () => {
    await addDevice()
    for (const headers of [{}, { authorization: "Bearer nope" }, { authorization: TOKEN }] as Record<string, string>[]) {
      const res = (await requireDevice(new Request("http://x/api/pos/menu", { headers }))) as Response
      expect(res).toBeInstanceOf(Response)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ success: false, error: "UNAUTHORIZED" })
    }
    state.devices = []
    await addDevice({ revokedAt: new Date() })
    const revoked = await requireDevice(new Request("http://x", { headers: { authorization: `Bearer ${TOKEN}` } }))
    expect((revoked as Response).status).toBe(401)
  })

  it("returns the device and touches lastSeenAt at most once a minute", async () => {
    await addDevice({ lastSeenAt: new Date(Date.now() - 5 * 60_000) })
    const headers = { authorization: `Bearer ${TOKEN}` }
    expect(await requireDevice(new Request("http://x", { headers }))).toEqual({ id: "dev-1", restaurantId: "default", name: "Counter 1" })
    expect(db.device.update).toHaveBeenCalledTimes(1)
    await requireDevice(new Request("http://x", { headers }))
    expect(db.device.update).toHaveBeenCalledTimes(1)
  })

  it("protects the order routes", async () => {
    const res = await postOrder(req("/api/pos/orders", ticket(), {}))
    expect(res.status).toBe(401)
  })
})

// ---- orders ------------------------------------------------------------------
describe("POST /api/pos/orders", () => {
  beforeEach(async () => {
    await addDevice()
  })

  it("rings up cash pickup: priced from the DB, paid + CONFIRMED, stamped with the device", async () => {
    const res = await postOrder(req("/api/pos/orders", ticket({ offlineTicket: "A-17", createdAtLocal: hoursAgo(1), total: 1 })))
    expect(res.status).toBe(200)
    const data = committed()
    expect(data.total).toBe(6000) // 2 × 3000, the client's `total: 1` is ignored
    expect(data).toMatchObject({ deviceId: "dev-1", offlineTicket: "A-17", status: "CONFIRMED" })
    expect(data.payment.create).toMatchObject({ status: "PAID", method: "CASH", recordedById: null })
    // History has no device column: actorId null, the device name rides in `note`.
    expect(data.history.create).toEqual([
      expect.objectContaining({ actorId: null, note: expect.stringMatching(/^device:Counter 1 · OFFLINE A-17 @ /) }),
      expect.objectContaining({ event: "PAYMENT_PAID", actorId: null }),
    ])
    expect(data.payment.create).toMatchObject({ amount: 6000, tendered: 10000 })
  })

  it("is idempotent: a re-sent offline ticket returns the stored order and writes nothing", async () => {
    const first = await postOrder(req("/api/pos/orders", ticket({ offlineTicket: "A-17", createdAtLocal: hoursAgo(1) })))
    expect(first.status).toBe(200)
    state.committed = []
    const again = await postOrder(req("/api/pos/orders", ticket({ offlineTicket: "A-17", createdAtLocal: hoursAgo(1) })))
    expect(again.status).toBe(200)
    expect(await again.json()).toMatchObject({ success: true })
    expect(state.committed).toHaveLength(0)
  })

  it("an offline cash ticket paid at the counter is recorded even if prices rose meanwhile", async () => {
    const res = await postOrder(req("/api/pos/orders", ticket({ tendered: 5000, offlineTicket: "A-1", createdAtLocal: hoursAgo(2) })))
    expect(res.status).toBe(200)
    expect(committed().payment.create.status).toBe("PAID")
    expect(committed().payment.create).toMatchObject({ amount: 6000, tendered: 5000 })
  })

  it("online, a short tender is refused", async () => {
    const res = await postOrder(req("/api/pos/orders", ticket({ tendered: 5000 })))
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ success: false, error: "TENDER_SHORT" })
  })

  it("an item that sold out while offline is still recorded (≤ 12 h, item exists)", async () => {
    const lines = [{ itemId: "i-soldout", optionIds: [], quantity: 1, note: "" }]
    const res = await postOrder(req("/api/pos/orders", ticket({ lines, tendered: 5000, offlineTicket: "A-2", createdAtLocal: hoursAgo(11) })))
    expect(res.status).toBe(200)
    expect(committed().total).toBe(5000)
    expect(committed().items.create[0]).toMatchObject({ menuItemId: "i-soldout", unitPrice: 5000 })
  })

  it("…but not when the ticket is older than 12 h, online, or the item no longer exists", async () => {
    const sold = [{ itemId: "i-soldout", optionIds: [], quantity: 1, note: "" }]
    const old = await postOrder(req("/api/pos/orders", ticket({ lines: sold, tendered: 5000, offlineTicket: "A-3", createdAtLocal: hoursAgo(13) })))
    expect(await old.json()).toMatchObject({ success: false, error: "ITEM_UNAVAILABLE" })
    const online = await postOrder(req("/api/pos/orders", ticket({ lines: sold, tendered: 5000 })))
    expect(await online.json()).toMatchObject({ success: false, error: "ITEM_UNAVAILABLE" })
    const gone = [{ itemId: "i-deleted", optionIds: [], quantity: 1, note: "" }]
    const missing = await postOrder(req("/api/pos/orders", ticket({ lines: gone, offlineTicket: "A-4", createdAtLocal: hoursAgo(1) })))
    expect(await missing.json()).toMatchObject({ success: false, error: "ITEM_UNAVAILABLE", details: { itemIds: ["i-deleted"] } })
    expect(state.committed).toHaveLength(0)
  })

  it("answers 422 VALIDATION for an empty cart, 400-style garbage and a bad offline stamp", async () => {
    expect(await (await postOrder(req("/api/pos/orders", ticket({ lines: [] })))).json()).toMatchObject({ error: "EMPTY_CART" })
    expect(await (await postOrder(req("/api/pos/orders", ticket({ createdAtLocal: "yesterday", offlineTicket: "x" })))).json()).toMatchObject({ error: "VALIDATION" })
    const garbage = new Request("http://x/api/pos/orders", { method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: "nope" })
    expect((await postOrder(garbage)).status).toBe(422)
  })

  it("the contract schema accepts what the server schema accepts", () => {
    const body = ticket({ name: "Aline", note: "no onions", offlineTicket: "A-9", createdAtLocal: hoursAgo(1) })
    expect(PosOrderRequestSchema.safeParse(body).success).toBe(true)
    expect(PosOrderSchema.safeParse(body).success).toBe(true)
  })
})

// ---- status ------------------------------------------------------------------
describe("POST /api/pos/orders/[id]/status", () => {
  const call = (body: unknown) => postStatus(req("/api/pos/orders/ord-1/status", body), { params: Promise.resolve({ id: "ord-1" }) })
  beforeEach(async () => {
    await addDevice()
  })

  it("moves an order as a cashier and records the device in the history note", async () => {
    const res = await call({ to: "PREPARING", expectedStatus: "CONFIRMED" })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, data: { status: "PREPARING" } })
    expect(state.history).toEqual([{ orderId: "ord-1", from: "CONFIRMED", to: "PREPARING", event: "STATUS", actorId: null, note: "device:Counter 1" }])
  })

  it("can't cancel, only ask for it", async () => {
    const res = await call({ to: "CANCELLED", expectedStatus: "CONFIRMED", reason: "Customer left" })
    expect(res.status).toBe(403)
    expect(state.history).toHaveLength(0)

    const ask = (body: unknown, token = TOKEN) =>
      postCancelRequest(
        new Request("http://t/api/pos/orders/o1/cancel-request", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }),
        { params: Promise.resolve({ id: "o1" }) }
      )
    expect((await ask({ reason: "Customer left" }, "wrong")).status).toBe(401)
    expect((await ask({})).status).toBe(422)
    // The order comes from the URL, never from the body.
    expect((await ask({ reason: "Customer left", orderId: "other" })).status).toBe(200)
    expect(state.requests).toEqual([expect.objectContaining({ orderId: "o1", openKey: "o1", requestedById: null, requestedByName: "device:Counter 1" })])
    expect(state.history[0]).toMatchObject({ event: "CANCEL_REQUESTED", note: "device:Counter 1 · Customer left" })
  })

  it("refuses illegal or stale moves", async () => {
    const illegal = await call({ to: "COMPLETED", expectedStatus: "CONFIRMED" })
    expect(illegal.status).toBe(409)
    expect(await illegal.json()).toMatchObject({ error: "INVALID_TRANSITION" })

    state.orderStatus = "READY"
    const stale = await call({ to: "PREPARING", expectedStatus: "CONFIRMED" })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: "STALE_STATE" })
  })
})
