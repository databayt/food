import { createServer, type Server } from "node:http"
import { writeFileSync } from "node:fs"

import { expect, test } from "@playwright/test"

import { generateTrackingToken } from "../../src/lib/order/token"
import { addBurgerWithCheese, db, goToCheckout, staffPage, testCustomer } from "./helpers"

/**
 * "Report an issue" against a report service of our own: the real one files a public GitHub issue.
 * Start the app with REPORT_SERVICE_URL=http://127.0.0.1:3298 REPORT_APP_ID=food REPORT_APP_KEY=e2e
 * and the suite with E2E_REPORT=1; otherwise these tests are skipped.
 */
type Body = { description: string; route: string; pageUrl: string; reporter?: { id: string; role: string } }
let received: Body[] = []
let status = 200
let server: Server

test.describe.serial("@desktop report an issue", () => {
  test.skip(!process.env.E2E_REPORT, "needs an app that talks to the test's own report service")
  test.beforeAll(() => {
    server = createServer((req, res) => {
      let raw = ""
      req.on("data", (d) => (raw += d))
      req.on("end", () => {
        if (status === 200) received.push(JSON.parse(raw) as Body)
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ ref: "rp-e2e", status: "received" }))
      })
    }).listen(3298, "127.0.0.1")
  })
  test.beforeEach(() => {
    received = []
    status = 200
  })
  test.afterAll(() => void server?.close())

  test("a guest reports from a phone, in Arabic, and the private link stays private", async ({ browser }) => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 740 } })).newPage()
    await page.goto("/ar/order", { waitUntil: "networkidle" })
    await page.getByTestId("report-issue").click()
    const dialog = page.getByTestId("report-dialog")
    await expect(dialog.getByTestId("report-text")).toBeFocused()
    await expect(dialog.getByTestId("report-send")).toBeDisabled()
    await dialog.getByTestId("report-text").fill("القائمة لا تفتح في /ar/track/abc123")
    await expect(dialog.getByTestId("report-send")).toBeEnabled()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("report-sent")).toContainText("تم إرسال البلاغ")
    await expect(page.getByTestId("report-sent")).toHaveCount(0, { timeout: 6_000 })
    expect(received).toHaveLength(1)
    expect(received[0]).toMatchObject({ route: "/ar/order", description: "القائمة لا تفتح في /ar/track/[id]", locale: "ar", dir: "rtl", viewport: "390x740" })
    expect(received[0]!.reporter).toBeUndefined()
    if (process.env.E2E_REPORT_DUMP) writeFileSync(process.env.E2E_REPORT_DUMP, JSON.stringify(received[0]))
    await page.context().close()
  })

  test("staff report from any screen, and a failure keeps the words", async ({ browser }) => {
    const page = await staffPage(browser, "cashier")
    await page.goto("/en/cashier/shift", { waitUntil: "networkidle" })
    await page.getByTestId("report-issue").click()
    const text = page.getByTestId("report-text")
    await text.fill("Broken")
    await page.getByTestId("report-send").click()
    await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("Add a few more words.")

    // A long paste is refused aloud, never cut.
    await text.fill("long text ".repeat(250))
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("2499 of 2000")
    await expect(page.getByTestId("report-send")).toBeDisabled()
    expect((await text.inputValue()).length).toBe(2_500)

    await text.fill("The drawer page is blank")
    status = 500
    await page.getByTestId("report-send").click()
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("could not send it")
    await expect(text).toHaveValue("The drawer page is blank")
    status = 401
    await page.getByTestId("report-send").click()
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("cannot be sent right now")

    status = 200
    await page.getByTestId("report-send").click()
    await expect(page.getByTestId("report-sent")).toBeVisible()
    expect(received).toHaveLength(1)
    expect(received[0]).toMatchObject({ route: "/en/cashier/shift", reporter: { role: "CASHIER" } })
    expect(Object.keys(received[0]!.reporter!)).toEqual(["id", "role"])
    await page.context().close()
  })

  test("every guest page has it, and an order's or a rider's link never leaves", async ({ page }) => {
    const [publicToken, riderToken] = [generateTrackingToken(), generateTrackingToken()]
    await db.order.create({
      data: {
        publicToken, riderToken, idempotencyKey: publicToken, status: "READY", dispatchedAt: new Date(), fulfillment: "DELIVERY", customerName: testCustomer("Report"), subtotal: 1_000, deliveryFee: 0, total: 1_000, placedAt: new Date(),
        items: { create: { names: { en: "Report burger" }, unitPrice: 1_000, quantity: 1, lineTotal: 1_000 } },
        payment: { create: { method: "CASH", amount: 1_000 } },
      },
    })
    for (const path of ["/en/login", "/en/order/checkout", `/en/track/${publicToken}`, `/en/r/${riderToken}`, "/en/track/gone", "/en/r/gone"]) {
      await page.goto(path, { waitUntil: "networkidle" })
      if (path.includes(publicToken)) await expect(page.getByText("Report burger")).toBeVisible()
      if (path.includes(riderToken)) await expect(page.getByTestId("rider-delivered")).toBeVisible()
      await page.getByTestId("report-issue").click()
      await page.getByTestId("report-text").fill("Something looks wrong here")
      await page.getByTestId("report-send").click()
      await expect(page.getByTestId("report-sent")).toBeVisible()
    }
    expect(received.map((r) => r.route)).toEqual(["/en/login", "/en/order/checkout", "/en/track/[id]", "/en/r/[id]", "/en/track/[id]", "/en/r/[id]"])
    expect(JSON.stringify(received)).not.toMatch(new RegExp(`${publicToken}|${riderToken}`))
  })

  test("at checkout on a phone, it stays clear of the payment bar", async ({ browser }) => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 740 } })).newPage()
    await page.goto("/en/order")
    await addBurgerWithCheese(page)
    await goToCheckout(page)
    await expect(page.getByTestId("place-order")).toBeVisible()
    await expect(async () => {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      const [link, bar] = await Promise.all([page.getByTestId("report-issue").boundingBox(), page.getByTestId("place-order").boundingBox()])
      expect(link!.y + link!.height).toBeLessThan(bar!.y)
    }).toPass({ timeout: 10_000 })
    if (process.env.E2E_REPORT_SHOT) await page.screenshot({ path: process.env.E2E_REPORT_SHOT })
    await page.context().close()
  })
})
