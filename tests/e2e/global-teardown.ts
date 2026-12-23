import "dotenv/config"

import { db } from "./db"

/** Remove every order and customer created by the e2e suite. */
export default async function globalTeardown() {
  // Alerts the suite caused; the real state raises its own again.
  if (process.env.E2E_STARTED_AT) await db.notification.deleteMany({ where: { createdAt: { gte: new Date(process.env.E2E_STARTED_AT) } } })
  const orders = await db.order.deleteMany({ where: { customerName: { startsWith: "E2E " } } })
  await db.customer.deleteMany({ where: { name: { startsWith: "E2E " }, orders: { none: {} } } })
  // admin.spec.ts rows (items before categories: a category with items can't go).
  const items = await db.menuItem.deleteMany({ where: { slug: { startsWith: "e2e-" } } })
  await db.modifierGroup.deleteMany({ where: { slug: { startsWith: "e2e-" } } })
  await db.menuCategory.deleteMany({ where: { slug: { startsWith: "e2e-" } } })
  // Stock history can't be deleted, so its guard is lifted inside one transaction.
  const stock = { stockItem: { name: { startsWith: "E2E " } } }
  await db.$transaction(async (tx) => {
    const purchases = (await tx.stockMovement.findMany({ where: { ...stock, purchaseId: { not: null } }, select: { purchaseId: true } })).flatMap((m) => m.purchaseId ?? [])
    await tx.$executeRawUnsafe(`ALTER TABLE "stock_movements" DISABLE TRIGGER "stock_movements_locked"`)
    await tx.$executeRawUnsafe(`ALTER TABLE "stock_purchases" DISABLE TRIGGER "stock_purchases_locked"`)
    await tx.recipeLine.deleteMany({ where: stock })
    await tx.stockMovement.deleteMany({ where: stock })
    await tx.stockPurchase.deleteMany({ where: { id: { in: purchases } } })
    await tx.stockItem.deleteMany({ where: stock.stockItem })
    await tx.supplier.deleteMany({ where: stock.stockItem })
    await tx.$executeRawUnsafe(`ALTER TABLE "stock_movements" ENABLE TRIGGER "stock_movements_locked"`)
    await tx.$executeRawUnsafe(`ALTER TABLE "stock_purchases" ENABLE TRIGGER "stock_purchases_locked"`)
  }, { timeout: 30_000 })
  const users = await db.user.deleteMany({ where: { email: { startsWith: "e2e-" } } })
  console.log(`[e2e] cleaned up ${orders.count} test orders, ${items.count} items, ${users.count} staff`)
  await db.$disconnect()
}
