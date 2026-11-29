import { describe, expect, it } from "vitest"

import ar from "@/components/internationalization/ar.json"
import en from "@/components/internationalization/en.json"
import rw from "@/components/internationalization/rw.json"
import { autoReplyText, firstName, isMenuKeyword, orderUpdateText, riderUrl, trackUrl } from "@/lib/whatsapp/messages"

const P = { name: "Aline Uwase", number: 1042, url: "https://bu.databayt.org/en/track/tok", rider: "Jean Claude" }

describe("order update texts", () => {
  it("fills name, number and tracking link in every locale", () => {
    for (const dict of [en, rw, ar]) {
      for (const kind of ["confirmed", "ready_pickup", "on_the_way", "completed"] as const) {
        const text = orderUpdateText(dict.whatsapp, kind, P)
        expect(text).toContain("1042")
        expect(text).not.toMatch(/\{\w+\}/)
        expect(text).toContain("Aline")
        expect(text).not.toContain("Uwase")
        if (kind !== "completed") expect(text).toContain(P.url)
      }
    }
  })

  it("names the rider by first name, and drops the clause without one", () => {
    expect(orderUpdateText(en.whatsapp, "on_the_way", P)).toContain("with Jean.")
    const without = orderUpdateText(en.whatsapp, "on_the_way", { ...P, rider: null })
    expect(without).not.toContain("with")
    expect(without).toContain(P.url)
  })
})

describe("links", () => {
  it("builds the tracking and rider urls under the site origin", () => {
    expect(trackUrl("rw", "abc", "https://x.org")).toBe("https://x.org/rw/track/abc")
    expect(riderUrl("ar", "tok", "https://x.org")).toBe("https://x.org/ar/r/tok")
  })
  it("firstName takes the first word", () => {
    expect(firstName("  Aline  Uwase")).toBe("Aline")
    expect(firstName(null)).toBe("")
  })
})

describe("menu keyword + auto reply", () => {
  it.each(["menu", "MENU", " Order ", "ifunguro", "قائمة", "menu!"])("%s is a menu request", (w) => {
    expect(isMenuKeyword(w)).toBe(true)
  })
  it.each(["menu please", "hello", "", "I want to order"])("%s is not", (w) => {
    expect(isMenuKeyword(w)).toBe(false)
  })
  it("replies in English and Kinyarwanda with the menu link", () => {
    const text = autoReplyText([en.whatsapp, rw.whatsapp], "Charles Burgers", ["en", "rw"])
    expect(text).toContain("/en/order")
    expect(text).toContain("/rw/order")
    expect(text).toContain("Welcome")
    expect(text).toContain("Murakaza")
  })
})
