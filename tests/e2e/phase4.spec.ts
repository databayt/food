import { expect, test } from "@playwright/test"

import { normalizeRwandaPhone } from "../../src/lib/order/phone"
import { db, openTicket, ordersFor, staffPage, testCustomer, testPhone } from "./helpers"

/** POS views, order views, receipts and customer profiles. */
const BURGER = '[data-pos-item="classic-beef-burger"]'

test("@desktop the three menu views share one order, and search rings an item up", async ({ browser }) => {
  const page = await staffPage(browser, "cashier")
  const bar = page.getByTestId("pos-ticket-bar")
  await page.goto("/en/cashier/pos", { waitUntil: "networkidle" }) // an earlier tap can be lost: food#8
  await expect(page.getByTestId("pos-grid")).toHaveAttribute("data-view", "LARGE")
  await page.locator(BURGER).click()
  await expect(bar).toContainText("Ticket · 1")

  for (const view of ["COMPACT", "DETAILED", "LARGE", "COMPACT"]) {
    await page.getByTestId(`pos-view-${view}`).click()
    await expect(page.getByTestId("pos-grid")).toHaveAttribute("data-view", view)
    await expect(bar).toContainText("Ticket · 1")
  }
  await page.locator(BURGER).click()
  await expect(bar).toContainText("6,000 RWF")

  // The choice and the order both survive a reload.
  await page.reload()
  await expect(page.getByTestId("pos-grid")).toHaveAttribute("data-view", "COMPACT")
  await expect(bar).toContainText("6,000 RWF")

  await page.getByTestId("pos-search").fill("beef pilau")
  await expect(page.locator("[data-pos-item]")).toHaveCount(1)
  await page.getByTestId("pos-search").press("Enter")
  await expect(page.getByTestId("pos-search")).toHaveValue("")
  await openTicket(page)
  await expect(page.getByTestId("pos-line")).toHaveCount(2)
  await page.getByTestId("pos-clear").click()
  await expect(page.getByTestId("pos-line")).toHaveCount(0)
})

test("@desktop a phone number brings the customer back, and the receipt shows the invoice", async ({ browser }) => {
  const page = await staffPage(browser, "cashier")
  const name = testCustomer("Regular")
  const phone = testPhone()
  const ring = async () => {
    await page.keyboard.press("Escape") // what was typed on the ticket stays
    await page.locator(BURGER).click()
    await openTicket(page)
    await page.getByTestId("pos-tendered").fill("5000")
    await page.getByTestId("pos-charge").click()
    await expect(page.getByTestId("pos-done")).toBeVisible()
  }

  await page.goto("/en/cashier/pos", { waitUntil: "networkidle" }) // food#8
  await openTicket(page)
  await page.getByTestId("pos-phone").fill(phone)
  await expect(page.getByTestId("pos-customer-new")).toBeVisible()
  await page.getByTestId("pos-name").fill(name)
  await ring()
  await page.getByTestId("pos-next").click()

  // The same caller: name filled in, one past order, their usual.
  await openTicket(page)
  await page.getByTestId("pos-phone").fill(phone)
  const card = page.getByTestId("pos-customer")
  await expect(card).toContainText("1 paid orders")
  await expect(card).toContainText("Classic Beef Burger")
  await expect(page.getByTestId("pos-name")).toHaveValue(name)
  await page.getByTestId("pos-customer-edit").click()
  await page.getByTestId("customer-preferences").fill("No onions")
  await page.getByTestId("customer-save").click()
  await expect(card).toContainText("No onions")
  await ring()

  const [first, second] = (await ordersFor(name)).sort((a, b) => a.number - b.number)
  expect(second!.customerId).toBe(first!.customerId)
  expect(second!.invoiceNumber).toBeGreaterThan(first!.invoiceNumber!)
  expect(second!.payment?.tendered).toBe(5000)
  const customer = await db.customer.findUnique({ where: { phone: normalizeRwandaPhone(phone)! } })
  expect(customer).toMatchObject({ name, preferences: "No onions" })
  expect(await db.auditLog.count({ where: { entityId: customer!.id, action: "customer.update" } })).toBe(1)

  // What the printer gets.
  await page.emulateMedia({ media: "print" })
  const receipt = page.getByTestId("receipt")
  await expect(receipt).toBeVisible()
  await expect(receipt).toContainText(`Invoice no. ${second!.invoiceNumber}`)
  await expect(receipt).toContainText("Test Cashier")
  await expect(receipt).toContainText("2,000 RWF") // change
  await page.emulateMedia({ media: "screen" })

  // Reprint: the kitchen copy carries no money and no phone.
  await page.goto(`/en/cashier/receipt/${second!.id}?copy=kitchen`)
  await expect(receipt).toContainText("Classic Beef Burger")
  await expect(receipt).not.toContainText("RWF")
  await expect(receipt).not.toContainText(name)
  await page.getByTestId("receipt-copy-internal").click()
  await expect(receipt).toHaveAttribute("data-copy", "internal")
  await expect(receipt).toContainText("Confirmed")
})

