import { expect, test } from "@playwright/test"

import { momoSandbox, openTicket, ordersFor, staffPage, testCustomer, testPhone } from "./helpers"

/** The counter POS: a ticket in a few taps, cash with change or a MoMo prompt. */
test("@desktop the counter rings up a cash walk-in straight to the kitchen", async ({ browser }) => {
  const cashier = await staffPage(browser, "cashier")
  await cashier.goto("/en/cashier/pos")
  const burger = cashier.locator('[data-pos-item="classic-beef-burger"]')
  await burger.click()
  await burger.click() // a second tap is quantity 2
  await openTicket(cashier)
  await expect(cashier.getByTestId("pos-line")).toHaveCount(1)

  const name = testCustomer("Counter")
  await cashier.getByTestId("pos-name").fill(name)
  await expect(cashier.getByTestId("pos-total")).toContainText("6,000 RWF")
  await cashier.getByTestId("pos-tendered").fill("10000")
  await expect(cashier.getByTestId("pos-change")).toContainText("4,000 RWF")
  await cashier.getByTestId("pos-charge").click()

  const done = cashier.getByTestId("pos-done")
  await expect(done).toBeVisible()
  await expect(cashier.getByTestId("pos-change-due")).toContainText("4,000 RWF")
  const number = Number(await done.getAttribute("data-number"))

  const [order] = await ordersFor(name)
  expect(order).toMatchObject({ status: "CONFIRMED", total: 6000, customerPhone: null, customerId: null })
  expect(order?.placedAt).not.toBeNull()
  expect(order?.payment).toMatchObject({ method: "CASH", status: "PAID" })

  const kitchen = await staffPage(browser, "kitchen")
  await kitchen.goto("/en/kitchen")
  await expect(kitchen.locator(`[data-testid="kitchen-order"][data-number="${number}"]`)).toBeVisible({ timeout: 20_000 })

  // Next ticket starts empty.
  await cashier.getByTestId("pos-next").click()
  await openTicket(cashier)
  await expect(cashier.getByTestId("pos-line")).toHaveCount(0)
})

test("@desktop exact cash needs no amount typed", async ({ browser }) => {
  const cashier = await staffPage(browser, "cashier")
  await cashier.goto("/en/cashier/pos")
  await cashier.locator('[data-pos-item="classic-beef-burger"]').click()
  await openTicket(cashier)
  const name = testCustomer("ExactCash")
  await cashier.getByTestId("pos-name").fill(name)
  const received = cashier.getByTestId("pos-tendered")
  await expect(received).toHaveValue("")
  await expect(received).toHaveAttribute("placeholder", "3000")
  await expect(cashier.getByTestId("pos-charge")).toBeEnabled()

  // A held-down Enter is not a charge; a pressed one is.
  await received.dispatchEvent("keydown", { key: "Enter", repeat: true })
  await expect(cashier.getByTestId("pos-charge")).toBeEnabled()
  expect(await ordersFor(name)).toHaveLength(0)
  await received.press("Enter")

  await expect(cashier.getByTestId("pos-done")).toBeVisible()
  await expect(cashier.getByTestId("pos-change-due")).toHaveCount(0)
  const [order] = await ordersFor(name)
  expect(order).toMatchObject({ status: "CONFIRMED", total: 3000 })
  expect(order?.payment).toMatchObject({ method: "CASH", status: "PAID" })
})

test("@desktop cash short of the total cannot be charged", async ({ browser }) => {
  const cashier = await staffPage(browser, "cashier")
  await cashier.goto("/en/cashier/pos")
  await cashier.locator('[data-pos-item="classic-beef-burger"]').click()
  await openTicket(cashier)
  await cashier.getByTestId("pos-tendered").fill("1000")
  await expect(cashier.getByTestId("pos-change")).toContainText("2,000 RWF")
  await expect(cashier.getByTestId("pos-charge")).toBeDisabled()
  await cashier.getByTestId("pos-clear").click()
})

