"use server"

import { Prisma } from "@/generated/prisma/client"

import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { audit, auditUpdate, staffActor } from "@/lib/audit"
import { db } from "@/lib/db"
import { notifySoon } from "@/lib/notifications/run"
import { sanitizeInput } from "@/lib/sanitization"

import { adminGuard, revalidateAll } from "../guard"
import { firstError } from "../validation"
import { MoveSchema, ReceiveSchema, RecipeSchema, StockItemSchema, StockRulesSchema, SupplierSchema } from "./validation"

const text = (v: string) => sanitizeInput(v) || null
const num = (v: Prisma.Decimal | null) => (v === null ? null : v.toNumber())
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 40

function handle(error: unknown, label: string) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return fail("STOCK_SKU_TAKEN", { errors: { sku: "STOCK_SKU_TAKEN" } })
    if (error.code === "P2025" || error.code === "P2003") return fail("NOT_FOUND")
  }
  console.error(`[${label}] failed`, error)
  return fail("GENERIC")
}

/** The same form sent twice (a double tap, a retry) is one movement. */
const sentTwice = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"

export async function saveStockItem(id: string | null, input: unknown): Promise<ActionResponse<{ id: string }>> {
  const guard = await adminGuard("inventory.manage")
  if ("error" in guard) return fail(guard.error)
  const parsed = StockItemSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const { opening, ...d } = parsed.data
  const data = { ...d, name: sanitizeInput(d.name), sku: text(d.sku), location: text(d.location), supplierId: d.supplierId || null }
  const actor = staffActor(guard.session)
  try {
    return await db.$transaction(async (tx) => {
      if (id === null) {
        const row = await tx.stockItem.create({ data })
        await audit(tx, actor, { action: "stock.item.create", entityType: "stockItem", entityId: row.id, after: { ...data, opening } })
        if (opening !== null) {
          await tx.stockMovement.create({ data: { stockItemId: row.id, kind: "COUNT", quantity: 0, counted: opening, createdById: actor.id, createdByName: actor.name } })
        }
        return ok({ id: row.id })
      }
      const old = await tx.stockItem.findUnique({ where: { id }, include: { _count: { select: { movements: true, recipes: true } } } })
      if (!old) return fail("NOT_FOUND")
      // Every past quantity and recipe is written in this unit.
      if (old.unit !== d.unit && old._count.movements + old._count.recipes > 0) return fail("STOCK_UNIT_LOCKED", { errors: { unit: "STOCK_UNIT_LOCKED" } })
      await tx.stockItem.update({ where: { id }, data })
      const before = { ...old, avgCost: num(old.avgCost), minStock: num(old.minStock), maxStock: num(old.maxStock), reorderAt: num(old.reorderAt) }
      await auditUpdate(tx, actor, { action: "stock.item.update", entityType: "stockItem", entityId: id }, before, data)
      return ok({ id })
    })
  } catch (error) {
    return handle(error, "saveStockItem")
  }
}

/** Items are never deleted: their history stays. One a recipe still uses can't be put away. */
export async function setStockItemActive(id: string, isActive: boolean): Promise<ActionResponse<null>> {
  const guard = await adminGuard("inventory.manage")
  if ("error" in guard) return fail(guard.error)
  if (!isId(id)) return fail("NOT_FOUND")
  return db.$transaction(async (tx) => {
    const old = await tx.stockItem.findUnique({ where: { id }, select: { isActive: true, _count: { select: { recipes: true } } } })
    if (!old) return fail("NOT_FOUND")
    if (!isActive && old._count.recipes > 0) return fail("STOCK_IN_USE")
    await tx.stockItem.update({ where: { id }, data: { isActive: isActive === true } })
    await auditUpdate(tx, staffActor(guard.session), { action: "stock.item.archive", entityType: "stockItem", entityId: id }, { isActive: old.isActive }, { isActive: isActive === true })
    return ok(null)
  })
}

/** Count, waste, expired, transfer, return to supplier. The database works out the balance. */
export async function moveStock(input: unknown): Promise<ActionResponse<null>> {
  const guard = await adminGuard("inventory.manage")
  if ("error" in guard) return fail(guard.error)
  const parsed = MoveSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const d = parsed.data
  const actor = staffActor(guard.session)
  const count = d.kind === "COUNT"
  const signed = d.kind === "TRANSFER" && d.incoming ? d.quantity : -d.quantity
  try {
    await db.$transaction(async (tx) => {
      const row = await tx.stockMovement.create({
        data: {
          idempotencyKey: d.key,
          stockItemId: d.stockItemId,
          kind: d.kind,
          quantity: count ? 0 : signed,
          counted: count ? d.quantity : null,
          reason: text(d.reason),
          createdById: actor.id,
          createdByName: actor.name,
        },
      })
      await audit(tx, actor, {
        action: "stock.move",
        entityType: "stockItem",
        entityId: d.stockItemId,
        before: { quantity: row.balanceAfter.minus(row.quantity).toNumber() },
        after: { quantity: row.balanceAfter.toNumber(), kind: d.kind },
        reason: row.reason,
      })
    })
    notifySoon("stock")
    return ok(null)
  } catch (error) {
    if (sentTwice(error)) return ok(null)
    return handle(error, "moveStock")
  }
}

