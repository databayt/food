"use server"

import { Prisma } from "@/generated/prisma/client"

import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { audit, auditUpdate, staffActor } from "@/lib/audit"
import { db } from "@/lib/db"

import type { StaffSession } from "@/lib/auth"

import { adminGuard, revalidateAll } from "../guard"
import { firstError, splitTranslations } from "../validation"
import { ItemSchema } from "./validation"

const IdSchema = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length <= 40 ? v : null)

/** Key order must not read as a change. */
const sorted = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))

async function writeItem(id: string | null, input: unknown): Promise<ActionResponse<{ id: string }>> {
  const guard = await adminGuard("menu.manage")
  if ("error" in guard) return fail(guard.error)

  const parsed = ItemSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const d = parsed.data
  const { upserts, deletes } = splitTranslations(d.translations)

  try {
    const item = await db.$transaction(async (tx) => {
      const base = {
        slug: d.slug,
        categoryId: d.categoryId,
        price: d.price,
        imageUrl: d.imageUrl || null,
        sortOrder: d.sortOrder,
        isAvailable: d.isAvailable,
        isNew: d.isNew,
        pausedUntil: d.pausedUntil,
        availableFrom: d.availableFrom,
        availableTo: d.availableTo,
        availableDays: d.availableDays,
        ignoreStock: d.ignoreStock,
      }
      const old = id ? await tx.menuItem.findUnique({ where: { id }, include: { translations: true, modifierGroups: { orderBy: { sortOrder: "asc" } } } }) : null
      const row = id
        ? await tx.menuItem.update({ where: { id }, data: { ...base, source: "STAFF" } })
        : await tx.menuItem.create({ data: { ...base, source: "STAFF" } })

      await tx.menuItemTranslation.deleteMany({ where: { itemId: row.id, locale: { in: deletes } } })
      for (const t of upserts) {
        await tx.menuItemTranslation.upsert({
          where: { itemId_locale: { itemId: row.id, locale: t.locale } },
          update: { name: t.name, description: t.description },
          create: { itemId: row.id, locale: t.locale, name: t.name, description: t.description },
        })
      }
      await tx.menuItemModifierGroup.deleteMany({ where: { itemId: row.id } })
      if (d.groupIds.length > 0) {
        await tx.menuItemModifierGroup.createMany({
          data: [...new Set(d.groupIds)].map((groupId, i) => ({ itemId: row.id, groupId, sortOrder: i })),
        })
      }
      const groupIds = [...new Set(d.groupIds)]
      const names = Object.fromEntries(upserts.map((t) => [t.locale, { name: t.name, description: t.description ?? null }]))
      const entry = { action: old ? "menu.item.update" : "menu.item.create", entityType: "menuItem", entityId: row.id }
      const actor = staffActor(guard.session)
      if (old) {
        const oldNames = Object.fromEntries(old.translations.map((t) => [t.locale, { name: t.name, description: t.description }]))
        await auditUpdate(tx, actor, entry, { ...old, names: sorted(oldNames), groupIds: old.modifierGroups.map((g) => g.groupId) }, { ...base, names: sorted(names), groupIds })
      } else await audit(tx, actor, { ...entry, after: { ...base, names, groupIds } })
      return row
    })
    revalidateAll()
    return ok({ id: item.id })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") return fail("SLUG_TAKEN", { errors: { slug: "SLUG_TAKEN" } })
      if (error.code === "P2025") return fail("NOT_FOUND")
      if (error.code === "P2003") return fail("VALIDATION")
    }
    console.error("[writeItem] failed", error)
    return fail("GENERIC")
  }
}

/**
 * Editing an item never touches past orders — they carry their own name and
 * price snapshots. Price changes apply to new orders only.
 */
export async function createItem(input: unknown) {
  return writeItem(null, input)
}

export async function updateItem(id: string, input: unknown) {
  const itemId = IdSchema(id)
  if (!itemId) return fail("NOT_FOUND")
  return writeItem(itemId, input)
}

async function setFlag(session: StaffSession, id: string, field: "isAvailable" | "isArchived", value: boolean): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const old = await tx.menuItem.findUnique({ where: { id }, select: { isAvailable: true, isArchived: true, pausedUntil: true } })
    if (!old) return false
    // Switching it on means now: a pause still running ends too.
    const data = field === "isAvailable" && value ? { isAvailable: true, pausedUntil: null } : { [field]: value }
    await tx.menuItem.update({ where: { id }, data })
    const action = field === "isAvailable" ? "menu.item.availability" : "menu.item.archive"
    await auditUpdate(tx, staffActor(session), { action, entityType: "menuItem", entityId: id }, old, data)
    return true
  })
}

/** Day-to-day "sold out" switch — no deletion. */
export async function setItemAvailability(id: string, isAvailable: boolean): Promise<ActionResponse<null>> {
  const guard = await adminGuard("menu.manage")
  if ("error" in guard) return fail(guard.error)
  const itemId = IdSchema(id)
  if (!itemId) return fail("NOT_FOUND")
  if (!(await setFlag(guard.session, itemId, "isAvailable", isAvailable === true))) return fail("NOT_FOUND")
  revalidateAll()
  return ok(null)
}

/** Archive hides an item from the menu while keeping it for order history. */
export async function setItemArchived(id: string, isArchived: boolean): Promise<ActionResponse<null>> {
  const guard = await adminGuard("menu.manage")
  if ("error" in guard) return fail(guard.error)
  const itemId = IdSchema(id)
  if (!itemId) return fail("NOT_FOUND")
  if (!(await setFlag(guard.session, itemId, "isArchived", isArchived === true))) return fail("NOT_FOUND")
  revalidateAll()
  return ok(null)
}
