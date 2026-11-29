import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  rider: { id: "r1", name: "Jean Claude", phone: "+250781111111" } as null | { id: string; name: string; phone: string },
  orderStatus: "READY",
  dispatched: false,
  fulfillment: "DELIVERY",
  update: null as null | Record<string, unknown>,
  history: [] as Array<Record<string, unknown>>,
  sent: [] as Array<Record<string, unknown>>,
  sendOk: true,
  notified: [] as string[],
}))

vi.mock("@/lib/db", () => {
  const tx = {
    order: {
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        if (where.status !== state.orderStatus || where.fulfillment !== state.fulfillment || state.dispatched) return { count: 0 }
        state.dispatched = true
        state.update = data
        return { count: 1 }
      }),
    },
    orderStatusHistory: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => void state.history.push(data)) },
  }
  return {
    db: {
      rider: { findFirst: vi.fn(async () => state.rider) },
      order: { findUnique: vi.fn(async () => ({ id: "o1" })) },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  }
})
vi.mock("@/components/cashier/queries", () => ({
  getCashierOrder: vi.fn(async () => ({
    id: "o1",
    number: 1042,
    status: "READY",
    fulfillment: "DELIVERY",
    customerName: "Aline",
    customerPhone: "+250782222222",
    deliveryAddress: "KG 11 Ave",
    deliveryLat: -1.94,
    deliveryLng: 30.06,
    deliveryAccuracy: null,
    note: null,
    total: 8000,
    payment: { method: "CASH", status: "PENDING", reference: null, provider: null },
    items: [{ id: "a", name: "Burger", quantity: 2, modifiers: [], note: null }],
  })),
}))
vi.mock("@/lib/whatsapp/outbox", () => ({
  sendWhatsApp: vi.fn(async (input: Record<string, unknown>) => {
    state.sent.push(input)
    return { ok: state.sendOk, fallbackUrl: "https://wa.me/250781111111?text=x" }
  }),
}))
vi.mock("@/lib/whatsapp/order-updates", () => ({ notifyOrderLater: (id: string) => void state.notified.push(id) }))

import { dispatchToRider } from "@/lib/riders/dispatch"

const run = (over: Partial<Parameters<typeof dispatchToRider>[0]> = {}) =>
  dispatchToRider({ orderId: "o1", riderId: "r1", expectedStatus: "READY", actorId: "u1", lang: "en", ...over })

beforeEach(() => {
  Object.assign(state, {
    rider: { id: "r1", name: "Jean Claude", phone: "+250781111111" },
    orderStatus: "READY",
    dispatched: false,
    fulfillment: "DELIVERY",
    update: null,
    history: [],
    sent: [],
    sendOk: true,
    notified: [],
  })
})

describe("dispatchToRider", () => {
  it("sets the rider, a fresh token and dispatchedAt, then messages the rider with link and pin", async () => {
    const res = await run()
    expect(res).toMatchObject({ success: true, data: { riderName: "Jean Claude", sent: true } })
    expect(state.update).toMatchObject({ riderId: "r1" })
    expect(String(state.update?.riderToken)).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(state.update?.dispatchedAt).toBeInstanceOf(Date)
    expect(state.history[0]).toMatchObject({ event: "DISPATCHED", riderId: "r1", actorId: "u1" })
    expect(state.sent[0]).toMatchObject({ phone: "+250781111111", kind: "rider", orderId: "o1", location: { lat: -1.94, lng: 30.06 } })
    expect(String(state.sent[0].text)).toContain(`/en/r/${state.update?.riderToken}`)
    expect(state.notified).toEqual(["o1"])
  })

  it("hands back a wa.me fallback when Evolution can't send, but the order stays dispatched", async () => {
    state.sendOk = false
    const res = await run()
    expect(res).toMatchObject({ success: true, data: { sent: false, fallbackUrl: "https://wa.me/250781111111?text=x" } })
    expect(state.dispatched).toBe(true)
  })

  it("is STALE_STATE when someone else dispatched first", async () => {
    state.dispatched = true
    expect(await run()).toMatchObject({ success: false, error: "STALE_STATE" })
    expect(state.sent).toHaveLength(0)
  })

  it("rejects a stale expected status, an unknown rider and a non-delivery order", async () => {
    expect(await run({ expectedStatus: "PREPARING" })).toMatchObject({ success: false, error: "INVALID_TRANSITION" })
    state.rider = null
    expect(await run()).toMatchObject({ success: false, error: "NOT_FOUND" })
    state.rider = { id: "r1", name: "J", phone: "+250781111111" }
    state.fulfillment = "PICKUP"
    expect(await run()).toMatchObject({ success: false, error: "STALE_STATE" })
  })
})
