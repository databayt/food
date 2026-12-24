import { expect, test } from "@playwright/test"

import { generateTrackingToken } from "../../src/lib/order/token"
import { db, openTicket, ordersFor, staffPage, testCustomer, testPhone } from "./helpers"

const momoOrder = (label: string, status: "NEW" | "CANCELLED" | "AWAITING_PAYMENT" = "NEW") => {
  const publicToken = generateTrackingToken()
  return db.order.create({
    data: {
      publicToken, idempotencyKey: publicToken, status, fulfillment: "PICKUP", customerName: testCustomer(label), subtotal: 6_000, deliveryFee: 0, total: 6_000, placedAt: status === "AWAITING_PAYMENT" ? null : new Date(),
      items: { create: { names: { en: "Claim burger" }, unitPrice: 6_000, quantity: 1, lineTotal: 6_000 } },
      payment: { create: { method: "MOMO", amount: 6_000 } },
    },
  })
}

/** Money sent to the merchant code: the guest says so, a person looks, and the guest gets an answer. */
test("@desktop a guest says they paid, is told it wasn't found, then that it is confirmed", async ({ browser }) => {
  const order = await momoOrder("Claim")
  const payment = () => db.payment.findUniqueOrThrow({ where: { orderId: order.id } })
  const cashier = await staffPage(browser, "cashier")
  await cashier.goto("/en/cashier")
  const card = cashier.locator(`[data-testid="cashier-order"][data-number="${order.number}"]`)
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(card.getByTestId("payment-claim")).toHaveCount(0)

  const guest = await (await browser.newContext({ viewport: { width: 360, height: 766 } })).newPage()
  await guest.goto(`/en/track/${order.publicToken}`, { waitUntil: "networkidle" })
  // With MTN's prompt switched on, the code sits behind a link.
  const manual = guest.getByText("Or pay with the merchant code instead")
  if (await manual.isVisible()) await manual.click()
  await guest.getByTestId("claim-reference").fill("WRONG-1")
  await guest.getByTestId("claim-paid").click()
  await expect(guest.getByTestId("claim-waiting")).toBeVisible()
  // Saying it is not paying it.
  expect(await payment()).toMatchObject({ status: "PENDING", claimedReference: "WRONG-1", paidAt: null })

  await expect(card.getByTestId("payment-claim")).toContainText("WRONG-1", { timeout: 20_000 })
  await card.getByTestId("claim-missing").click()
  await expect(card.getByTestId("payment-claim")).toHaveCount(0)
  await expect(guest.getByTestId("claim-denied")).toBeVisible({ timeout: 25_000 })
  expect(await db.auditLog.count({ where: { entityId: order.id, action: "payment.claim.deny" } })).toBe(1)

  // A second try, and this time the money is there. The ID is already filled in.
  await guest.getByTestId("claim-reference").fill("16543210987")
  await guest.getByTestId("claim-paid").click()
  await expect(card.getByTestId("payment-claim")).toContainText("16543210987", { timeout: 20_000 })
  await card.getByTestId("claim-found").click()
  await cashier.getByTestId("confirm-paid").click()
  await expect(guest.getByTestId("momo-paid")).toContainText("16543210987", { timeout: 25_000 })
  await expect(guest.getByTestId("claim-paid")).toHaveCount(0)
  expect(await payment()).toMatchObject({ status: "PAID", reference: "16543210987", provider: null })
})

test("@desktop a cancelled order, or one waiting for its PIN, offers no such button", async ({ page }) => {
  for (const status of ["CANCELLED", "AWAITING_PAYMENT"] as const) {
    const order = await momoOrder(`No claim ${status.slice(0, 4)}`, status)
    await page.goto(`/en/track/${order.publicToken}`, { waitUntil: "networkidle" })
    await expect(page.getByTestId("order-number")).toBeVisible()
    await expect(page.getByTestId("claim-paid")).toHaveCount(0)
  }
})

