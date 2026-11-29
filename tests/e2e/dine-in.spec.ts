import { expect, test } from "@playwright/test"

import { addBurgerWithCheese, db, fillCheckout, goToCheckout, staffPage, testCustomer } from "./helpers"

/**
 * Dine-in by table QR: /en/order?t=<code> opens the menu at "Table N", checkout
 * has no pickup/delivery choice or address, and the order carries the table
 * through to the cashier.
 */
const label = `E2E${Date.now().toString(36).slice(-4)}`
const code = Array.from({ length: 10 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 31)]).join("")
let tableId = ""

test.beforeAll(async () => {
  const row = await db.table.create({ data: { restaurantId: "default", label, code, active: true, sortOrder: 9999 } })
  tableId = row.id
})

test.afterAll(async () => {
  await db.order.deleteMany({ where: { tableId } })
  await db.table.delete({ where: { id: tableId } }).catch(() => undefined)
})

test("@desktop scanning a table QR orders dine-in and the cashier sees the table", async ({ page, browser }) => {
  await page.goto(`/en/order?t=${code}`)
  await expect(page.getByTestId("table-chip")).toContainText(`Table ${label}`)
  // The code is consumed: the address stays clean.
  await expect(page).toHaveURL(/\/en\/order$/)

  await addBurgerWithCheese(page)
  await expect(page.getByTestId("table-chip")).toHaveCount(2) // header + cart bar
  await goToCheckout(page)

  // Dine-in: the table replaces the pickup/delivery choice, and there is no address.
  await expect(page.getByTestId("dine-in-table")).toContainText(`Table ${label}`)
  await expect(page.getByTestId("fulfillment-PICKUP")).toHaveCount(0)
  await expect(page.getByTestId("fulfillment-DELIVERY")).toHaveCount(0)
  await expect(page.locator('textarea[name="address"]')).toHaveCount(0)

  const name = testCustomer("Dine")
  await fillCheckout(page, { name, payment: "CASH" })
  await page.getByTestId("place-order").click()
  await page.waitForURL("**/track/**")

  const order = await db.order.findFirst({ where: { customerName: name }, orderBy: { createdAt: "desc" } })
  expect(order).toMatchObject({ fulfillment: "DINE_IN", tableId, tableLabel: label, deliveryFee: 0, status: "NEW" })

  // The table is forgotten once the order is placed.
  await page.goto("/en/order")
  await expect(page.getByTestId("table-chip")).toHaveCount(0)

  const cashier = await staffPage(browser, "cashier")
  await cashier.goto("/en/cashier")
  const card = cashier.locator(`[data-testid="cashier-order"][data-number="${order!.number}"]`)
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(card).toContainText(label)
})

test("@desktop an unknown table code falls back to the normal menu with a notice", async ({ page }) => {
  await page.goto("/en/order?t=zzzzzzzzzz")
  await expect(page.getByTestId("table-invalid")).toBeVisible()
  await expect(page.getByTestId("table-chip")).toHaveCount(0)
  await page.locator('[data-item="classic-beef-burger"]').waitFor()
})
