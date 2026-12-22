import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ order: null as Record<string, unknown> | null }))
vi.mock("@/lib/db", () => ({ db: { order: { findUnique: vi.fn(async () => state.order) } } }))

import { getReprint } from "@/components/cashier/pos/reprint"
import { loadPosResult } from "@/components/cashier/pos/queries"
import { PosResultSchema } from "@/lib/pos/contract"

const names = { en: "Burger", rw: "Burger", ar: "برغر" }
const order = (over: Record<string, unknown> = {}, payment: Record<string, unknown> = {}) => ({
  id: "o1", number: 1042, invoiceNumber: 7, publicToken: "t", status: "CONFIRMED", fulfillment: "PICKUP", customerName: "Aline", customerPhone: "+250781234567",
  deliveryAddress: null, tableLabel: null, note: "No salt", placedAt: new Date(), updatedAt: new Date(), subtotal: 6000, deliveryFee: 0, total: 6000,
  payment: { method: "CASH", status: "PAID", reference: null, tendered: 10000, recordedBy: { name: "Claire" }, attempts: [], ...payment },
  history: [{ actor: { name: "Someone Earlier" } }],
  items: [{ id: "i1", names, quantity: 2, unitPrice: 3000, lineTotal: 6000, note: "Well done", modifiers: [] }],
  ...over,
})

describe("receipts", () => {
  beforeEach(() => void (state.order = order()))

  it("prints what was stored, with the invoice number, who took the money and the change", async () => {
    const r = await loadPosResult("o1", "ar")
    expect(r).toMatchObject({ change: 4000, receipt: { invoiceNumber: 7, cashierName: "Claire", customerPhone: "+250781234567", note: "No salt", tendered: 10000 } })
    expect(r?.receipt?.items[0]).toMatchObject({ name: "برغر", unitPrice: 3000, note: "Well done" })
    expect(PosResultSchema.parse(r).receipt?.invoiceNumber).toBe(7)
  })

  it("says nothing about change when the cash wasn't recorded, and never a negative one", async () => {
    state.order = order({}, { tendered: null })
    expect((await loadPosResult("o1", "en"))?.change).toBeNull()
    state.order = order({}, { tendered: 5000 }) // offline ticket, re-priced later
    expect((await loadPosResult("o1", "en"))?.change).toBe(0)
  })

  it("still reads an answer from a server without the new fields", () => {
    const old = { number: 1, placedAt: "x", fulfillment: "PICKUP", customerName: "", tableLabel: null, items: [], subtotal: 0, deliveryFee: 0, total: 0 }
    expect(PosResultSchema.safeParse({ orderId: "o", token: "t", number: 1, status: "CONFIRMED", fulfillment: "PICKUP", total: 0, payment: { method: "CASH", status: "PAID", reference: null }, attempt: null, change: null, receipt: old }).success).toBe(true)
  })

  it("gives a cancelled order no receipt at the till, but a reprint can show it", async () => {
    state.order = order({ status: "CANCELLED" })
    expect((await loadPosResult("o1", "en"))?.receipt).toBeNull()
    expect((await getReprint("o1", "en", "CASHIER"))?.receipt).not.toBeNull()
  })

  it("lets the counter reprint what its queue shows, and only an approver older ones", async () => {
    const old = new Date(Date.now() - 3 * 86_400_000)
    state.order = order({ status: "COMPLETED", updatedAt: old })
    expect(await getReprint("o1", "en", "CASHIER")).toBeNull()
    expect(await getReprint("o1", "en", "MANAGER")).not.toBeNull()
    state.order = order({ status: "READY", updatedAt: old })
    expect(await getReprint("o1", "en", "CASHIER")).not.toBeNull()
    expect(await getReprint("o1", "en", "KITCHEN")).toBeNull()
  })

  it("has nothing to print before an order is placed", async () => {
    state.order = order({ status: "AWAITING_PAYMENT", placedAt: null, invoiceNumber: null })
    expect(await getReprint("o1", "en", "MANAGER")).toBeNull()
  })
})
