import { expect, test, type Browser, type Page } from "@playwright/test"
import bcrypt from "bcryptjs"

import { db, staffPage, testCustomer } from "./helpers"

/** Known sales in 2001, a year no other test or real order touches. */
const SHIFT = "e2e-report-shift"
const stamp = Date.now().toString(36)
let cashierId = ""
let burgerId = ""

type Seed = { at: string; amount: number; fee?: number; method?: "CASH" | "MOMO"; type?: "PICKUP" | "DELIVERY"; quantity?: number; customerId?: string; shift?: boolean; status?: "COMPLETED" | "CANCELLED" | "NEW"; refundedAt?: string; unpaid?: boolean; byNobody?: boolean }

async function sale(s: Seed) {
  const at = new Date(s.at)
  const fee = s.fee ?? 0
  const quantity = s.quantity ?? 1
  const goods = s.amount - fee
  const token = crypto.randomUUID()
  await db.order.create({
    data: {
      publicToken: token,
      idempotencyKey: token,
      status: s.status ?? "COMPLETED",
      fulfillment: s.type ?? "PICKUP",
      customerId: s.customerId,
      customerName: testCustomer("Report"),
      subtotal: goods,
      deliveryFee: fee,
      total: s.amount,
      createdAt: at,
      placedAt: at,
      cancelledAt: s.status === "CANCELLED" ? at : null,
      items: { create: { menuItemId: burgerId, names: { en: "Burger" }, unitPrice: goods / quantity, quantity, lineTotal: goods } },
      payment: {
        create: {
          method: s.method ?? "CASH",
          amount: s.amount,
          status: s.unpaid ? "PENDING" : s.refundedAt ? "REFUNDED" : "PAID",
          paidAt: s.unpaid ? null : at,
          refundedAt: s.refundedAt ? new Date(s.refundedAt) : null,
          recordedById: s.unpaid || s.byNobody ? null : cashierId,
          shiftId: s.shift ? SHIFT : null,
        },
      },
    },
  })
}

