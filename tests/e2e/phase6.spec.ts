import { createServer, type Server } from "node:http"

import { expect, test, type Page } from "@playwright/test"
import bcrypt from "bcryptjs"

import { TEST_PASSWORD, TEST_STAFF } from "./global-setup"
import { db, staffPage, testCustomer } from "./helpers"

/**
 * Notifications, automatic reports and WhatsApp alerts, against a WhatsApp
 * server of our own: nothing here can reach a real phone. The app under test
 * must be started with
 *   CRON_SECRET=e2e-cron EVOLUTION_URL=http://127.0.0.1:3299 EVOLUTION_API_KEY=e2e
 * and the suite with E2E_WHATSAPP=1; otherwise these tests are skipped. Run
 * them alone: they share the stock switch and the bell with other specs.
 */
const stamp = Date.now().toString(36)
const DAY = 86_400_000
const BUN = `E2E Bun ${stamp}`
const PHONE = "250788000001"
const startedAt = new Date()

type Message = { number: string; text: string }
let inbox: Message[] = []
let answer: "ok" | "error" | "silence" = "ok"
let server: Server
let adminId = ""
let managerId = ""
let bunId = ""
const manager = { email: `e2e-manager-${stamp}@test.charlesburgers.rw`, name: "E2E Manager" }

/** Kigali's yesterday. */
const yesterday = () => new Date(Date.now() + 2 * 3_600_000 - DAY).toISOString().slice(0, 10)

async function job(page: Page) {
  const res = await page.request.get("/api/cron/notify", { headers: { "x-cron-secret": "e2e-cron" }, timeout: 60_000 })
  const body = (await res.json()) as { ok: boolean; created: number; sent: number; failed: string[] }
  expect(body, "every part of the job ran").toMatchObject({ ok: true, failed: [] })
  return body
}
const about = (subject: string) => db.notification.findMany({ where: { subject }, orderBy: { createdAt: "asc" }, include: { deliveries: true } })
const count = (kind: "COUNT" | "PURCHASE", quantity: number) => db.stockMovement.create({ data: { stockItemId: bunId, kind, quantity: kind === "COUNT" ? 0 : quantity, ...(kind === "COUNT" ? { counted: quantity } : { paid: 100 }) } })

async function order(status: "COMPLETED" | "CANCELLED" | "NEW", at: Date, total = 6_000) {
  const token = crypto.randomUUID()
  return db.order.create({
    data: {
      publicToken: token, idempotencyKey: token, status, fulfillment: "PICKUP", customerName: testCustomer("Alert"), subtotal: total, deliveryFee: 0, total, createdAt: at, placedAt: at,
      ...(status === "CANCELLED" ? { cancelledAt: at, cancelReason: "E2E" } : {}),
      items: { create: { names: { en: "Alert burger" }, unitPrice: total, quantity: 1, lineTotal: total } },
      payment: { create: { method: "CASH", amount: total, status: "PAID", paidAt: at } },
    },
  })
}