test("@desktop an issued invoice can't be changed or reused, even straight in the database", async ({ browser }) => {
  const page = await staffPage(browser, "cashier")
  const name = testCustomer("Invoice")
  await page.goto("/en/cashier/pos")
  await page.locator(BURGER).click()
  await openTicket(page)
  await page.getByTestId("pos-name").fill(name)
  await page.getByTestId("pos-exact").click()
  await page.getByTestId("pos-charge").click()
  await expect(page.getByTestId("pos-done")).toBeVisible()
  const [order] = await ordersFor(name)
  const where = { id: order!.id }
  await expect(db.order.update({ where, data: { total: 1 } })).rejects.toThrow(/cannot change/)
  await expect(db.order.update({ where, data: { invoiceNumber: 999_999 } })).rejects.toThrow(/cannot change/)
  await expect(db.orderItem.update({ where: { id: order!.items[0]!.id }, data: { unitPrice: 1 } })).rejects.toThrow(/cannot change/)
  // Everyday changes still go through, cancelling keeps the number, and unpaid orders never get one.
  await db.order.update({ where, data: { status: "CANCELLED", cancelledAt: new Date() } })
  expect((await db.order.findUnique({ where }))?.invoiceNumber).toBe(order!.invoiceNumber)
  const unpaid = { publicToken: `e2e-${order!.id}`, idempotencyKey: `e2e-${order!.id}`, fulfillment: "PICKUP" as const, customerName: name, subtotal: 100, total: 100 }
  const waiting = await db.order.create({ data: { ...unpaid, status: "AWAITING_PAYMENT", invoiceNumber: 5 } })
  expect(waiting.invoiceNumber).toBeNull()
  const placed = await db.order.update({ where: { id: waiting.id }, data: { status: "CONFIRMED", placedAt: new Date() } })
  expect(placed.invoiceNumber).toBeGreaterThan(order!.invoiceNumber!)
})

test("@desktop a delivery moves through the dispatch screen", async ({ browser }) => {
  const page = await staffPage(browser, "admin")
  const name = testCustomer("Dispatch")
  await page.goto("/en/cashier/pos")
  await page.locator(BURGER).click()
  await openTicket(page)
  await page.getByTestId("pos-fulfillment-DELIVERY").click()
  await page.getByTestId("pos-name").fill(name)
  await page.getByTestId("pos-phone").fill(testPhone())
  await page.getByTestId("pos-address").fill("KG 11 Ave, blue gate")
  await page.getByTestId("pos-charge").click()
  await expect(page.getByTestId("pos-done")).toBeVisible()
  const number = await page.getByTestId("pos-done").getAttribute("data-number")

  await page.goto("/en/cashier")
  await page.getByTestId("orders-view-dispatch").click()
  await page.waitForURL("**/cashier/dispatch")
  const card = (lane: string) => page.getByTestId(`dispatch-${lane}`).locator(`[data-number="${number}"]`)
  await expect(card("coming")).toContainText("Next: Start preparing · Kitchen")
  await card("coming").getByTestId("next-action").click()
  await expect(card("coming")).toHaveAttribute("data-status", "PREPARING")
  await expect(card("coming").getByTestId("order-trail")).toContainText("Before: Confirmed by Test Admin")
  await card("coming").getByTestId("next-action").click()
  await expect(card("awaiting")).toContainText("KG 11 Ave, blue gate")
  await expect(card("awaiting")).toContainText("Dispatcher")
  await card("awaiting").getByTestId("dispatch-order").click()
  await expect(card("onTheWay")).toContainText("Next: Delivered · Rider")
  await card("onTheWay").getByTestId("next-action").click()
  await expect(card("done")).toHaveAttribute("data-status", "COMPLETED")
})

test("@desktop past orders filter, customer figures match, and a cashier sees neither", async ({ browser }) => {
  const name = testCustomer("Figures")
  const phone = `+25078${String(Date.now()).slice(-7)}`
  const day = (d: number) => new Date(Date.now() - d * 86_400_000)
  const customer = await db.customer.create({ data: { phone, name } })
  const sale = (i: number, total: number, status: "PAID" | "REFUNDED" | "PENDING", at: Date) =>
    db.order.create({
      data: {
        publicToken: `e2e-${customer.id}-${i}`, idempotencyKey: `e2e-${customer.id}-${i}`, customerId: customer.id, customerName: name, customerPhone: phone,
        fulfillment: "PICKUP", status: status === "REFUNDED" ? "CANCELLED" : "COMPLETED", placedAt: at, createdAt: at, subtotal: total, total,
        payment: { create: { method: "CASH", status, amount: total, paidAt: status === "PENDING" ? null : at } },
      },
    })
  await sale(1, 3000, "PAID", day(100))
  await sale(2, 5000, "PAID", day(2))
  await sale(3, 9000, "REFUNDED", day(1))
  await sale(4, 7000, "PENDING", day(1))

  const admin = await staffPage(browser, "admin")
  await admin.goto(`/en/admin/customers?segment=RETURNING&q=${encodeURIComponent(name)}`)
  const row = admin.getByTestId("customer-row")
  await expect(row).toHaveCount(1)
  await expect(row).toContainText("8,000 RWF") // the refund and the unpaid one don't count
  for (const segment of ["NEW", "FREQUENT", "INACTIVE"]) {
    await admin.goto(`/en/admin/customers?segment=${segment}&q=${encodeURIComponent(name)}`)
    await expect(row, segment).toHaveCount(0)
  }
  await admin.goto(`/en/admin/customers/${customer.id}`)
  await expect(admin.getByRole("main")).toContainText("4,000 RWF") // average

  await admin.goto(`/en/admin/orders?payment=REFUNDED&q=${encodeURIComponent(name)}`)
  await expect(admin.locator("tbody tr")).toHaveCount(1)

  const cashier = await staffPage(browser, "cashier")
  for (const path of ["/en/admin/customers", `/en/admin/customers/${customer.id}`, "/en/admin/orders"]) {
    await cashier.goto(path)
    await expect(cashier).toHaveURL(/\/en\/cashier$/)
  }
})