test.describe("@desktop reports", () => {
  test.beforeAll(async () => {
    await db.order.deleteMany({ where: { customerName: { startsWith: "E2E " }, createdAt: { lt: new Date("2002-01-01") } } })
    burgerId = (await db.menuItem.findUniqueOrThrow({ where: { slug: "classic-beef-burger" } })).id
    cashierId = (await db.user.create({ data: { name: `E2E Reporter ${stamp}`, email: `e2e-report-${stamp}@test.charlesburgers.rw`, role: "CASHIER", passwordHash: await bcrypt.hash("e2e-password-1", 10) } })).id
    const [regular, fresh] = await Promise.all(["1", "2"].map((n) => db.customer.create({ data: { name: `E2E Report ${n}`, phone: `+2507${n}${String(Date.now()).slice(-7)}` } })))
    // The drawer's expense can't be deleted (append-only), so one shift serves every run.
    await db.shift.upsert({
      where: { id: SHIFT },
      update: {},
      create: {
        id: SHIFT,
        userId: "e2e-report",
        userName: "E2E Night shift",
        status: "CLOSED",
        openingCash: 10_000,
        expectedCash: 14_000,
        countedCash: 13_500,
        openedAt: new Date("2001-03-10T15:00:00Z"),
        closedAt: new Date("2001-03-10T23:30:00Z"),
        movements: { create: { kind: "EXPENSE", amount: 1_000, note: "Charcoal", createdById: "e2e-report", createdByName: "E2E", createdAt: new Date("2001-03-10T18:00:00Z") } },
      },
    })
    await sale({ at: "2000-07-01T10:00:00Z", amount: 10_000, customerId: regular!.id })
    // 23:30 and 00:30 in Kigali: two calendar days, one shift.
    await sale({ at: "2001-03-10T21:30:00Z", amount: 5_000, customerId: regular!.id, shift: true })
    await sale({ at: "2001-03-10T22:30:00Z", amount: 7_000, fee: 1_000, method: "MOMO", type: "DELIVERY", quantity: 2, customerId: fresh!.id, shift: true, byNobody: true })
    // Paid in March, given back in April.
    await sale({ at: "2001-03-11T10:00:00Z", amount: 4_000, status: "CANCELLED", refundedAt: "2001-04-02T09:00:00Z" })
    await sale({ at: "2001-03-11T11:00:00Z", amount: 2_000, status: "CANCELLED" })
    await sale({ at: "2001-03-11T12:00:00Z", amount: 3_000, status: "NEW", unpaid: true })
  })

  const read = async (page: Page, query: string, expected: Record<string, string>) => {
    await page.goto(`/en/admin/reports?${query}`)
    for (const [id, text] of Object.entries(expected)) await expect(page.getByTestId(id), `${query} ${id}`).toContainText(text)
  }

  test("add up by day, month, year and shift", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    // The day ends at midnight in Kigali.
    await read(page, "period=day&date=2001-03-10", { net: "5,000", orders: "1", "after-expenses": "4,000", "drawer-difference": "−500" })
    await expect(page.locator('[data-bucket="2001-03-10 23"]')).toHaveAttribute("data-amount", "5000")
    // Cancelled but not refunded still counts, and is flagged.
    await read(page, "period=month&date=2001-03", { gross: "18,000", fees: "1,000", "refunds-line": "0", "net-line": "18,000", orders: "4", average: "4,500", cancelled: "2 · 6,000", owed: "1 · 2,000", unpaid: "1 · 3,000" })
    // The refund lands in April, not back in March.
    await read(page, "period=month&date=2001-04", { gross: "0", "refunds-line": "−4,000", "net-line": "−4,000", orders: "0" })
    await read(page, "period=year&date=2001", { "net-line": "14,000", expenses: "−1,000", growth: "+40%", "new-customers": "1", returning: "1", "walk-ins": "2", "came-back": "1 of 1", cogs: "Not recorded", "operating-profit": "Not recorded" })
    // One shift is reported whole, across midnight.
    await read(page, `shift=${SHIFT}`, { gross: "12,000", orders: "2", "after-expenses": "11,000", "report-period": "E2E Night shift" })
    await expect(page.locator("[data-bucket]")).toHaveCount(2)
  })

  test("filter by cashier, item, category, order type and method", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    const year = "period=year&date=2001"
    await read(page, `${year}&method=MOMO`, { gross: "7,000", orders: "1" })
    await expect(page.getByTestId("expenses")).toHaveCount(0)
    await read(page, `${year}&type=PICKUP`, { gross: "11,000", "net-line": "7,000", orders: "3" })
    await read(page, `${year}&cashier=${cashierId}`, { gross: "11,000", orders: "3" })
    // Item money leaves the delivery fee out.
    await read(page, `${year}&item=${burgerId}`, { gross: "17,000", "net-line": "13,000", orders: "4", cancelled: "2 · 6,000" })
    const { categoryId } = await db.menuItem.findUniqueOrThrow({ where: { id: burgerId } })
    await read(page, `${year}&category=${categoryId}`, { gross: "17,000" })
    const other = await db.menuItem.findFirstOrThrow({ where: { categoryId: { not: categoryId } } })
    await read(page, `${year}&item=${other.id}`, { gross: "0", orders: "0" })
    // The form keeps the period while a filter changes.
    await page.goto(`/en/admin/reports?${year}`)
    await page.locator('select[name="method"]').selectOption("CASH")
    await page.getByTestId("apply-filters").click()
    await expect(page).toHaveURL(/method=CASH/)
    await expect(page.getByTestId("report-period")).toHaveText("2001")
    await expect(page.getByTestId("gross")).toContainText("11,000")
  })

  async function signIn(browser: Browser, role: "MANAGER" | "CASHIER") {
    const email = `e2e-report-${role.toLowerCase()}-${stamp}@test.charlesburgers.rw`
    await db.user.create({ data: { name: `E2E ${role} ${stamp}`, email, role, passwordHash: await bcrypt.hash("e2e-password-1", 10) } })
    const page = await (await browser.newContext()).newPage()
    await page.goto("/en/login")
    await page.locator("#email").fill(email)
    await page.locator("#password").fill("e2e-password-1")
    await page.getByTestId("login-submit").click()
    await page.waitForURL(/\/en\/cashier/)
    return page
  }

  test("are closed to cashiers and managers", async ({ browser }) => {
    for (const role of ["CASHIER", "MANAGER"] as const) {
      const page = await signIn(browser, role)
      await page.goto("/en/admin/reports?period=year&date=2001")
      await expect(page).toHaveURL(/\/en\/cashier/)
      await expect(page.getByTestId("net")).toHaveCount(0)
    }
    const anonymous = await (await browser.newContext()).newPage()
    await anonymous.goto("/en/admin/reports")
    await expect(anonymous).toHaveURL(/\/en\/login/)
  })
})
