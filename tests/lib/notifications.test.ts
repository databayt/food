import { describe, expect, it } from "vitest"

import ar from "@/components/internationalization/ar.json"
import en from "@/components/internationalization/en.json"
import type { Dictionary } from "@/components/internationalization/dictionaries"
import { plan, reportsDue, retryAt, type Fact } from "@/lib/notifications/plan"
import { describe as inWords, digest } from "@/lib/notifications/text"
import { isMoment, KINDS, kindsOf, topicsFor, type Kind } from "@/lib/notifications/topics"

const now = new Date("2026-12-23T10:00:00Z")
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000)
const out: Fact = { kind: "STOCK_OUT", subject: "stock-out:1" }
const open = { id: "n1", kind: "STOCK_OUT", subject: "stock-out:1" }

describe("what changes in the list", () => {
  it("tells something once, however often the job looks", () => {
    expect(plan([out], [], [], now).create).toEqual([out])
    expect(plan([out], [open], [], now)).toEqual({ close: [], reopen: [], create: [] })
    expect(plan([out, out], [], [], now).create).toHaveLength(1)
  })

  it("closes it when it is over", () => expect(plan([], [open], [], now).close).toEqual(["n1"]))

  it("reopens what comes straight back, and tells it again when it returns later", () => {
    expect(plan([out], [], [{ ...open, resolvedAt: ago(30) }], now)).toMatchObject({ reopen: [{ id: "n1" }], create: [] })
    expect(plan([out], [], [{ ...open, resolvedAt: ago(180) }], now)).toMatchObject({ reopen: [], create: [out] })
  })

  it("gives unusual use a whole day, because it is measured over one", () => {
    const fact: Fact = { kind: "STOCK_UNUSUAL", subject: "stock-unusual:1" }
    expect(plan([fact], [], [{ id: "n2", kind: fact.kind, subject: fact.subject, resolvedAt: ago(600) }], now).create).toEqual([])
  })

  it("never announces old news, but keeps it open once told", () => {
    const old: Fact = { ...out, quiet: true }
    expect(plan([old], [], [], now).create).toEqual([])
    expect(plan([old], [open], [], now).close).toEqual([])
  })

  it("never closes a report: it happened", () => {
    expect(plan([], [{ id: "r", kind: "REPORT_DAY", subject: "report-day:2026-12-22" }], [], now).close).toEqual([])
  })
})

describe("automatic reports", () => {
  const due = (at: string, hour = 7) => reportsDue(new Date(at), hour).map((r) => r.subject)

  it("announces yesterday from the chosen hour, Kigali time", () => {
    expect(due("2026-12-23T04:59:59Z")).toEqual([])
    expect(due("2026-12-23T05:00:00Z")).toEqual(["report-day:2026-12-22"])
    // 22:30 UTC is already the next day in Kigali.
    expect(due("2026-12-23T22:30:00Z", 0)).toEqual(["report-day:2026-12-23"])
  })

  it("adds the month and the year, also a little late", () => {
    expect(due("2026-12-01T08:00:00Z")).toEqual(["report-day:2026-11-30", "report-month:2026-11"])
    expect(due("2027-01-01T08:00:00Z")).toEqual(["report-day:2026-12-31", "report-month:2026-12", "report-year:2026"])
    expect(due("2027-01-03T08:00:00Z")).toContain("report-year:2026")
    expect(due("2027-01-04T08:00:00Z")).toEqual(["report-day:2027-01-03"])
  })

  it("covers exactly the period it names", () => {
    const [day, month] = reportsDue(new Date("2026-03-01T08:00:00Z"), 7)
    expect(day!.period).toMatchObject({ first: "2026-02-28", last: "2026-02-28" })
    expect(month!.period).toMatchObject({ first: "2026-02-01", last: "2026-02-28" })
  })
})

it("waits longer after each failure, then gives up", () => {
  expect([1, 2, 3, 4].map((n) => (retryAt(n, now)!.getTime() - now.getTime()) / 60_000)).toEqual([5, 15, 60, 240])
  expect(retryAt(5, now)).toBeNull()
})

describe("who hears what", () => {
  it("gives the counter nothing, a manager no reports or system problems, an owner everything", () => {
    for (const role of ["CASHIER", "KITCHEN", "DISPATCHER", "WAITER"] as const) expect(topicsFor(role), role).toEqual([])
    expect(topicsFor("MANAGER")).toEqual(["approvals", "payments", "shifts", "stock"])
    expect(topicsFor("OWNER")).toHaveLength(6)
    expect(kindsOf(topicsFor("MANAGER")).some((k) => k.startsWith("REPORT"))).toBe(false)
  })
})

describe("the words", () => {
  const dict = en as unknown as Dictionary
  const data = { number: 12, name: "Buns", reason: "Wrong table", amount: 6500, difference: -1500, quantity: 2500, unit: "G", count: 5, net: 120000, orders: 30, refunds: 4000, cancelled: 2, orderId: "o1", top: { en: "Classic" }, dishes: [{ en: "Classic", ar: "كلاسيك" }, { en: "Double" }] }
  const subject = (kind: Kind) => ({ REPORT_DAY: "report-day:2026-12-22", REPORT_MONTH: "report-month:2026-11", REPORT_YEAR: "report-year:2026" })[kind as string] ?? "x:abc"

  it.each(Object.keys(KINDS) as Kind[])("%s: a title, a link, nothing unfilled, and no money when amounts are off", (kind) => {
    for (const [locale, d] of [["en", dict], ["ar", ar as unknown as Dictionary]] as const) {
      const full = inWords({ kind, subject: subject(kind), data }, d, locale, { amounts: true })!
      const bare = inWords({ kind, subject: subject(kind), data }, d, locale, { amounts: false })!
      for (const line of [full, bare]) {
        expect(line.title).not.toBe("")
        expect(line.href).toMatch(new RegExp(`^/${locale}/(admin|cashier)`))
        expect(`${line.title}${line.body}`).not.toMatch(/\{\w+\}/)
      }
      expect(`${bare.title}${bare.body}`).not.toMatch(/RWF|1,500|6,500|120,000/)
    }
  })

  it("names the dishes a missing ingredient takes off the menu", () => {
    expect(inWords({ kind: "STOCK_OUT", subject: "stock-out:abc", data }, dict, "en", { amounts: true })).toEqual({ title: "Out of stock: Buns", body: "Sold out on the menu: Classic, Double +3", href: "/en/admin/stock/abc" })
  })

  it("links a report to its own period", () => {
    const line = inWords({ kind: "REPORT_MONTH", subject: "report-month:2026-11", data }, dict, "en", { amounts: true })!
    expect(line.title).toBe("Report for November 2026")
    expect(line.href).toBe("/en/admin/reports?period=month&date=2026-11")
    expect(line.body).toContain("120,000 RWF")
  })

  it("puts everything for one person in one message", () => {
    const text = digest([{ title: "A", body: "b", href: "/en/admin/stock" }, { title: "C", body: "", href: "/en/admin/reports" }], "Charles", "https://x.test")
    expect(text).toBe("*Charles*\n\nA\nb\nhttps://x.test/en/admin/stock\n\nC\nhttps://x.test/en/admin/reports")
  })

  it("ignores a kind it doesn't know (an older version still running)", () => expect(inWords({ kind: "NEW_THING", subject: "x", data: {} }, dict, "en", { amounts: true })).toBeNull())
  it("keeps moments and states apart", () => expect(isMoment("REPORT_DAY") && !isMoment("STOCK_OUT")).toBe(true))
})
