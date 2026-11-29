"use server"

import { revalidatePath } from "next/cache"

import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { db } from "@/lib/db"
import { RESTAURANT_ID } from "@/lib/whatsapp/outbox"

import { adminGuard } from "../guard"
import { firstError } from "../validation"
import { RiderSchema } from "./validation"

export async function saveRider(id: string | null, input: unknown): Promise<ActionResponse<{ id: string }>> {
  const guard = await adminGuard()
  if ("error" in guard) return fail(guard.error)
  const parsed = RiderSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const d = parsed.data

  try {
    const row = id
      ? await db.rider.update({ where: { id }, data: d, select: { id: true } })
      : await db.rider.create({ data: { ...d, restaurantId: RESTAURANT_ID }, select: { id: true } })
    // Riders only feed staff screens, not the guest menu: no menu/restaurant cache to expire.
    revalidatePath("/", "layout")
    return ok({ id: row.id })
  } catch (error) {
    console.error("[saveRider] failed", error)
    return fail("GENERIC")
  }
}

/** Past deliveries keep their history (the order's rider link is cleared). */
export async function deleteRider(id: string): Promise<ActionResponse<null>> {
  const guard = await adminGuard()
  if ("error" in guard) return fail(guard.error)
  try {
    await db.rider.delete({ where: { id } })
    revalidatePath("/", "layout")
    return ok(null)
  } catch (error) {
    console.error("[deleteRider] failed", error)
    return fail("GENERIC")
  }
}
