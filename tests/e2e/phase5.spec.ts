import { expect, test, type Browser, type Page } from "@playwright/test"

import { addBurgerWithCheese, db, fillCheckout, goToCheckout, openTicket, staffPage, testCustomer } from "./helpers"

/**
 * Stock and recipes, on an item and ingredients of their own. The restaurant's
 * stock switch is global, but only items with a recipe react to it.
 */
const stamp = Date.now().toString(36)
const SLUG = `e2e-stock-${stamp}`
const BUN = `E2E Bun ${stamp}`
const BEEF = `E2E Beef ${stamp}`
let menuItemId = ""
let bunId = ""
/** A second item with no recipe of its own, only an option that uses cheese. */
const PLAIN = `${SLUG}-plain`
let plain = { itemId: "", optionId: "", cheeseId: "" }

type Status = "NEW" | "CONFIRMED" | "PREPARING" | "COMPLETED" | "CANCELLED"

async function order(quantity: number, status: Status = "NEW", at = new Date(), withOption = false) {
  const token = crypto.randomUUID()
  const { id } = await db.order.create({
    data: {
      publicToken: token,
      idempotencyKey: token,
      status,
      fulfillment: "PICKUP",
      customerName: testCustomer("Stock"),
      subtotal: 4_000 * quantity,
      deliveryFee: 0,
      total: 4_000 * quantity,
      createdAt: at,
      placedAt: at,
      items: { create: { menuItemId: withOption ? plain.itemId : menuItemId, ...(withOption ? { modifiers: { create: { modifierOptionId: plain.optionId, groupNames: { en: "Extras" }, optionNames: { en: "Cheese" }, price: 0 } } } : {}), names: { en: "Stock burger" }, unitPrice: 4_000, quantity, lineTotal: 4_000 * quantity } },
      payment: { create: { method: "CASH", amount: 4_000 * quantity, status: "PAID", paidAt: at } },
    },
  })
  return id
}
const move = (id: string, status: Status) => db.order.update({ where: { id }, data: { status, ...(status === "PREPARING" ? { preparingAt: new Date() } : {}) } })
const buns = async () => Number((await db.stockItem.findUniqueOrThrow({ where: { id: bunId } })).quantity)
const cheese = async () => Number((await db.stockItem.findUniqueOrThrow({ where: { id: plain.cheeseId } })).quantity)
const taken = (orderId: string) => db.stockMovement.findMany({ where: { orderId, stockItemId: bunId }, orderBy: { createdAt: "asc" } })

async function record(page: Page, kind: string, quantity: string, reason = "") {
  await page.goto(`/en/admin/stock/${bunId}`)
  await page.getByTestId("move-kind").selectOption(kind)
  await page.getByTestId("move-quantity").fill(quantity)
  await page.getByTestId("move-reason").fill(reason)
  await page.getByTestId("move-save").click()
  await expect(page.getByTestId("move-quantity")).toHaveValue("")
}

/** The same answer for a guest and for the till. */
async function expectSoldOut(browser: Browser, soldOut: boolean) {
  const guest = await (await browser.newContext()).newPage()
  await guest.goto("/en/order")
  const card = guest.locator(`[data-item="${SLUG}"]`)
  await expect(card).toBeVisible()
  await expect(card.getByText("Sold out"))[soldOut ? "toBeVisible" : "toHaveCount"](...((soldOut ? [] : [0]) as [never]))
  const till = await staffPage(browser, "cashier")
  await till.goto("/en/cashier/pos")
  await expect(till.locator(`[data-pos-item="${SLUG}"]`).getByText("Sold out")).toHaveCount(soldOut ? 1 : 0)
  await guest.context().close()
  await till.context().close()
}

