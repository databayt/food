import { expect, test } from "@playwright/test"

import { db, staffPage } from "./helpers"

/** Table codes printed on the till's own 58 mm receipt printer. */
const stamp = Date.now().toString(36).slice(-4)
const codeFor = () => Array.from({ length: 10 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 31)]).join("")
const rows = [
  { label: `E2E${stamp}A`, code: codeFor() },
  { label: `E2E${stamp}B`, code: codeFor() },
]

test.beforeAll(async () => {
  await db.table.createMany({ data: rows.map((r, i) => ({ ...r, restaurantId: "default", active: true, sortOrder: 9990 + i })) })
})
test.afterAll(async () => {
  await db.table.deleteMany({ where: { code: { in: rows.map((r) => r.code) } } })
})

test("@desktop table codes print on the receipt roll, all together or one alone", async ({ browser }) => {
  const admin = await staffPage(browser, "admin")
  await admin.addInitScript(() => {
    window.print = () => void ((window as unknown as { printed: number }).printed = ((window as unknown as { printed?: number }).printed ?? 0) + 1)
  })
  await admin.goto("/en/admin/tables", { waitUntil: "networkidle" })
  await admin.getByTestId("tables-print-qr").click()
  await admin.waitForURL("**/admin/qr?kind=tables")

  const ticket = (label: string) => admin.getByTestId("qr-ticket").filter({ hasText: `Table ${label}` })
  for (const r of rows) await expect(ticket(r.label).locator("img")).toHaveAttribute("alt", new RegExp(`/en/order\\?t=${r.code}$`))

  // One alone: the other tables stay off the paper.
  await admin.getByTestId("qr-roll").locator("> div").filter({ hasText: rows[1].label }).getByTestId("qr-print-one").click()
  expect(await admin.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1)
  await admin.emulateMedia({ media: "print" })
  await expect(ticket(rows[1].label)).toBeVisible()
  await expect(ticket(rows[0].label)).toBeHidden()
  await expect(admin.getByTestId("qr-print-one").first()).toBeHidden()

  // All of them, each inside what the printer can mark.
  await admin.emulateMedia({ media: "screen" })
  await admin.getByRole("button", { name: "Print all" }).click()
  await admin.emulateMedia({ media: "print" })
  for (const r of rows) {
    await expect(ticket(r.label)).toBeVisible()
    const box = (await ticket(r.label).boundingBox())!
    const img = (await ticket(r.label).locator("img").boundingBox())!
    const mm = 96 / 25.4
    expect(box.x + box.width).toBeLessThanOrEqual(43.1 * mm)
    expect(img.x).toBeGreaterThanOrEqual(box.x - 0.5)
    expect(img.x + img.width).toBeLessThanOrEqual(box.x + box.width + 0.5)
  }
  if (process.env.E2E_SHOT) await admin.pdf({ path: process.env.E2E_SHOT.replace(".png", "-qr.pdf"), width: "58mm", height: "200mm" })
})
