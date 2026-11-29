import { describe, expect, it } from "vitest"

import { generateTableCode, TABLE_CODE_ALPHABET, TABLE_CODE_LENGTH, TABLE_CODE_PATTERN } from "@/lib/order/table-code"

describe("table codes", () => {
  it("has a 32-symbol alphabet with no look-alikes", () => {
    expect(TABLE_CODE_ALPHABET).toHaveLength(32)
    expect(new Set(TABLE_CODE_ALPHABET).size).toBe(32)
    expect(TABLE_CODE_ALPHABET).not.toMatch(/[01lo]/)
  })

  it("is 10 characters from the alphabet", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateTableCode()
      expect(code).toHaveLength(TABLE_CODE_LENGTH)
      expect(code).toMatch(TABLE_CODE_PATTERN)
    }
  })

  it("does not repeat and uses the whole alphabet", () => {
    const codes = new Set<string>()
    const seen = new Set<string>()
    for (let i = 0; i < 2000; i++) {
      const code = generateTableCode()
      codes.add(code)
      for (const ch of code) seen.add(ch)
    }
    expect(codes.size).toBe(2000)
    expect(seen.size).toBe(32)
  })
})
