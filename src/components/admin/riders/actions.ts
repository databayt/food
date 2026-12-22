"use server"

import { revalidatePath } from "next/cache"

import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { audit, auditUpdate, staffActor } from "@/lib/audit"
import { db } from "@/lib/db"
import { RESTAURANT_ID } from "@/lib/whatsapp/outbox"

import { adminGuard } from "../guard"
import { firstError } from "../validation"
import { RiderSchema } from "./validation"

export async function saveRider(id: string | null, input: unknown): Promise<ActionResponse<{ id: string }>> {
  const guard = await adminGuard("riders.manage")
  if ("error" in guard) return fail(guard.error)
  const parsed = RiderSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const d = parsed.data

  try {
    const row = await db.$transaction(async (tx) => {
      const actor = staffActor(guard.session)
      if (!id) {
        const created = await tx.rider.create({ data: { ...d, restaurantId: RESTAURANT_ID }, select: { id: true } })
        await audit(tx, actor, { action: "rider.create", entityType: "rider", entityId: created.id, after: { ...d } })
        return created
      }
      const old = await tx.rider.findUnique({ where: { id } })
      const updated = await tx.rider.update({ where: { id }, data: d, select: { id: true } })
      await auditUpdate(tx, actor, { action: "rider.update", entityType: "rider", entityId: id }, { ...old }, { ...d })
      return updated
    })
    // Riders only feed staff screens, not the guest menu: no menu/restaurant cache to expire.
    revalidatePath("/", "layout")
    return ok({ id: row.id })
  } catch (error) {
    console.error("[saveRider] failed", error)
    return fail("GENERIC")
  }
}

/** A rider who ever carried an order is deactivated, so past deliveries keep their name; one who never did is deleted. */
export async function deleteRider(id: string): Promise<ActionResponse<null>> {
  const guard = await adminGuard("riders.manage")
  if ("error" in guard) return fail(guard.error)
  try {
    const found = await db.$transaction(async (tx) => {
      const rider = await tx.rider.findUnique({
        where: { id },
        select: { name: true, phone: true, active: true, _count: { select: { orders: true, history: true } } },
      })
      if (!rider) return false
      const used = rider._count.orders + rider._count.history > 0
      if (used) await tx.rider.update({ where: { id }, data: { active: false } })
      else await tx.rider.delete({ where: { id } })
      await audit(tx, staffActor(guard.session), {
        action: used ? "rider.deactivate" : "rider.delete",
        entityType: "rider",
        entityId: id,
        before: { name: rider.name, phone: rider.phone, active: rider.active },
      })
      return true
    })
    if (!found) return fail("NOT_FOUND")
    revalidatePath("/", "layout")
    return ok(null)
  } catch (error) {
    console.error("[deleteRider] failed", error)
    return fail("GENERIC")
  }
}
