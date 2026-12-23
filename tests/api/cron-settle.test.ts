import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ pending: [] as Array<{ paymentId: string }>, pendingCounts: [2, 0], awaitingCounts: [3, 1] }))

vi.mock("@/components/order/payment/settle", () => ({
  refreshPendingAttempts: vi.fn(async () => {}),
  expireUnpaidOrders: vi.fn(async () => {}),
}))

vi.mock("@/lib/db", () => ({
  db: {
    paymentAttempt: {
      findMany: vi.fn(async () => state.pending),
      count: vi.fn(async () => state.pendingCounts.shift() ?? 0),
    },
    order: { count: vi.fn(async () => state.awaitingCounts.shift() ?? 0) },
    jobRun: { upsert: vi.fn(async () => { throw new Error("a note that fails must not fail the job") }) },
    $queryRaw: vi.fn(async () => [{ done: 2 }]),
  },
}))

import { expireUnpaidOrders, refreshPendingAttempts } from "@/components/order/payment/settle"
import { GET } from "@/app/api/cron/settle/route"

const call = (secret?: string) =>
  GET(new Request("https://bu.databayt.org/api/cron/settle", { headers: secret ? { "x-cron-secret": secret } : {} }) as never)

beforeEach(() => {
  vi.clearAllMocks()
  state.pending = [{ paymentId: "p1" }, { paymentId: "p2" }]
  state.pendingCounts = [2, 0]
  state.awaitingCounts = [3, 1]
  vi.stubEnv("CRON_SECRET", "s3cret-value")
})

describe("GET /api/cron/settle", () => {
  it("503s when CRON_SECRET is not configured, even with a header", async () => {
    vi.stubEnv("CRON_SECRET", "")
    expect((await call("anything")).status).toBe(503)
    expect(refreshPendingAttempts).not.toHaveBeenCalled()
  })

  it("401s without or with a wrong secret and does no work", async () => {
    expect((await call()).status).toBe(401)
    expect((await call("wrong")).status).toBe(401)
    expect((await call("s3cret-value-longer")).status).toBe(401)
    expect(refreshPendingAttempts).not.toHaveBeenCalled()
    expect(expireUnpaidOrders).not.toHaveBeenCalled()
  })

  it("re-checks every pending payment, expires unpaid orders and returns counts", async () => {
    const res = await call("s3cret-value")
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, attemptsChecked: 2, attemptsSettled: 2, ordersExpired: 2, stockDeducted: 2 })
    expect(refreshPendingAttempts).toHaveBeenCalledTimes(2)
    expect(refreshPendingAttempts).toHaveBeenCalledWith("p1")
    expect(expireUnpaidOrders).toHaveBeenCalledTimes(1)
  })
})
