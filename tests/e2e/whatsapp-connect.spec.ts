import { createServer, type Server } from "node:http"

import { expect, test } from "@playwright/test"

import { staffPage } from "./helpers"

/**
 * Linking the restaurant's WhatsApp from the inbox, against a WhatsApp server
 * of our own. Start the app as phase6.spec.ts says and run with E2E_WHATSAPP=1;
 * not together with phase 6, which listens on the same port.
 */
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
let state = "close"
let server: Server

test.describe.serial("@desktop connect WhatsApp", () => {
  test.skip(!process.env.E2E_WHATSAPP, "needs a server that talks to the test's own WhatsApp")

  test.beforeAll(async () => {
    server = createServer((req, res) => {
      res.setHeader("content-type", "application/json")
      if (req.url?.startsWith("/instance/connect/")) {
        state = "connecting"
        res.end(JSON.stringify({ pairingCode: null, code: "2@e2e", base64: PNG, count: 1 }))
      } else res.end(JSON.stringify({ instance: { instanceName: "charles", state } }))
    })
    await new Promise<void>((resolve) => server.listen(3299, "127.0.0.1", resolve))
  })
  test.afterAll(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())))

  test("a cashier sees that it isn't linked, but can't link it", async ({ browser }) => {
    const page = await staffPage(browser, "cashier")
    await page.goto("/en/cashier/inbox")
    await expect(page.getByTestId("inbox-banner")).toBeVisible()
    await expect(page.getByTestId("whatsapp-connect")).toHaveCount(0)
    await page.context().close()
  })

  test("an admin scans the code and the banner goes away", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    await page.goto("/en/cashier/inbox")
    await expect(async () => {
      await page.getByTestId("whatsapp-connect").click({ timeout: 2_000 })
      await expect(page.getByTestId("whatsapp-qr")).toBeVisible({ timeout: 5_000 })
    }).toPass()
    // Still open after the inbox has polled the "connecting" state.
    await page.waitForTimeout(6_000)
    await expect(page.getByTestId("whatsapp-qr")).toBeVisible()
    if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT })
    state = "open"
    await expect(page.getByTestId("inbox-banner")).toHaveCount(0)
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.context().close()
  })
})