export async function receiveStock(input: unknown): Promise<ActionResponse<null>> {
  const guard = await adminGuard("inventory.manage")
  if ("error" in guard) return fail(guard.error)
  const parsed = ReceiveSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const d = parsed.data
  const actor = staffActor(guard.session)
  const by = { createdById: guard.session.user.id, createdByName: actor.name }
  try {
    const res = await db.$transaction(async (tx) => {
      const supplier = d.supplierId ? await tx.supplier.findUnique({ where: { id: d.supplierId }, select: { name: true } }) : null
      if (d.supplierId && !supplier) return fail("NOT_FOUND")
      const purchase = await tx.stockPurchase.create({
        data: { idempotencyKey: d.key, supplierId: d.supplierId || null, supplierName: supplier?.name ?? null, reference: text(d.reference), ...by },
      })
      // Same order everywhere stock rows are locked, so two deliveries can't block each other.
      const lines = [...d.lines].sort((a, b) => (a.stockItemId < b.stockItemId ? -1 : 1))
      await tx.stockMovement.createMany({
        data: lines.map((l) => ({
          stockItemId: l.stockItemId,
          kind: "PURCHASE" as const,
          quantity: l.quantity,
          paid: l.paid,
          expiresOn: l.expiresOn ? new Date(`${l.expiresOn}T00:00:00Z`) : null,
          purchaseId: purchase.id,
          ...by,
        })),
      })
      await audit(tx, actor, { action: "stock.receive", entityType: "stockPurchase", entityId: purchase.id, after: { supplier: supplier?.name ?? null, reference: purchase.reference, lines } })
      return ok(null)
    })
    notifySoon("stock")
    return res
  } catch (error) {
    if (sentTwice(error)) return ok(null)
    return handle(error, "receiveStock")
  }
}

/** Replace what a menu item or an option uses up. Past orders keep what they took. */
export async function saveRecipe(input: unknown): Promise<ActionResponse<null>> {
  const guard = await adminGuard("inventory.manage")
  if ("error" in guard) return fail(guard.error)
  const parsed = RecipeSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const { target, lines } = parsed.data
  const isItem = "menuItemId" in target
  const entity = isItem ? { entityType: "menuItem", entityId: target.menuItemId } : { entityType: "modifierOption", entityId: target.modifierOptionId }
  try {
    await db.$transaction(async (tx) => {
      const old = await tx.recipeLine.findMany({ where: target, include: { stockItem: { select: { name: true } } } })
      const names = await tx.stockItem.findMany({ where: { id: { in: lines.map((l) => l.stockItemId) } }, select: { id: true, name: true } })
      await tx.recipeLine.deleteMany({ where: target })
      await tx.recipeLine.createMany({ data: lines.map((l) => ({ ...target, ...l })) })
      const listed = (rows: { name: string; quantity: number }[]) => ({ recipe: rows.map((r) => `${r.name}: ${r.quantity}`).sort() })
      await auditUpdate(
        tx,
        staffActor(guard.session),
        { action: "stock.recipe", ...entity },
        listed(old.map((l) => ({ name: l.stockItem.name, quantity: l.quantity.toNumber() }))),
        listed(lines.map((l) => ({ name: names.find((n) => n.id === l.stockItemId)?.name ?? l.stockItemId, quantity: l.quantity })))
      )
    })
    return ok(null)
  } catch (error) {
    return handle(error, "saveRecipe")
  }
}

/** When stock is taken, and whether running out hides an item. The owner's or an admin's call. */
export async function saveStockRules(input: unknown): Promise<ActionResponse<null>> {
  const guard = await adminGuard("settings.manage")
  if ("error" in guard) return fail(guard.error)
  const parsed = StockRulesSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const data = { stockDeductAt: parsed.data.deductAt, stockAutoHide: parsed.data.autoHide }
  try {
    await db.$transaction(async (tx) => {
      const old = await tx.restaurant.findUniqueOrThrow({ where: { id: "default" }, select: { stockDeductAt: true, stockAutoHide: true, stockStartedAt: true } })
      await tx.restaurant.update({ where: { id: "default" }, data: { ...data, stockStartedAt: data.stockDeductAt ? (old.stockStartedAt ?? new Date()) : null } })
      await auditUpdate(tx, staffActor(guard.session), { action: "stock.rules", entityType: "restaurant", entityId: "default" }, old, data)
    })
  } catch (error) {
    return handle(error, "saveStockRules")
  }
  revalidateAll()
  return ok(null)
}

export async function saveSupplier(id: string | null, input: unknown): Promise<ActionResponse<null>> {
  const guard = await adminGuard("inventory.manage")
  if ("error" in guard) return fail(guard.error)
  const parsed = SupplierSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const d = parsed.data
  const data = { name: sanitizeInput(d.name), phone: text(d.phone), note: text(d.note), isActive: d.isActive }
  try {
    await db.$transaction(async (tx) => {
      const old = id ? await tx.supplier.findUniqueOrThrow({ where: { id } }) : null
      const row = id ? await tx.supplier.update({ where: { id }, data }) : await tx.supplier.create({ data })
      const entry = { action: old ? "stock.supplier.update" : "stock.supplier.create", entityType: "supplier", entityId: row.id }
      if (old) await auditUpdate(tx, staffActor(guard.session), entry, old, data)
      else await audit(tx, staffActor(guard.session), { ...entry, after: data })
    })
    return ok(null)
  } catch (error) {
    return handle(error, "saveSupplier")
  }
}
