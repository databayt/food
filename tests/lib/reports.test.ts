import { describe, expect, it } from "vitest"

import { niceTop } from "@/components/admin/reports/chart"
import { bucketKeys, comparison, hoursBetween, neighbour, parsePeriod } from "@/lib/sales/period"
import { average, growth, total, totalsBy, type MoneyRow } from "@/lib/sales/summary"

const now = new Date("2026-12-22T14:00:00Z")

describe("report period", () => {
  it("starts and ends a day at midnight in Kigali, not UTC", () => {
    const p = parsePeriod({ period: "day", date: "2026-12-22" }, now)
    expect([p.from.toISOString(), p.to.toISOString(), p.step]).toEqual(["2026-12-21T22:00:00.000Z", "2026-12-22T22:00:00.000Z", "hour"])
  })

  it("opens on the Kigali day, which starts two hours before the UTC one", () => {
    expect(parsePeriod({}, new Date("2026-12-22T22:30:00Z")).first).toBe("2026-12-23")
  })

  it("covers whole months and years, leap days included", () => {
    expect(parsePeriod({ period: "month", date: "2028-02" }, now)).toMatchObject({ first: "2028-02-01", last: "2028-02-29", step: "day" })
    expect(parsePeriod({ period: "year", date: "2026" }, now)).toMatchObject({ first: "2026-01-01", last: "2026-12-31", step: "month" })
  })

  it("reads nonsense as today and turns a backwards range around", () => {
    for (const date of ["2026-02-31", "0001-01-01", "x' OR 1=1", ""]) expect(parsePeriod({ date }, now).first).toBe("2026-12-22")
    expect(parsePeriod({ period: "range", from: "2026-12-10", to: "2026-12-01" }, now)).toMatchObject({ first: "2026-12-01", last: "2026-12-10" })
  })

  it("steps to the neighbouring period of the same size", () => {
    expect(neighbour(parsePeriod({ period: "month", date: "2026-01" }, now), -1).first).toBe("2025-12-01")
    expect(neighbour(parsePeriod({ period: "month", date: "2026-01" }, now), 1)).toMatchObject({ first: "2026-02-01", last: "2026-02-28" })
    expect(neighbour(parsePeriod({ period: "range", from: "2026-12-08", to: "2026-12-14" }, now), -1)).toMatchObject({ first: "2026-12-01", last: "2026-12-07" })
  })

  it("compares a running month with the same part of the one before", () => {
    const running = comparison(parsePeriod({ period: "month", date: "2026-12" }, now), now)
    expect([running.partial, running.to.toISOString()]).toEqual([true, "2026-11-22T14:00:00.000Z"])
    const done = comparison(parsePeriod({ period: "month", date: "2026-11" }, now), now)
    expect([done.partial, done.to.toISOString()]).toEqual([false, "2026-10-31T22:00:00.000Z"])
    // 30 March has no twin in February: the comparison stops at February's end.
    const march = new Date("2026-03-30T12:00:00Z")
    expect(comparison(parsePeriod({ period: "month", date: "2026-03" }, march), march).to.toISOString()).toBe("2026-02-28T22:00:00.000Z")
  })

  it("has a column for every hour, day and month, empty or not", () => {
    expect(bucketKeys(parsePeriod({ date: "2026-12-22" }, now))).toHaveLength(24)
    expect(bucketKeys(parsePeriod({ period: "month", date: "2026-12" }, now))).toHaveLength(31)
    expect(bucketKeys(parsePeriod({ period: "year", date: "2026" }, now)).at(-1)).toBe("2026-12")
    expect(hoursBetween("2026-12-22 22", "2026-12-23 01")).toEqual(["2026-12-22 22", "2026-12-22 23", "2026-12-23 00", "2026-12-23 01"])
  })
})

describe("report money", () => {
  const row = (over: Partial<MoneyRow>): MoneyRow => ({ kind: "sale", bucket: "2026-12-22 12", method: "CASH", fulfillment: "PICKUP", cashierId: "c1", orders: 1, amount: 0, fee: 0, ...over })
  const rows = [
    row({ orders: 2, amount: 9_000 }),
    row({ method: "MOMO", fulfillment: "DELIVERY", cashierId: null, amount: 6_000, fee: 1_000 }),
    row({ kind: "refund", bucket: "2026-12-22 15", amount: 4_000 }),
  ]

  it("keeps gross, fees, refunds and net apart", () => {
    expect(total(rows)).toEqual({ orders: 3, gross: 15_000, fees: 1_000, refunds: 4_000, refundCount: 1, net: 11_000 })
  })

  it("adds up to the same net whichever way it is split", () => {
    for (const key of ["bucket", "method", "fulfillment", "cashierId"] as const) {
      expect([...totalsBy(rows, (r) => String(r[key])).values()].reduce((n, t) => n + t.net, 0), key).toBe(11_000)
    }
  })

  it("never invents a percentage or an average", () => {
    expect([growth(120, 100), growth(50, 100), growth(50, 0)]).toEqual([20, -50, null])
    expect([average(total(rows)), average(total([]))]).toEqual([5_000, 0])
  })

  it("scales the chart to a round number above the tallest column", () => {
    expect([niceTop(0), niceTop(999), niceTop(1_000), niceTop(12_400), niceTop(51_000)]).toEqual([1_000, 1_000, 1_000, 20_000, 100_000])
  })
})