test("@desktop the till asks here or take away, and it is printed with the customer", async ({ browser }) => {
  const till = await staffPage(browser, "cashier")
  const receipt = till.getByTestId("receipt")
  for (const [value, text] of [["DINE_IN", "Eat here"], ["PICKUP", "Take away"]] as const) {
    const name = testCustomer(text)
    const phone = testPhone()
    await till.goto("/en/cashier/pos", { waitUntil: "networkidle" })
    await till.locator('[data-pos-item="classic-beef-burger"]').click()
    await openTicket(till)
    await till.getByTestId(`pos-fulfillment-${value}`).click()
    await till.getByTestId("pos-phone").fill(phone)
    await till.getByTestId("pos-name").fill(name)
    await till.getByTestId("pos-exact").click()
    await till.getByTestId("pos-charge").click()
    await expect(till.getByTestId("pos-done")).toBeVisible()
    const [order] = await ordersFor(name)
    // Paid at the counter, like any walk-in, with no table.
    expect(order).toMatchObject({ fulfillment: value, tableId: null, status: "CONFIRMED", payment: { status: "PAID", method: "CASH" } })

    await till.goto(`/en/cashier/receipt/${order!.id}`)
    await expect(till.getByTestId("receipt-service")).toHaveText(text)
    await expect(receipt).toContainText(name)
    await expect(receipt).toContainText(phone.replace(/\D/g, "").slice(-4))
    await expect(receipt).toContainText("Classic Beef Burger")
    await expect(receipt).toContainText("RWF")
    await expect(receipt).toContainText(/\d{1,2}\/\d{1,2}\/\d{2,4}, \d{1,2}:\d{2}/) // date and time
    await till.goto(`/en/cashier/receipt/${order!.id}?copy=kitchen`)
    await expect(till.getByTestId("receipt-service")).toHaveText(text)
    await expect(receipt).not.toContainText(name)
  }
})

test("@desktop a receipt keeps its phone line when nobody gave a number", async ({ browser }) => {
  const till = await staffPage(browser, "cashier")
  const name = testCustomer("No phone")
  await till.goto("/en/cashier/pos", { waitUntil: "networkidle" })
  await till.locator('[data-pos-item="classic-beef-burger"]').click()
  await openTicket(till)
  await till.getByTestId("pos-name").fill(name)
  await till.getByTestId("pos-exact").click()
  await till.getByTestId("pos-charge").click()
  await expect(till.getByTestId("pos-done")).toBeVisible()
  const [order] = await ordersFor(name)
  await till.goto(`/en/cashier/receipt/${order!.id}`)
  await expect(till.getByTestId("receipt")).toContainText("Phone—")
  if (process.env.E2E_SHOT) await till.getByTestId("receipt").screenshot({ path: process.env.E2E_SHOT })
})

/** Charles's printer marks 48 mm of its 58 mm paper; what lies beyond is lost. */
test("@desktop nothing on a receipt runs past what a 58 mm printer can mark", async ({ browser }) => {
  const till = await staffPage(browser, "cashier")
  const name = `${testCustomer("Bartholomew")} Niyonshuti-Uwimana Mukamurenzi`.slice(0, 60)
  await till.goto("/en/cashier/pos", { waitUntil: "networkidle" })
  const burger = till.locator('[data-pos-item="classic-beef-burger"]')
  for (let i = 0; i < 12; i++) await burger.click()
  await openTicket(till)
  await till.getByTestId("pos-name").fill(name)
  await till.getByTestId("pos-phone").fill(testPhone())
  await till.getByTestId("pos-tendered").fill("100000")
  await till.getByTestId("pos-charge").click()
  await expect(till.getByTestId("pos-done")).toBeVisible()
  if (process.env.E2E_SHOT) await till.pdf({ path: process.env.E2E_SHOT.replace(".png", "-till.pdf"), width: "58mm", height: "200mm" })
  const [order] = await ordersFor(name)
  for (const [lang, copy] of [["en", "customer"], ["en", "kitchen"], ["en", "internal"], ["ar", "customer"], ["rw", "customer"]] as const) {
    await till.emulateMedia({ media: "screen" })
    await till.goto(`/${lang}/cashier/receipt/${order!.id}?copy=${copy}`)
    await till.emulateMedia({ media: "print" })
    const box = await till.getByTestId("receipt").evaluate((el) => {
      const mm = 96 / 25.4
      const outer = el.getBoundingClientRect()
      // Everything with ink; the 1px text for screen readers has none.
      const over = [...el.querySelectorAll<HTMLElement>("*")]
        .filter((n) => !n.closest(".sr-only, style"))
        .flatMap((n) => [...n.getClientRects()].filter((r) => r.right > outer.right + 0.5 || r.left < outer.left - 0.5).map(() => n.textContent))
      return { width: outer.width / mm, over }
    })
    expect(box.width, `${lang} ${copy}`).toBeLessThanOrEqual(43.1)
    expect(box.over, `${lang} ${copy}`).toEqual([])
    if (process.env.E2E_SHOT) await till.pdf({ path: process.env.E2E_SHOT.replace(".png", `-${lang}-${copy}.pdf`), width: "58mm", height: "200mm" })
    if (process.env.E2E_SHOT) await till.getByTestId("receipt").screenshot({ path: process.env.E2E_SHOT.replace(".png", `-${lang}-${copy}.png`) })
  }
})