test("@desktop a minute turning over while the queue loads doesn't rebuild the page", async ({ browser }) => {
  const id = `e2e-clock-${Date.now()}`
  const placedAt = new Date(Date.now() - 10 * 60_000)
  await db.order.create({
    data: { publicToken: id, idempotencyKey: id, customerName: testCustomer("Clock"), fulfillment: "PICKUP", status: "CONFIRMED", placedAt, subtotal: 100, total: 100 },
  })
  const page = await staffPage(browser, "cashier")
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.clock.setFixedTime(new Date(Date.now() + 3 * 60_000))
  await page.goto("/en/cashier")
  await page.getByTestId("orders-view-dispatch").click()
  await page.waitForURL("**/cashier/dispatch")
  expect(errors.filter((e) => /hydrat/i.test(e))).toEqual([])
})

test("@desktop typing in either box lists customers, and choosing one fills both", async ({ browser }) => {
  const page = await staffPage(browser, "cashier")
  const name = testCustomer("Typeahead")
  const phone = testPhone()
  const e164 = normalizeRwandaPhone(phone)!
  await db.customer.create({ data: { name, phone: e164 } })
  try {
    const nameBox = page.getByTestId("pos-name")
    const phoneBox = page.getByTestId("pos-phone")
    const option = page.getByTestId("pos-suggestion").filter({ hasText: name })
    await page.goto("/en/cashier/pos", { waitUntil: "networkidle" })
    await openTicket(page)

    // One digit is enough, and more digits narrow it down.
    await phoneBox.pressSequentially("0")
    await expect(option).toBeVisible()
    // Nothing cuts the last one off.
    await expect(page.getByTestId("pos-suggestion").last()).toBeInViewport({ ratio: 1 })
    const top = await page.getByTestId("pos-suggestion").last().evaluate((el) => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 4))
    })
    expect(top).toBe(true)
    if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT })
    await phoneBox.pressSequentially(phone.replace(/\D/g, "").slice(1, 9))
    await expect(page.getByTestId("pos-suggestion")).toHaveCount(1)
    await option.click()
    await expect(nameBox).toHaveValue(name)
    await expect(phoneBox).toHaveValue(phone)
    await expect(page.getByTestId("pos-suggestions")).toHaveCount(0)
    await expect(page.getByTestId("pos-customer")).toContainText(name)

    // By name, with the keyboard only.
    await phoneBox.fill("")
    await nameBox.fill("")
    await nameBox.pressSequentially(name.slice(0, -1))
    await expect(option).toBeVisible()
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Enter")
    await expect(phoneBox).toHaveValue(phone)
    await expect(nameBox).toHaveValue(name)

    // Escape closes the list, not the ticket; a name nobody has is left alone.
    await nameBox.fill(name.slice(0, -1))
    await expect(option).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("pos-suggestions")).toHaveCount(0)
    await expect(page.getByTestId("pos-ticket")).toBeVisible()
    await nameBox.fill(`${name} someone new`)
    await expect(page.getByTestId("pos-suggestions")).toHaveCount(0)
    await expect(nameBox).toHaveValue(`${name} someone new`)
  } finally {
    await db.customer.deleteMany({ where: { phone: e164 } })
    await page.context().close()
  }
})

test("@desktop on a phone the customer list is tapped, not typed", async ({ browser }) => {
  const page = await staffPage(browser, "cashier")
  await page.setViewportSize({ width: 390, height: 780 })
  const name = testCustomer("Tap")
  const phone = testPhone()
  const e164 = normalizeRwandaPhone(phone)!
  await db.customer.create({ data: { name, phone: e164 } })
  try {
    await page.goto("/en/cashier/pos", { waitUntil: "networkidle" })
    await openTicket(page)
    await page.getByTestId("pos-name").pressSequentially(name)
    const option = page.getByTestId("pos-suggestion").filter({ hasText: name })
    await expect(option).toBeInViewport({ ratio: 1 })
    if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT.replace(".png", "-phone.png") })
    await option.click()
    await expect(page.getByTestId("pos-phone")).toHaveValue(phone)
    await expect(page.getByTestId("pos-ticket")).toBeVisible()
  } finally {
    await db.customer.deleteMany({ where: { phone: e164 } })
    await page.context().close()
  }
})
