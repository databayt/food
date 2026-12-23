import { describe, expect, it } from "vitest"

import { visibleGroups } from "@/components/cashier/pos/search"
import type { MenuItemView, MenuView } from "@/components/order/menu/types"

const item = (name: string, isAvailable = true) => ({ id: name, slug: name, name, isAvailable }) as unknown as MenuItemView
const menu = { categories: [{ id: "a", items: [item("Beef Burger"), item("Café crème", false)] }, { id: "b", items: [item("Chicken Burger"), item("برغر لحم")] }] } as unknown as MenuView
const names = (f: Partial<Parameters<typeof visibleGroups>[1]>) => visibleGroups(menu, { categoryId: "a", query: "", availableOnly: false, ...f }).flatMap((g) => g.items.map((i) => i.name))

describe("till menu search", () => {
  it("shows one category until something is typed, then the whole menu", () => {
    expect(names({})).toEqual(["Beef Burger", "Café crème"])
    expect(names({ query: "  " })).toHaveLength(2)
    expect(names({ query: "burger" })).toEqual(["Beef Burger", "Chicken Burger"])
  })
  it("shows the whole menu by category, without empty ones", () => {
    const all = (f: object) => visibleGroups(menu, { categoryId: null, query: "", availableOnly: false, ...f }).map((g) => [g.id, g.items.length])
    expect(all({})).toEqual([["a", 2], ["b", 2]])
    expect(all({ query: "chicken" })).toEqual([["b", 1]])
    // Chosen once, removed from the menu since.
    expect(all({ categoryId: "gone" })).toHaveLength(2)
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
