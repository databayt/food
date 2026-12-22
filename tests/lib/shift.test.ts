/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest"

const s = vi.hoisted(() => ({ shift: null as any, moves: [] as any[], audit: [] as any[], payment: null as any, sums: { sales: 0, refunds: 0 } }))

vi.mock("@/lib/rate-limit", () => ({ RateLimitError: class extends Error {}, assertRateLimit: vi.fn(async () => {}) }))
vi.mock("@/generated/prisma/client", () => ({ Prisma: { PrismaClientKnownRequestError: class extends Error { code = "P2002" } } }))
vi.mock("@/lib/db", async () => {
  const { Prisma } = (await import("@/generated/prisma/client")) as any
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray, value: string) => {
      const hit = sql[0]!.includes('"openKey"') ? s.shift?.openKey === value : s.shift?.id === value && s.shift?.status === "OPEN"
      return hit ? [s.shift] : []
    },
    shift: {
      create: async ({ data }: any) => {
        if (s.shift?.openKey === data.openKey) throw new Prisma.PrismaClientKnownRequestError("dup")
        s.shift = { id: "s1", status: "OPEN", ...data }
        return { id: "s1" }
      },
      findUnique: async () => s.shift,
      update: async ({ data }: any) => Object.assign(s.shift, data),
      updateMany: async ({ where, data }: any) => {
        if (s.shift.status !== where.status) return { count: 0 }
        Object.assign(s.shift, data)
        return { count: 1 }
      },
    },
    cashMovement: {
      create: async ({ data }: any) => void s.moves.push(data),
      groupBy: async () => {
        const by: Record<string, number> = {}
        for (const m of s.moves) by[m.kind] = (by[m.kind] ?? 0) + m.amount
        return Object.entries(by).map(([kind, amount]) => ({ kind, _sum: { amount } }))
      },
    },
    payment: {
      aggregate: async ({ where }: any) => ({ _sum: { amount: where.refundShiftId ? s.sums.refunds : s.sums.sales }, _count: 1 }),
      findUnique: async () => s.payment,
      updateMany: async ({ where, data }: any) => {
        if (!s.payment || s.payment.status !== where.status || s.payment.method !== where.method || s.payment.shiftId !== where.shiftId) return { count: 0 }
        Object.assign(s.payment, data)
        return { count: 1 }
      },
    },
    auditLog: { create: async ({ data }: any) => void s.audit.push(data) },
  }
  return { db: { $transaction: async (cb: any) => cb(tx) } }
})

import { db } from "@/lib/db"
import { addMovement, adjustShift, approveShift, closeShift, expectedCash, openShift, openShiftId, receiveCash, refundShiftId } from "@/lib/pos/shift"

const who = (id: string, role: string): any => ({ user: { id, role, name: id } })
const cashier = who("c1", "CASHIER")
const manager = who("m1", "MANAGER")

beforeEach(() => {
  s.shift = null
  s.moves = []
  s.audit = []
  s.payment = null
  s.sums = { sales: 0, refunds: 0 }
})

describe("expected cash", () => {
  it("is opening + sales − refunds + in − out − expenses", () => {
    expect(expectedCash(10_000, { sales: 25_000, refunds: 3_000, cashIn: 2_000, cashOut: 5_000, expenses: 1_500 })).toBe(27_500)
  })
})

describe("a shift", () => {
  it("opens once per person, and never on a blank or negative amount", async () => {
    for (const bad of ["", " ", "-5", "1.5", "abc", 5000]) expect(await openShift(cashier, { openingCash: bad }), String(bad)).toMatchObject({ success: false })
    expect(await openShift(cashier, { openingCash: "0" })).toMatchObject({ success: true })
    expect(await openShift(cashier, { openingCash: "0" })).toMatchObject({ error: "SHIFT_ALREADY_OPEN" })
  })

  it("is closed with the server's expected amount, whatever the browser sends", async () => {
    await openShift(cashier, { openingCash: "10000" })
    s.sums = { sales: 20_000, refunds: 3_000 }
    await addMovement(cashier, { kind: "EXPENSE", amount: "2000", note: "Charcoal" })
    expect(await closeShift(cashier, { countedCash: "24000", expectedCash: "24000" })).toEqual({ success: true, data: { expected: 25_000, counted: 24_000 } })
    expect(s.shift).toMatchObject({ status: "CLOSED", openKey: null, expectedCash: 25_000, countedCash: 24_000 })
    expect(await closeShift(cashier, { countedCash: "1" })).toMatchObject({ error: "NO_OPEN_SHIFT" })
    expect(await addMovement(cashier, { kind: "EXPENSE", amount: "1", note: "Late" })).toMatchObject({ error: "NO_OPEN_SHIFT" })
  })

  it("takes no adjustment, zero amount or missing reason from a cashier's form", async () => {
    await openShift(cashier, { openingCash: "0" })
    for (const m of [{ kind: "ADJUSTMENT", amount: "5", note: "abc" }, { kind: "EXPENSE", amount: "0", note: "abc" }, { kind: "EXPENSE", amount: "5", note: "" }])
      expect(await addMovement(cashier, m)).toMatchObject({ success: false })
    expect(s.moves).toHaveLength(0)
  })
})

