import { expect, test, type Browser } from "@playwright/test"
import bcrypt from "bcryptjs"

import { db } from "./db"
import { openTicket, testCustomer } from "./helpers"

/** Its own people, so sales in other specs never land in this drawer. */
async function person(browser: Browser, role: "CASHIER" | "MANAGER") {
  const stamp = Date.now().toString(36)
  const name = `E2E ${role} ${stamp}`
  const email = `e2e-${role.toLowerCase()}-${stamp}@test.charlesburgers.rw`
  await db.user.create({ data: { name, email, role, passwordHash: await bcrypt.hash("e2e-password-1", 10) } })
  const page = await (await browser.newContext()).newPage()
  await page.goto("/en/login")
  await page.locator("#email").fill(email)
  await page.locator("#password").fill("e2e-password-1")
  await page.getByTestId("login-submit").click()
  await page.waitForURL(/\/en\/cashier/)
  return { page, name }
}

test("@desktop a drawer is opened, sold from, counted short, approved and locked", async ({ browser }) => {
  test.slow() // three people and nine server steps
  const { page: cashier, name } = await person(browser, "CASHIER")
  await cashier.goto("/en/cashier/shift")
  await expect(cashier.getByTestId("open-shift")).toBeDisabled()
  await cashier.getByTestId("opening-cash").fill("10000")
  await cashier.getByTestId("open-shift").click()
  await expect(cashier.getByTestId("open-shift-card")).toBeVisible()

  // One 3,000 cash sale, one 2,000 expense → 11,000 expected.
  await cashier.goto("/en/cashier/pos")
  await cashier.waitForLoadState("networkidle")
  await cashier.locator('[data-pos-item="classic-beef-burger"]').click()
  await openTicket(cashier)
  await cashier.getByTestId("pos-name").fill(testCustomer("Drawer"))
  await cashier.getByTestId("pos-tendered").fill("5000")
  await cashier.getByTestId("pos-charge").click()
  await expect(cashier.getByTestId("pos-done")).toBeVisible()
  await cashier.goto("/en/cashier/shift")
  await cashier.getByTestId("movement-amount").fill("2000")
  await cashier.getByTestId("movement-note").fill("Charcoal")
  await cashier.getByTestId("add-movement").click()
  await expect(cashier.getByTestId("movements")).toContainText("Charcoal")

  // The expected amount is not shown before the count, and closing asks twice.
  await expect(cashier.getByTestId("difference")).toHaveCount(0)
  await cashier.getByTestId("counted-cash").fill("10500")
  await cashier.getByTestId("close-shift").click()
  await cashier.getByTestId("close-shift").click()
  await expect(cashier.getByTestId("difference")).toHaveAttribute("data-value", "-500")
  await cashier.goto("/en/admin/shifts")
  await expect(cashier).toHaveURL(/\/en\/cashier/)

  const { page: manager } = await person(browser, "MANAGER")
  await manager.goto("/en/admin/shifts")
  const card = manager.locator(`[data-testid="shift"][data-user="${name}"]`)
  await expect(card).toContainText("11,000")
  await card.getByTestId("approve-shift").click()
  await expect(card).toHaveAttribute("data-status", "APPROVED")
  await card.locator("summary").click()
  await card.getByTestId("adjust-amount").fill("-500")
  await card.getByTestId("adjust-reason").fill("Wrong change given")
  await card.getByTestId("adjust-shift").click()
  await expect(card.getByTestId("difference")).toHaveAttribute("data-value", "0")
  await manager.goto("/en/admin/staff")
  await expect(manager).toHaveURL(/\/en\/cashier/)

  // The database itself refuses to rewrite an approved shift or a movement.
  const shift = await db.shift.findFirstOrThrow({ where: { userName: name }, include: { movements: true } })
  expect(shift).toMatchObject({ expectedCash: 11000, countedCash: 10500 })
  await expect(db.shift.update({ where: { id: shift.id }, data: { countedCash: 11000 } })).rejects.toThrow(/locked/)
  await expect(db.cashMovement.delete({ where: { id: shift.movements[0]!.id } })).rejects.toThrow(/append-only/)
})
