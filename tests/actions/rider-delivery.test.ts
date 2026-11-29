import { beforeEach, describe, expect, it, vi } from "vitest"

const TOKEN = "AAAAAAAAAAAAAAAAAAAAAA"

const state = vi.hoisted(() => ({
  order: null as null | Record<string, unknown>,
  paymentCash: true,
  completed: null as null | Record<string, unknown>,
  history: [] as Array<Record<string, unknown>>,
  paid: false,
  notified: [] as string[],
}))

vi.mock("@/lib/db", () => {
  const tx = {
    order: {
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        if (!state.order || state.order.riderToken !== where.riderToken || state.order.status !== where.status) return { count: 0 }
        state.completed = data
        state.order.riderToken = null
        return { count: 1 }
      }),
    },
    payment: {
      updateMany: vi.fn(async () => {
        if (!state.paymentCash) return { count: 0 }
        state.paid = true
        return { count: 1 }
      }),
    },
    orderStatusHistory: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => void state.history.push(data)) },
  }
  return {
    db: {
      order: { findUnique: vi.fn(async ({ where }: { where: { riderToken: string } }) => (state.order?.riderToken === where.riderToken ? state.order : null)) },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  }
})
vi.mock("@/lib/whatsapp/order-updates", () => ({ notifyOrderLater: (id: string) => void state.notified.push(id) }))

import { completeDelivery, getRiderJob } from "@/lib/riders/delivery"

beforeEach(() => {
  Object.assign(state, {
    order: { id: "o1", number: 1042, status: "READY", riderId: "r1", riderToken: TOKEN, dispatchedAt: new Date(), customerName: "Aline Uwase", deliveryAddress: "KG 11", deliveryLat: -1.9, deliveryLng: 30, note: null, total: 8000, payment: { status: "PENDING", method: "CASH" }, items: [] },
    paymentCash: true,
    completed: null,
    history: [],
    paid: false,
    notified: [],
  })
})

describe("rider link", () => {
  it("shows the job to the token holder, with first name only", async () => {
    const job = await getRiderJob(TOKEN, "en")
    expect(job).toMatchObject({ number: 1042, firstName: "Aline", collectCash: true })
    expect(JSON.stringify(job)).not.toContain("Uwase")
  })

  it("shows nothing for a malformed or unknown token", async () => {
    expect(await getRiderJob("short", "en")).toBeNull()
    expect(await getRiderJob("BBBBBBBBBBBBBBBBBBBBBB", "en")).toBeNull()
  })

  it("collects nothing when MoMo already paid", async () => {
    ;(state.order!.payment as { status: string; method: string }) = { status: "PAID", method: "MOMO" }
    expect((await getRiderJob(TOKEN, "en"))?.collectCash).toBe(false)
  })

  it("completes READY → COMPLETED, marks cash paid, kills the token, tells the guest", async () => {
    expect(await completeDelivery(TOKEN)).toEqual({ success: true, data: null })
    expect(state.completed).toMatchObject({ status: "COMPLETED", riderToken: null })
    expect(state.paid).toBe(true)
    expect(state.history[0]).toMatchObject({ from: "READY", to: "COMPLETED", riderId: "r1" })
    expect(state.notified).toEqual(["o1"])
  })

  it("cannot be replayed once used", async () => {
    await completeDelivery(TOKEN)
    expect(await completeDelivery(TOKEN)).toMatchObject({ success: false, error: "NOT_FOUND" })
  })

  it("refuses an order that is not READY or was never dispatched", async () => {
    state.order!.status = "PREPARING"
    expect(await completeDelivery(TOKEN)).toMatchObject({ success: false, error: "INVALID_TRANSITION" })
    state.order!.status = "READY"
    state.order!.dispatchedAt = null
    expect(await completeDelivery(TOKEN)).toMatchObject({ success: false, error: "NOT_FOUND" })
  })
})