test.describe.serial("@desktop notifications", () => {
  test.skip(!process.env.E2E_WHATSAPP, "needs a server that talks to the test's own WhatsApp")

  test.beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = ""
      req.on("data", (d) => (raw += d))
      req.on("end", () => {
        const send = (code: number, body: unknown) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(body))
        if (req.url?.startsWith("/instance/connectionState")) return send(200, { instance: { state: "open" } })
        const { number, text } = JSON.parse(raw || "{}") as Message
        // Guests of other specs use the same server; only our people matter.
        if (number !== PHONE || answer === "ok") {
          if (number === PHONE) inbox.push({ number, text })
          return send(200, { key: { id: crypto.randomUUID() } })
        }
        if (answer === "error") return send(500, {})
        inbox.push({ number, text }) // arrived, but the answer never comes
      })
    }).listen(3299, "127.0.0.1")
    adminId = (await db.user.findUniqueOrThrow({ where: { email: TEST_STAFF.admin.email } })).id
    managerId = (await db.user.create({ data: { ...manager, role: "MANAGER", passwordHash: await bcrypt.hash(TEST_PASSWORD, 10) } })).id
    await db.user.update({ where: { id: adminId }, data: { notifyPhone: null, notifyTopics: [], notifySince: null, notifyAmounts: false } })

    const category = await db.menuCategory.findFirstOrThrow({ where: { isActive: true }, orderBy: { sortOrder: "asc" } })
    const item = await db.menuItem.create({
      data: { slug: `e2e-alert-${stamp}`, categoryId: category.id, price: 4_000, sortOrder: 999, translations: { create: ["en", "rw", "ar"].map((locale) => ({ locale, name: `E2E Alert burger ${stamp}` })) } },
    })
    bunId = (await db.stockItem.create({ data: { name: BUN, unit: "PIECE", reorderAt: 5, recipes: { create: { menuItemId: item.id, quantity: 1 } } } })).id
    await count("COUNT", 20)
    await db.restaurant.update({ where: { id: "default" }, data: { stockDeductAt: "PREPARING", stockStartedAt: new Date(), stockAutoHide: true } })
  })
  test.afterAll(async () => {
    server?.closeAllConnections()
    server?.close()
    await db.restaurant.update({ where: { id: "default" }, data: { stockDeductAt: null, stockStartedAt: null, reportHour: 7 } })
    await db.user.update({ where: { id: adminId }, data: { notifyPhone: null, notifyTopics: [], notifySince: null, notifyAmounts: false } })
    await db.notification.deleteMany({ where: { createdAt: { gte: startedAt } } })
  })

  test("stock running low, then out, is told once each and ends with a delivery", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    await count("COUNT", 4)
    // Three runs at the same moment, then one more.
    await Promise.all([job(page), job(page), job(page)])
    await job(page)
    expect(await about(`stock-low:${bunId}`)).toHaveLength(1)
    expect(await about(`stock-out:${bunId}`)).toHaveLength(0)

    await count("COUNT", 0)
    await job(page)
    const [out] = await about(`stock-out:${bunId}`)
    expect(out).toMatchObject({ resolvedAt: null, deliveries: [] })
    expect((await about(`stock-low:${bunId}`))[0]!.resolvedAt).not.toBeNull()

    await page.goto("/en/admin/notifications")
    const row = page.getByTestId("open").locator(`[data-subject="stock-out:${bunId}"]`)
    await expect(row).toContainText(`Out of stock: ${BUN}`)
    await expect(row).toContainText(`Sold out on the menu: E2E Alert burger ${stamp}`)

    // The delivery form itself clears it: no waiting for the next run.
    await page.goto(`/en/admin/stock/${bunId}`)
    await page.getByTestId("move-kind").selectOption("COUNT")
    await page.getByTestId("move-quantity").fill("50")
    await page.getByTestId("move-save").click()
    await expect.poll(async () => (await about(`stock-out:${bunId}`))[0]!.resolvedAt, { timeout: 20_000 }).not.toBeNull()
    // Nobody asked for WhatsApp, so nothing was sent.
    expect(inbox).toEqual([])
    await page.context().close()
  })

  test("a request to cancel reaches the bell at once and leaves when decided", async ({ browser }) => {
    const { id, number } = await order("NEW", new Date())
    const admin = await staffPage(browser, "admin")
    await admin.goto("/en/admin/notifications")
    await expect(admin.getByTestId("bell-count")).toHaveCount(0)

    const cashier = await staffPage(browser, "cashier")
    await cashier.goto("/en/cashier")
    const card = cashier.locator(`[data-testid="cashier-order"]`, { hasText: `#${number}` })
    await card.getByTestId("cancel-order").click()
    await cashier.getByTestId("cancel-reason").fill("E2E wrong table")
    await cashier.getByTestId("confirm-cancel").click()
    await expect(card.getByTestId("cancel-request")).toBeVisible()

    const request = await db.cancellationRequest.findFirstOrThrow({ where: { orderId: id } })
    await expect.poll(async () => (await about(`cancel:${request.id}`)).length, { timeout: 20_000 }).toBe(1)
    await admin.goto("/en/cashier")
    await expect(admin.getByTestId("bell-count")).toHaveText("1")
    await admin.getByTestId("bell").click()
    await expect(admin.getByTestId("open")).toContainText(`Cancel order #${number}?`)
    await expect(admin.getByTestId("open")).toContainText("E2E wrong table")
    // Seen: the bell goes quiet, the request stays.
    await expect(admin.getByTestId("bell-count")).toHaveCount(0)

    await admin.goto("/en/admin/approvals")
    await admin.locator(`[data-testid="approval"][data-number="${number}"]`).getByTestId("approve-cancel").click()
    await expect.poll(async () => (await about(`cancel:${request.id}`))[0]!.resolvedAt, { timeout: 20_000 }).not.toBeNull()
    // Cancelled but still paid: now the money is what needs someone.
    await expect.poll(async () => (await about(`refund:${id}`)).length, { timeout: 20_000 }).toBe(1)
    await cashier.context().close()
    await admin.context().close()
  })

  test("the counter can't open the list or the job", async ({ browser }) => {
    const cashier = await staffPage(browser, "cashier")
    await cashier.goto("/en/admin/notifications")
    await expect(cashier).toHaveURL(/\/en\/cashier$/)
    await expect(cashier.getByTestId("bell")).toHaveCount(0)
    expect((await cashier.request.get("/api/cron/notify")).status()).toBe(401)
    expect((await cashier.request.get("/api/notifications/unseen")).status()).toBe(403)
    await cashier.context().close()
  })

  test("a person switches on their own WhatsApp alerts and gets each one once", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    await page.goto("/en/admin/notifications", { waitUntil: "networkidle" })
    await page.getByTestId("topic-payments").click()
    await page.getByTestId("alerts-save").click()
    // Refused without a number: the field says so, and nothing was saved.
    await expect(page.locator("#alerts-phone")).toHaveAttribute("aria-invalid", "true")
    expect(await db.user.findUniqueOrThrow({ where: { id: adminId } })).toMatchObject({ notifyTopics: [], notifySince: null })

    await page.locator("#alerts-phone").fill("0788 000 001")
    await page.getByTestId("alerts-save").click()
    await expect.poll(async () => (await db.user.findUniqueOrThrow({ where: { id: adminId } })).notifySince).not.toBeNull()
    // What was already open is not sent now.
    await job(page)
    expect(inbox).toEqual([])

    const { id, number } = await order("CANCELLED", new Date())
    await Promise.all([job(page), job(page), job(page)])
    await job(page)
    expect(inbox).toHaveLength(1)
    expect(inbox[0]!.text).toContain(`Order #${number} was cancelled but not refunded`)
    expect(inbox[0]!.text).toContain(`/en/admin/orders/${id}`)
    // Amounts are off, so none left the building; and cashiers can't read it in the inbox.
    expect(inbox[0]!.text).not.toMatch(/6,000|RWF/)
    expect(await db.waMessage.count({ where: { contact: { phone: PHONE } } })).toBe(0)
    await page.reload()
    await expect(page.getByTestId("alerts")).toContainText("Last message sent")
    await page.context().close()
  })

  test("a failed message is tried again; one that may have arrived is not", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    inbox = []
    answer = "error"
    const first = await order("CANCELLED", new Date())
    await job(page)
    const sending = async (orderId: string) => (await about(`refund:${orderId}`))[0]!.deliveries.find((d) => d.userId === adminId)!
    expect(await sending(first.id)).toMatchObject({ status: "WAITING", attempts: 1, error: "HTTP_500" })
    answer = "ok"
    await job(page)
    expect(inbox, "not before its time").toEqual([])
    await db.notificationDelivery.update({ where: { id: (await sending(first.id)).id }, data: { nextAt: new Date(Date.now() - 1_000) } })
    await job(page)
    expect(await sending(first.id)).toMatchObject({ status: "SENT", attempts: 2 })
    expect(inbox).toHaveLength(1)

    answer = "silence"
    const second = await order("CANCELLED", new Date())
    await job(page)
    answer = "ok"
    await job(page)
    expect(await sending(second.id)).toMatchObject({ status: "FAILED", error: "TIMEOUT", attempts: 1 })
    expect(inbox).toHaveLength(2)
    await page.context().close()
  })

  test("yesterday's report is announced once, with the figures of the report itself", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    inbox = []
    await db.notification.deleteMany({ where: { subject: `report-day:${yesterday()}` } })
    await order("COMPLETED", new Date(`${yesterday()}T12:00:00+02:00`), 7_000)
    await page.goto("/en/admin/notifications", { waitUntil: "networkidle" })
    await page.locator("#report-hour").selectOption("0")
    await expect.poll(async () => (await db.restaurant.findUniqueOrThrow({ where: { id: "default" } })).reportHour).toBe(0)
    await page.getByTestId("topic-reports").click()
    await page.getByTestId("alerts-amounts").click()
    await page.getByTestId("alerts-save").click()
    await expect.poll(async () => (await db.user.findUniqueOrThrow({ where: { id: adminId } })).notifyAmounts).toBe(true)

    await Promise.all([job(page), job(page)])
    await job(page)
    const rows = await about(`report-day:${yesterday()}`)
    expect(rows).toHaveLength(1)
    const net = (rows[0]!.data as { net: number }).net
    const shown = `${net.toLocaleString("en-US")} RWF`
    const reports = inbox.filter((m) => m.text.includes("Report for"))
    expect(reports).toHaveLength(1)
    expect(reports[0]!.text.replace(/[\u2066\u2069]/g, "")).toContain(`Net sales ${shown}`)

    await page.goto("/en/admin/notifications")
    await page.locator(`[data-subject="report-day:${yesterday()}"] a`).click()
    await expect(page).toHaveURL(new RegExp(`period=day&date=${yesterday()}`))
    await expect(page.getByTestId("net")).toContainText(net.toLocaleString("en-US"))
    await page.context().close()
  })

  test("a manager sees no reports, and losing a role stops the messages", async ({ browser }) => {
    const page = await (await browser.newContext()).newPage()
    await page.goto("/en/login")
    await page.locator("#email").fill(manager.email)
    await page.locator("#password").fill(TEST_PASSWORD)
    await page.getByTestId("login-submit").click()
    await page.waitForURL(/\/en\/cashier/)
    await page.goto("/en/admin/notifications?topic=reports")
    await expect(page.getByTestId("open").or(page.getByTestId("earlier")).first()).toBeVisible()
    await expect(page.locator('[data-kind^="REPORT"]')).toHaveCount(0)
    await expect(page.getByTestId("topic-reports")).toHaveCount(0)
    await expect(page.locator("#report-hour")).toHaveCount(0)
    await page.context().close()

    // Someone who followed payments and reports as an admin, now a cashier.
    inbox = []
    await db.user.update({ where: { id: adminId }, data: { notifyTopics: [], notifyPhone: null } })
    await db.user.update({ where: { id: managerId }, data: { role: "CASHIER", notifyPhone: `+${PHONE}`, notifyTopics: ["payments", "reports"], notifySince: new Date(Date.now() - 60_000) } })
    await order("CANCELLED", new Date())
    const admin = await staffPage(browser, "admin")
    await job(admin)
    expect(inbox).toEqual([])
    await admin.context().close()
  })
})