test.describe.serial("@desktop stock and recipes", () => {
  test.beforeAll(async () => {
    const category = await db.menuCategory.findFirstOrThrow({ where: { isActive: true }, orderBy: { sortOrder: "asc" } })
    const item = await db.menuItem.create({
      data: { slug: SLUG, categoryId: category.id, price: 4_000, sortOrder: 999, translations: { create: ["en", "rw", "ar"].map((locale) => ({ locale, name: `E2E Stock burger ${stamp}` })) } },
    })
    menuItemId = item.id
    const names = (name: string) => ({ create: ["en", "rw", "ar"].map((locale) => ({ locale, name })) })
    const group = await db.modifierGroup.create({
      data: { slug: `e2e-extras-${stamp}`, translations: names("E2E Extras"), options: { create: { slug: `e2e-cheese-${stamp}`, translations: names("E2E Extra cheese") } } },
      include: { options: true },
    })
    const other = await db.menuItem.create({
      data: { slug: PLAIN, categoryId: category.id, price: 4_000, sortOrder: 999, translations: names(`E2E Plain ${stamp}`), modifierGroups: { create: { groupId: group.id } } },
    })
    const slices = await db.stockItem.create({ data: { name: `E2E Cheese ${stamp}`, unit: "PIECE", recipes: { create: { modifierOptionId: group.options[0]!.id, quantity: 1 } } } })
    await db.stockMovement.create({ data: { stockItemId: slices.id, kind: "COUNT", quantity: 0, counted: 2 } })
    plain = { itemId: other.id, optionId: group.options[0]!.id, cheeseId: slices.id }
  })
  test.afterAll(async () => {
    await db.restaurant.update({ where: { id: "default" }, data: { stockDeductAt: null, stockStartedAt: null, stockAutoHide: true } })
  })

  test("a manager's screens set up stock, a recipe and the rule", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    await page.goto("/en/admin/stock/new")
    await page.getByTestId("stock-name").fill(BUN)
    await page.getByTestId("stock-unit").selectOption("PIECE")
    await page.getByTestId("stock-opening").fill("3")
    await page.getByTestId("stock-cost").fill("200")
    await page.getByTestId("save-stock-item").click()
    await page.waitForURL(/\/admin\/stock\/(?!new)[\w-]+$/)
    bunId = page.url().split("/").pop()!
    await expect(page.getByTestId("stock-quantity")).toContainText("3")

    // Bought by the kilo, used by the gram, priced per kilo.
    await page.goto("/en/admin/stock/new")
    await page.getByTestId("stock-name").fill(BEEF)
    await page.getByTestId("stock-opening").fill("10000")
    await page.getByTestId("stock-cost").fill("8000")
    await page.getByTestId("save-stock-item").click()
    await page.waitForURL(/\/admin\/stock\/(?!new)[\w-]+$/)
    await expect(page.getByTestId("stock-quantity")).toContainText("10 kg")
    expect(Number((await db.stockItem.findFirstOrThrow({ where: { name: BEEF } })).avgCost)).toBe(8)

    await page.goto(`/en/admin/menu/${menuItemId}`)
    for (const [i, name, quantity] of [[0, BUN, "1"], [1, BEEF, "150"]] as const) {
      await page.getByTestId("recipe-add").click()
      await page.getByTestId("recipe-item").nth(i).selectOption({ label: name })
      await page.getByTestId("recipe-quantity").nth(i).fill(quantity)
    }
    // 200 for the bun + 150 g at 8 a gram.
    await expect(page.getByTestId("recipe-cost")).toContainText("1,400")
    await expect(page.getByTestId("recipe-cost")).toContainText("2,600")
    await expect(page.getByTestId("recipe-portions")).toContainText("3")
    await page.getByTestId("recipe-save").click()
    await expect.poll(() => db.recipeLine.count({ where: { menuItemId } })).toBe(2)

    await page.goto("/en/admin/stock")
    await page.getByTestId("deduct-at").selectOption("PREPARING")
    await page.getByTestId("save-rules").click()
    await expect.poll(async () => (await db.restaurant.findUniqueOrThrow({ where: { id: "default" } })).stockDeductAt).toBe("PREPARING")
    expect(await db.auditLog.count({ where: { action: "stock.item.create", entityId: bunId } })).toBe(1)
    await expectSoldOut(browser, false)
  })

  test("an order takes its ingredients once, however often it is asked", async () => {
    const id = await order(2)
    expect(await buns()).toBe(3)
    await move(id, "PREPARING")
    expect(await buns()).toBe(1)
    await Promise.all([1, 2, 3, 4].map(() => db.$executeRaw`SELECT stock_apply(${id})`))
    await db.$executeRaw`SELECT stock_apply_missed()`
    await move(id, "COMPLETED")
    expect(await buns()).toBe(1)
    const rows = await taken(id)
    expect(rows).toHaveLength(1)
    expect([Number(rows[0]!.quantity), Number(rows[0]!.balanceAfter), Number(rows[0]!.unitCost)]).toEqual([-2, 1, 200])
    // Even two that skip the function can't both be written.
    await expect(db.stockMovement.create({ data: { stockItemId: bunId, kind: "SALE", quantity: -1, orderId: id, orderItemId: rows[0]!.orderItemId } })).rejects.toThrow()
    await expect(db.stockMovement.delete({ where: { id: rows[0]!.id } })).rejects.toThrow(/append-only/)
    await expect(db.stockItem.update({ where: { id: bunId }, data: { quantity: 50 } })).rejects.toThrow(/only through a movement/)
  })

  test("more than is left is refused at the till and at the checkout", async ({ browser }) => {
    const till = await staffPage(browser, "cashier")
    await till.goto("/en/cashier/pos")
    const tile = till.locator(`[data-pos-item="${SLUG}"]`)
    await tile.click()
    await tile.click()
    const before = await db.order.count()
    await openTicket(till)
    await till.getByTestId("pos-tendered").fill("10000")
    await till.getByTestId("pos-charge").click()
    await expect(till.getByText("There isn’t enough left for that quantity")).toBeVisible()
    await expect(till.getByTestId("pos-line")).toHaveCount(1)
    await till.getByTestId("pos-clear").click()

    // A guest who took the last one to checkout, just after somebody else ordered it.
    const guest = await (await browser.newContext()).newPage()
    const name = testCustomer("Too late")
    await guest.goto("/en/order")
    await addBurgerWithCheese(guest)
    await guest.locator(`[data-item="${SLUG}"]`).click()
    if (await guest.getByTestId("add-to-order").isVisible().catch(() => false)) await guest.getByTestId("add-to-order").click()
    await goToCheckout(guest)
    await fillCheckout(guest, { name })
    const last = await order(1)
    await guest.getByTestId("place-order").click()
    await expect(guest.getByText("There isn’t enough left for that quantity").first()).toBeVisible()
    expect(await db.order.count({ where: { customerName: name } })).toBe(0)
    expect(await db.order.count()).toBeGreaterThanOrEqual(before)

    // The open order already holds the last bun.
    await expectSoldOut(browser, true)
    await move(last, "PREPARING")
    expect(await buns()).toBe(0)
  })

  test("running out warns, and a delivery puts the item back by itself", async ({ browser }) => {
    await expectSoldOut(browser, true)
    const page = await staffPage(browser, "admin")
    await page.goto("/en/admin/stock")
    await expect(page.getByTestId("stock-warnings").first()).toBeVisible()
    await expect(page.locator(`[data-testid="stock-row"][data-name="${BUN}"] [data-alert="OUT"]`)).toBeVisible()
    await page.goto("/en/admin/menu")
    await expect(page.getByTestId("off-reason").first()).toContainText("Out of stock")
    // Worked out, not switched: nobody has to turn it back on.
    expect((await db.menuItem.findUniqueOrThrow({ where: { id: menuItemId } })).isAvailable).toBe(true)

    await page.goto("/en/admin/stock/receive")
    await page.getByTestId("receive-item").selectOption({ label: BUN })
    await page.getByTestId("receive-quantity").fill("5")
    await page.getByTestId("receive-paid").fill("1500")
    await page.getByTestId("receive-expires").fill("2020-01-01")
    await page.getByTestId("receive-save").click()
    await page.waitForURL(/\/admin\/stock$/)
    await expect(page.locator(`[data-testid="stock-row"][data-name="${BUN}"] [data-alert="EXPIRED"]`)).toBeVisible()
    const item = await db.stockItem.findUniqueOrThrow({ where: { id: bunId } })
    expect([Number(item.quantity), Number(item.avgCost)]).toEqual([5, 300])
    await expectSoldOut(browser, false)
  })

  test("cancelled before the kitchen gives back, after it doesn't", async () => {
    await db.restaurant.update({ where: { id: "default" }, data: { stockDeductAt: "CONFIRMED" } })
    const early = await order(2, "CONFIRMED")
    expect(await buns()).toBe(3)
    await move(early, "CANCELLED")
    expect(await buns()).toBe(5)
    await db.$executeRaw`SELECT stock_apply(${early})`
    expect((await taken(early)).map((m) => m.kind)).toEqual(["SALE", "SALE_RETURN"])

    const late = await order(1, "CONFIRMED")
    await move(late, "PREPARING")
    await move(late, "CANCELLED")
    expect(await buns()).toBe(4)
    await db.restaurant.update({ where: { id: "default" }, data: { stockDeductAt: "PREPARING" } })
  })

  test("an option uses its own ingredient, and sells out alone", async ({ browser }) => {
    const option = async () => {
      const guest = await (await browser.newContext()).newPage()
      await guest.goto("/en/order")
      await guest.locator(`[data-item="${PLAIN}"]`).click()
      return guest.getByRole("dialog").getByRole("radio", { name: "E2E Extra cheese" })
    }
    await move(await order(1, "NEW", new Date(), true), "PREPARING")
    expect(await cheese()).toBe(1)
    await expect(await option()).toBeEnabled()
    await move(await order(1, "NEW", new Date(), true), "PREPARING")
    expect(await cheese()).toBe(0)
    // The item can still be opened and ordered without it.
    await expect(await option()).toBeDisabled()
  })

  test("a stock row somebody holds never stops a sale, and the order is caught up after", async () => {
    await db.stockMovement.create({ data: { stockItemId: plain.cheeseId, kind: "PURCHASE", quantity: 5 } })
    const id = await order(1, "NEW", new Date(), true)
    let locked = () => {}
    const ready = new Promise<void>((resolve) => (locked = resolve))
    let release = () => {}
    const done = new Promise<void>((resolve) => (release = resolve))
    const holder = db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM stock_items WHERE id = ${plain.cheeseId} FOR UPDATE`
        locked()
        await done
      },
      { timeout: 30_000 }
    )
    await ready
    await move(id, "PREPARING")
    const saved = await db.order.findUniqueOrThrow({ where: { id } })
    expect([saved.status, saved.stockAt, await db.stockMovement.count({ where: { orderId: id } })]).toEqual(["PREPARING", null, 0])
    release()
    await holder
    await db.$queryRaw`SELECT stock_apply_missed() AS done`
    expect(await cheese()).toBe(4)
    expect((await db.order.findUniqueOrThrow({ where: { id } })).stockAt).not.toBeNull()
  })

  test("orders from before the switch-on are left alone", async () => {
    const { stockStartedAt } = await db.restaurant.findUniqueOrThrow({ where: { id: "default" } })
    const id = await order(1, "NEW", new Date(stockStartedAt!.getTime() - 60_000), true)
    await move(id, "PREPARING")
    await db.$queryRaw`SELECT stock_apply_missed() AS done`
    expect(await db.stockMovement.count({ where: { orderId: id } })).toBe(0)
  })

  test("counts, waste, transfers and returns keep who, why and what was left", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    await record(page, "WASTE", "1", "Dropped on the floor")
    expect(await buns()).toBe(3)
    await record(page, "COUNT", "2")
    expect(await buns()).toBe(2)
    const [count, waste] = await db.stockMovement.findMany({ where: { stockItemId: bunId, kind: { in: ["WASTE", "COUNT"] }, opening: false }, orderBy: { createdAt: "desc" } })
    expect([Number(count!.quantity), Number(count!.counted), count!.createdByName]).toEqual([-1, 2, "Test Admin"])
    expect(waste!.reason).toBe("Dropped on the floor")
    await record(page, "TRANSFER", "1", "To the other branch")
    expect(await buns()).toBe(1)
    await record(page, "SUPPLIER_RETURN", "1", "Stale")
    expect(await buns()).toBe(0)
    await page.reload()
    await expect(page.getByTestId("stock-history")).toContainText("Dropped on the floor")
    await page.goto(`/en/admin/stock/history?item=${bunId}&kind=WASTE`)
    await expect(page.locator("[data-kind]")).toHaveCount(1)
    // Used in a recipe: it can't be put away.
    await page.goto(`/en/admin/stock/${bunId}`)
    await expect(page.getByRole("button", { name: "Archive" })).toHaveCount(0)
  })

  test("a supplier is added and offered on a delivery", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    await page.goto("/en/admin/stock/suppliers", { waitUntil: "networkidle" })
    await page.getByRole("button", { name: "Add supplier" }).click()
    await page.locator("#sup-name-null").fill(`E2E Bakery ${stamp}`)
    await page.locator("#sup-name-null").locator("xpath=ancestor::section").getByRole("button", { name: "Save" }).click()
    await expect.poll(() => db.supplier.count({ where: { name: `E2E Bakery ${stamp}` } })).toBe(1)
    await page.goto("/en/admin/stock/receive")
    await expect(page.locator("#receive-supplier")).toContainText(`E2E Bakery ${stamp}`)
  })

  test("the counter can't open stock", async ({ browser }) => {
    const page = await staffPage(browser, "cashier")
    for (const path of ["", "/new", `/${bunId}`, "/receive", "/history", "/suppliers"]) {
      await page.goto(`/en/admin/stock${path}`)
      expect(page.url(), path).not.toContain("/admin/stock")
    }
  })

  test("hours and pauses close an item, and it says when it is sold", async ({ browser }) => {
    const page = await staffPage(browser, "admin")
    await page.goto(`/en/admin/menu/${menuItemId}`)
    await page.waitForLoadState("networkidle") // typed before React is ready, the hours would be lost
    // A one-minute window that is never now.
    const hour = String((new Date().getUTCHours() + 2 + 12) % 24).padStart(2, "0")
    await page.locator("#availableFrom").fill(`${hour}:00`)
    await page.locator("#availableTo").fill(`${hour}:01`)
    await page.getByTestId("save-item").click()
    await expect.poll(async () => (await db.menuItem.findUniqueOrThrow({ where: { id: menuItemId } })).availableFrom).toBe(Number(hour) * 60)
    const guest = await (await browser.newContext()).newPage()
    await guest.goto("/en/order")
    await expect(guest.locator(`[data-item="${SLUG}"]`)).toContainText(`${hour}:00–${hour}:01`)

    // Paused for an hour: off now, and back by itself.
    await db.stockMovement.create({ data: { stockItemId: bunId, kind: "COUNT", quantity: 0, counted: 9 } })
    await page.reload({ waitUntil: "networkidle" })
    await page.locator("#availableFrom").fill("")
    await page.locator("#availableTo").fill("")
    const kigali = (hours: number) => new Date(Date.now() + (2 + hours) * 3_600_000).toISOString().slice(0, 16)
    await page.locator("#pausedUntil").fill(kigali(1))
    await page.getByTestId("save-item").click()
    await expect.poll(async () => (await db.menuItem.findUniqueOrThrow({ where: { id: menuItemId } })).pausedUntil?.toISOString().slice(0, 16)).toBe(new Date(Date.now() + 3_600_000).toISOString().slice(0, 16))
    await expectSoldOut(browser, true)
  })

  test("reports show the cost of what was sold", async ({ browser }) => {
    // 2003: a year no other test or real order touches.
    await db.restaurant.update({ where: { id: "default" }, data: { stockStartedAt: new Date("2003-01-01T00:00:00Z") } })
    await order(1, "COMPLETED", new Date("2003-05-05T10:00:00Z"))
    const page = await staffPage(browser, "admin")
    await page.goto("/en/admin/reports?period=year&date=2003")
    // One bun at 300 + 150 g of beef at 8.
    await expect(page.getByTestId("cogs")).toContainText("1,500")
    await expect(page.getByTestId("gross-profit")).toContainText("2,500")
    await expect(page.getByTestId("operating-profit")).toContainText("Not recorded")

    // A second sale whose cost nobody knows: only the known part is claimed.
    await db.restaurant.update({ where: { id: "default" }, data: { stockDeductAt: null } })
    await order(1, "COMPLETED", new Date("2003-05-05T11:00:00Z"))
    await page.reload()
    await expect(page.getByText("Margin on the 50% of sales")).toBeVisible()
    await expect(page.getByTestId("margin-known")).toContainText("2,500")
    await expect(page.getByTestId("gross-profit")).not.toContainText("RWF")

    await page.goto("/en/admin/reports?period=day")
    await expect(page.getByText(BUN)).toBeVisible()
  })
})