describe("approval", () => {
  const closed = async (session: any) => {
    await openShift(session, { openingCash: "0" })
    await closeShift(session, { countedCash: "0" })
  }

  it("belongs to a manager, once, and not on their own drawer", async () => {
    await closed(cashier)
    expect(await approveShift(cashier, { shiftId: "s1" })).toMatchObject({ error: "FORBIDDEN" })
    expect(await approveShift(manager, { shiftId: "s1" })).toMatchObject({ success: true })
    expect(await approveShift(manager, { shiftId: "s1" })).toMatchObject({ error: "STALE_STATE" })
    s.shift = null
    await closed(manager)
    expect(await approveShift(manager, { shiftId: "s1" })).toMatchObject({ error: "OWN_SHIFT" })
    expect(await adjustShift(manager, { shiftId: "s1", amount: "-500", reason: "Mine" })).toMatchObject({ error: "OWN_SHIFT" })
    s.shift.userId = "o1"
    expect(await approveShift(who("o1", "OWNER"), { shiftId: "s1" })).toMatchObject({ success: true })
  })

  it("adjusts a counted shift with a signed row, leaving the snapshot alone", async () => {
    await openShift(cashier, { openingCash: "0" })
    expect(await adjustShift(manager, { shiftId: "s1", amount: "-500", reason: "Wrong change" })).toMatchObject({ error: "INVALID_TRANSITION" })
    await closeShift(cashier, { countedCash: "0" })
    expect(await adjustShift(manager, { shiftId: "s1", amount: "0", reason: "Nothing" })).toMatchObject({ error: "AMOUNT_INVALID" })
    expect(await adjustShift(manager, { shiftId: "s1", amount: "-500", reason: "Wrong change" })).toMatchObject({ success: true })
    expect(s.moves).toEqual([expect.objectContaining({ kind: "ADJUSTMENT", amount: -500 })])
    expect(s.shift.expectedCash).toBe(0)
    expect(s.audit.at(-1)).toMatchObject({ action: "shift.adjust", reason: "Wrong change" })
  })
})

describe("where cash goes", () => {
  const tx = (work: (tx: any) => Promise<unknown>) => (db as any).$transaction(work)

  it("a sale lands in the seller's open drawer, or in none", async () => {
    expect(await tx((t) => openShiftId(t, "c1"))).toBeNull()
    await openShift(cashier, { openingCash: "0" })
    expect(await tx((t) => openShiftId(t, "c1"))).toBe("s1")
    expect(await tx((t) => openShiftId(t, null))).toBeNull()
  })

  it("rider cash is received once, by someone with a drawer", async () => {
    s.payment = { method: "CASH", status: "PAID", shiftId: null }
    expect(await receiveCash(cashier, { paymentId: "p1" })).toMatchObject({ error: "NO_OPEN_SHIFT" })
    await openShift(cashier, { openingCash: "0" })
    expect(await receiveCash(cashier, { paymentId: "p1" })).toMatchObject({ success: true })
    expect(await receiveCash(cashier, { paymentId: "p1" })).toMatchObject({ error: "STALE_STATE" })
  })

  it("a refund leaves a drawer only when cash had entered one", async () => {
    await openShift(cashier, { openingCash: "0" })
    s.payment = { method: "MOMO", shiftId: "s1" }
    expect(await tx((t) => refundShiftId(t, "o1", "m1"))).toBeNull()
    s.payment = { method: "CASH", shiftId: null }
    expect(await tx((t) => refundShiftId(t, "o1", "c1"))).toBeNull()
    s.payment = { method: "CASH", shiftId: "s1" }
    expect(await tx((t) => refundShiftId(t, "o1", "m1"))).toBe("s1")
  })
})
