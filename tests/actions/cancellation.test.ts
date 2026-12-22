/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest"

const s = vi.hoisted(() => ({
  order: { status: "PREPARING", placedAt: new Date() as Date | null, fulfillment: "PICKUP" },
  payment: "PAID",
  refundShiftId: null as string | null,
  request: null as any,
  history: [] as any[],
  audit: [] as any[],
  notified: [] as string[],
}))

vi.mock("@/lib/whatsapp/order-updates", () => ({
  notifyOrderLater: vi.fn((_id: string, kind: string) => void s.notified.push(kind)),
  updateForStatus: (to: string) => to.toLowerCase(),
}))
vi.mock("@/lib/rate-limit", () => ({ RateLimitError: class extends Error {}, assertRateLimit: vi.fn(async () => {}) }))
vi.mock("@/generated/prisma/client", () => {
  class PrismaClientKnownRequestError extends Error {
    code = "P2002"
  }
  return { Prisma: { PrismaClientKnownRequestError } }
})
vi.mock("@/lib/db", async () => {
  const { Prisma } = (await import("@/generated/prisma/client")) as any
  const tx = {
    cancellationRequest: {
      create: async ({ data }: any) => {
        if (s.request?.openKey === data.openKey) throw new Prisma.PrismaClientKnownRequestError("dup")
        s.request = { id: "r1", status: "PENDING", ...data }
        return { id: "r1" }
      },
      updateMany: async ({ where, data }: any) => {
        if (s.request?.status !== where.status) return { count: 0 }
        Object.assign(s.request, data)
        return { count: 1 }
      },
    },
    order: {
      updateMany: async ({ where, data }: any) => {
        if (s.order.status !== where.status) return { count: 0 }
        Object.assign(s.order, data)
        return { count: 1 }
      },
    },
    $queryRaw: async () => [{ id: "s1" }],
    payment: {
      findUnique: async () => ({ method: "CASH", shiftId: "s1" }),
      updateMany: async ({ where, data }: any) => {
        if (s.payment !== where.status) return { count: 0 }
        s.payment = data.status
        s.refundShiftId = data.refundShiftId
        return { count: 1 }
      },
    },
    orderStatusHistory: { create: async ({ data }: any) => void s.history.push(data) },
    auditLog: { create: async ({ data }: any) => void s.audit.push(data) },
  }
  return {
    db: {
      $transaction: async (cb: any) => cb(tx),
      order: { findUnique: async () => s.order },
      cancellationRequest: {
        findUnique: async () => s.request && { ...s.request, order: { status: s.order.status, payment: { status: s.payment } } },
      },
    },
  }
})

import { decideCancellation, requestCancellation } from "@/lib/pos/cancellation"

const cashier = { kind: "staff", userId: "c1", role: "CASHIER", name: "Aline" } as const
const manager = { user: { id: "m1", role: "MANAGER" as const, name: "Eric" } }
const ask = (reason = "Wrong burger") => requestCancellation(cashier, { orderId: "o1", reason })
const decide = (over: object = {}, session: any = manager) => decideCancellation(session, { requestId: "r1", approve: true, ...over })

beforeEach(() => {
  s.order = { status: "PREPARING", placedAt: new Date(), fulfillment: "PICKUP" }
  s.payment = "PAID"
  s.request = null
  s.history = []
  s.audit = []
  s.notified = []
})

describe("asking", () => {
  it("records the request and leaves the order and the money alone", async () => {
    expect(await ask()).toEqual({ success: true, data: { id: "r1" } })
    expect(s.order.status).toBe("PREPARING")
    expect(s.payment).toBe("PAID")
    expect(s.request).toMatchObject({ requestedById: "c1", requestedByName: "Aline", reason: "Wrong burger" })
    expect(s.history).toEqual([expect.objectContaining({ event: "CANCEL_REQUESTED", actorId: "c1" })])
  })

  it("needs a reason and allows one open request per order", async () => {
    expect(await ask("  ")).toMatchObject({ error: "REASON_REQUIRED" })
    await ask()
    expect(await ask()).toMatchObject({ error: "CANCEL_ALREADY_REQUESTED" })
  })

  it("refuses the kitchen, an unplaced order, a cancelled one, and a waiter's non-table order", async () => {
    expect(await requestCancellation({ ...cashier, role: "KITCHEN" }, { orderId: "o1", reason: "abc" })).toMatchObject({ error: "FORBIDDEN" })
    expect(await requestCancellation({ ...cashier, role: "WAITER" }, { orderId: "o1", reason: "abc" })).toMatchObject({ error: "FORBIDDEN" })
    s.order.status = "CANCELLED"
    expect(await ask()).toMatchObject({ error: "INVALID_TRANSITION" })
    s.order.placedAt = null
    expect(await ask()).toMatchObject({ error: "NOT_FOUND" })
  })
})

describe("deciding", () => {
  it("is not for cashiers", async () => {
    await ask()
    expect(await decide({}, { user: { id: "c1", role: "CASHIER" } })).toMatchObject({ error: "FORBIDDEN" })
    expect(s.order.status).toBe("PREPARING")
  })

  it("approves: cancels, audits, tells the guest, and keeps the payment PAID until money is returned", async () => {
    await ask()
    expect(await decide()).toEqual({ success: true, data: { status: "APPROVED" } })
    expect(s.order).toMatchObject({ status: "CANCELLED", cancelReason: "Wrong burger" })
    expect(s.payment).toBe("PAID")
    expect(s.request).toMatchObject({ status: "APPROVED", decidedById: "m1", openKey: null })
    expect(s.audit).toEqual([expect.objectContaining({ action: "order.cancel.approve", actorName: "Eric", before: { status: "PREPARING", payment: "PAID" } })])
    expect(s.notified).toEqual(["cancelled"])
  })

  it("reverses a completed order with its refund, without messaging the guest", async () => {
    s.order.status = "COMPLETED"
    await ask()
    await decide({ refunded: true })
    expect(s.order.status).toBe("CANCELLED")
    expect(s.payment).toBe("REFUNDED")
    expect(s.refundShiftId).toBe("s1")
    expect(s.history.map((h) => h.event)).toEqual(["CANCEL_REQUESTED", "STATUS", "PAYMENT_REFUNDED"])
    expect(s.notified).toEqual([])
  })

  it("rejects: nothing changes, and staff can ask again", async () => {
    await ask()
    expect(await decide({ approve: false, refunded: true })).toEqual({ success: true, data: { status: "REJECTED" } })
    expect(s.order.status).toBe("PREPARING")
    expect(s.payment).toBe("PAID")
    expect(await ask()).toMatchObject({ success: true })
  })

  it("decides once", async () => {
    await ask()
    await decide()
    expect(await decide()).toMatchObject({ error: "STALE_STATE" })
    expect(s.audit).toHaveLength(1)
  })
})
