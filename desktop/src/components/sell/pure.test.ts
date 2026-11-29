import assert from "node:assert/strict"
import { test } from "node:test"

import { buildOrderRequest, computeLine, indexMenu, lineSignature, needsChoice, offlineBlock, offlineSale, resolveCart, subtotal, type MenuView } from "./pure.ts"

const opt = (id: string, price: number, isAvailable = true) => ({ id, slug: id, name: id, imageUrl: null, price, isAvailable })
const item = (id: string, price: number, extra: Partial<MenuView["categories"][number]["items"][number]> = {}) => ({
  id, slug: id, category: "burgers", name: id, description: null, price, imageUrl: null, isAvailable: true, isNew: false, sortOrder: 0, modifierGroups: [], ...extra,
})
const menu: MenuView = {
  categories: [
    {
      id: "c1", slug: "burgers", name: "Burgers",
      items: [
        item("burger", 4000, { modifierGroups: [{ id: "g1", name: "Extras", minSelect: 0, maxSelect: 2, options: [opt("cheese", 500), opt("bacon", 800, false)] }] }),
        item("drink", 1000, { modifierGroups: [{ id: "g2", name: "Which drink", minSelect: 1, maxSelect: 1, options: [opt("cola", 0), opt("fanta", 0)] }] }),
        item("soldout", 2000, { isAvailable: false }),
      ],
    },
  ],
}
const items = indexMenu(menu)
const line = (itemId: string, optionIds: string[], quantity = 1, note = "") => ({ key: `${itemId}-${optionIds.join()}`, itemId, optionIds, quantity, note })

test("a line is (unit + options) x quantity in whole francs", () => {
  assert.equal(computeLine(4000, 2, [500]), 9000)
  assert.throws(() => computeLine(4000, 0, []))
  assert.throws(() => computeLine(4000, 21, []))
})

test("the ticket total adds the lines and skips what cannot be sold", () => {
  const r = resolveCart([line("burger", ["cheese"], 2), line("drink", ["cola"]), line("soldout", []), line("burger", ["bacon"])], items)
  assert.deepEqual(r.map((x) => x.unavailable), [false, false, true, true])
  assert.equal(subtotal(r), 9000 + 1000)
})

test("a required choice must be made: a drink without a pick is unavailable", () => {
  assert.equal(needsChoice(items.get("drink")!), true)
  assert.equal(needsChoice(items.get("burger")!), false)
  assert.equal(resolveCart([line("drink", [])], items)[0]!.unavailable, true)
})

test("identical adds share a signature whatever the option order", () => {
  assert.equal(lineSignature(line("burger", ["a", "b"])), lineSignature(line("burger", ["b", "a"])))
  assert.notEqual(lineSignature(line("burger", [], 1, "no onion")), lineSignature(line("burger", [])))
})

test("only a covered cash pickup can be rung up offline", () => {
  const base = { method: "CASH" as const, fulfillment: "PICKUP" as const, tendered: 5000, total: 4000 }
  assert.equal(offlineBlock(base), null)
  assert.equal(offlineBlock({ ...base, method: "MOMO" }), "MOMO")
  assert.equal(offlineBlock({ ...base, fulfillment: "DELIVERY" }), "DELIVERY")
  assert.equal(offlineBlock({ ...base, tendered: 3999 }), "TENDER")
})

test("the order body carries ids and quantities, never prices, and drops empty fields", () => {
  const body = buildOrderRequest({
    idempotencyKey: "11111111-1111-4111-8111-111111111111", locale: "en", lines: [line("burger", ["cheese"], 2, "x")],
    fulfillment: "PICKUP", fields: { name: " ", phone: "", address: "ignored", note: " fast " }, method: "CASH", tendered: 10000,
  })
  assert.deepEqual(body.lines, [{ itemId: "burger", optionIds: ["cheese"], quantity: 2, note: "x" }])
  assert.equal(body.name, undefined)
  assert.equal(body.address, undefined)
  assert.equal(body.note, "fast")
  assert.equal(body.tendered, 10000)
  assert.ok(!JSON.stringify(body).includes("price"))
  const momo = buildOrderRequest({ idempotencyKey: "k", locale: "en", lines: [], fulfillment: "PICKUP", fields: { name: "", phone: "0788", address: "", note: "" }, method: "MOMO", tendered: 99 })
  assert.equal(momo.tendered, undefined)
})

test("an offline sale keeps the lines, the total and the change", () => {
  const resolved = resolveCart([line("burger", ["cheese"], 2)], items)
  const sale = offlineSale({ ticket: "D1-0007", idempotencyKey: "k", at: new Date("2026-11-29T10:00:00Z"), resolved, fields: { name: " Eric ", phone: "", address: "", note: "" }, tendered: 10000 })
  assert.equal(sale.total, 9000)
  assert.equal(sale.change, 1000)
  assert.equal(sale.customerName, "Eric")
  assert.deepEqual(sale.lines[0], { quantity: 2, name: "burger", modifiers: ["cheese"], note: "", lineTotal: 9000 })
})