test("@desktop the counter pushes a MoMo prompt and the paid ticket lands in the kitchen", async ({ browser }) => {
  test.skip(!momoSandbox, "needs MTN MoMo sandbox keys")
  const cashier = await staffPage(browser, "cashier")
  await cashier.goto("/en/cashier/pos")
  await cashier.locator('[data-pos-item="classic-beef-burger"]').click()
  await openTicket(cashier)
  const name = testCustomer("CounterMoMo")
  await cashier.getByTestId("pos-name").fill(name)
  await cashier.getByTestId("pos-method-MOMO").click()
  await cashier.getByTestId("pos-phone").fill(testPhone())
  await expect(cashier.getByTestId("pos-charge")).toContainText("Send PIN prompt")
  await cashier.getByTestId("pos-charge").click()

  // The sandbox approves at once; the next poll places the order.
  const done = cashier.getByTestId("pos-done")
  await expect(done).toBeVisible({ timeout: 30_000 })
  await expect(done).toContainText("Paid")
  const [order] = await ordersFor(name)
  expect(order?.status).toBe("CONFIRMED")
  expect(order?.payment).toMatchObject({ method: "MOMO", status: "PAID", provider: "MTN_MOMO" })
})

test("@desktop the whole menu fills the screen, a category is one choice away, and the ticket is a dialog", async ({ browser }) => {
  const till = await staffPage(browser, "cashier")
  await till.setViewportSize({ width: 1512, height: 861 })
  await till.goto("/en/cashier/pos", { waitUntil: "networkidle" })

  // Everything at once, under its category's name, from edge to edge.
  const groups = till.getByTestId("pos-group")
  const all = await groups.count()
  expect(all).toBeGreaterThan(1)
  await expect(groups.first().getByRole("heading")).toBeVisible()
  const grid = (await till.getByTestId("pos-grid").boundingBox())!
  expect(grid.x).toBeLessThanOrEqual(16)
  expect(grid.width).toBeGreaterThan(1450)

  const select = till.getByTestId("pos-category")
  const second = await select.locator("option").nth(2).textContent()
  await select.selectOption({ index: 2 })
  await expect(groups).toHaveCount(1)
  await expect(groups).toHaveAttribute("aria-label", second!.trim())
  await select.selectOption("")
  await expect(groups).toHaveCount(all)

  // The choice and the ticket stay in reach at the end of the menu.
  await till.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect(select).toBeInViewport()
  await expect(till.getByTestId("pos-ticket")).toHaveCount(0)
  await till.locator('[data-pos-item="classic-beef-burger"]').click()
  await expect(till.getByTestId("pos-ticket-bar")).toContainText("Ticket · 1")
  await openTicket(till)
  await expect(till.getByTestId("pos-charge")).toBeInViewport({ ratio: 1 })
  // Straight to the cash: type it, Enter, done.
  await expect(till.getByTestId("pos-tendered")).toBeFocused()
  await till.keyboard.press("Escape")
  await expect(till.getByTestId("pos-ticket")).toHaveCount(0)
  await expect(till.getByTestId("pos-ticket-bar")).toContainText("Ticket · 1")
})

test("@desktop on a phone the ticket is a sheet, and nothing runs off the screen", async ({ browser }) => {
  const till = await staffPage(browser, "cashier")
  await till.setViewportSize({ width: 390, height: 780 })
  await till.goto("/ar/cashier/pos", { waitUntil: "networkidle" })
  expect(await till.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  // The last item can be scrolled clear of the ticket bar.
  await till.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const last = (await till.locator("[data-pos-item]").last().boundingBox())!
  const bar = (await till.getByTestId("pos-ticket-bar").boundingBox())!
  expect(last.y + last.height).toBeLessThanOrEqual(bar.y)
  await openTicket(till)
  await expect(till.locator("[data-slot=sheet-content]")).toBeVisible()
})
