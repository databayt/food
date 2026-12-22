import { describe, expect, it } from "vitest"

import { visibleItems } from "@/components/cashier/pos/search"
import type { MenuItemView, MenuView } from "@/components/order/menu/types"

const item = (name: string, isAvailable = true) => ({ id: name, slug: name, name, isAvailable }) as unknown as MenuItemView
const menu = { categories: [{ id: "a", items: [item("Beef Burger"), item("Café crème", false)] }, { id: "b", items: [item("Chicken Burger"), item("برغر لحم")] }] } as unknown as MenuView
const names = (f: Partial<Parameters<typeof visibleItems>[1]>) => visibleItems(menu, { categoryId: "a", query: "", availableOnly: false, ...f }).map((i) => i.name)

describe("till menu search", () => {
  it("shows one category until something is typed, then the whole menu", () => {
    expect(names({})).toEqual(["Beef Burger", "Café crème"])
    expect(names({ query: "  " })).toHaveLength(2)
    expect(names({ query: "burger" })).toEqual(["Beef Burger", "Chicken Burger"])
  })
  it("ignores accents, case and word order, and finds Arabic", () => {
    expect(names({ query: "CREME caf" })).toEqual(["Café crème"])
    expect(names({ query: "لحم" })).toEqual(["برغر لحم"])
  })
  it("can hide what is sold out", () => {
    expect(names({ availableOnly: true })).toEqual(["Beef Burger"])
    expect(names({ query: "cafe", availableOnly: true })).toEqual([])
  })
})
