import { describe, expect, it } from "vitest"

import { daysAgo, FREQUENT_ORDERS, INACTIVE_DAYS, inSegment, matchesSearch, NEW_DAYS, parseCustomerSearch, parseSegment, retention, type CustomerFigures } from "@/lib/customers"

const now = new Date("2026-12-22T12:00:00Z")
const c = (over: Partial<CustomerFigures> = {}): CustomerFigures => ({ orders: 1, spent: 3000, first: now, last: now, recent: 1, ...over })

describe("customer groups", () => {
  it("draws each line where the constants say", () => {
    expect(inSegment("NEW", c({ first: daysAgo(now, NEW_DAYS) }), now)).toBe(true)
    expect(inSegment("NEW", c({ first: daysAgo(now, NEW_DAYS + 1) }), now)).toBe(false)
    expect(inSegment("RETURNING", c(), now)).toBe(false)
    expect(inSegment("RETURNING", c({ orders: 2 }), now)).toBe(true)
    expect(inSegment("FREQUENT", c({ recent: FREQUENT_ORDERS - 1, orders: 50 }), now)).toBe(false)
    expect(inSegment("FREQUENT", c({ recent: FREQUENT_ORDERS }), now)).toBe(true)
    expect(inSegment("INACTIVE", c({ last: daysAgo(now, INACTIVE_DAYS) }), now)).toBe(false)
    expect(inSegment("INACTIVE", c({ last: daysAgo(now, INACTIVE_DAYS + 1) }), now)).toBe(true)
  })

  it("keeps someone who never paid out of every group but All", () => {
    const never = c({ orders: 0, spent: 0, first: null, last: null, recent: 0 })
    expect(inSegment("ALL", never, now)).toBe(true)
    for (const s of ["NEW", "RETURNING", "FREQUENT", "TOP", "INACTIVE"] as const) expect(inSegment(s, never, now), s).toBe(false)
  })

  it("reads retention as the share who paid again, and says nothing without buyers", () => {
    expect(retention(4, 1)).toBe(25)
    expect(retention(0, 0)).toBeNull()
  })

  it("falls back to everyone for an unknown group", () => {
    expect(parseSegment("TOP")).toBe("TOP")
    expect(parseSegment("'; DROP")).toBe("ALL")
  })
})

describe("the till's customer search", () => {
  const ali = { id: "1", name: "Ali Hassan", phone: "+250788123456" }
  const finds = (typed: string) => {
    const search = parseCustomerSearch(typed)
    return search !== null && matchesSearch(search, ali)
  }

  it("starts at the first character, in either form of the number", () => {
    for (const typed of ["0", "07", "078 812", "+250 788", "250788123456", "456", "a", "HASS", "  ali "]) expect(finds(typed), typed).toBe(true)
    for (const typed of ["09", "56", "079", "bob", "ali x"]) expect(finds(typed), typed).toBe(false)
  })

  it("asks for nothing when nothing was typed", () => {
    for (const typed of ["", "   ", "+", "-"]) expect(parseCustomerSearch(typed), typed).toBeNull()
  })
})
