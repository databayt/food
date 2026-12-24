"use server"

import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { auditUpdate, staffActor } from "@/lib/audit"
import { db } from "@/lib/db"
import { normalizeRwandaPhone } from "@/lib/order/phone"
import { linkQr } from "@/lib/whatsapp/evolution"

import { adminGuard, revalidateAll } from "../guard"
import { firstError } from "../validation"
import { SettingsSchema } from "./validation"

export async function updateSettings(input: unknown): Promise<ActionResponse<null>> {
  const guard = await adminGuard("settings.manage")
  if ("error" in guard) return fail(guard.error)

  const parsed = SettingsSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const d = parsed.data

  const data = {
    name: d.name,
    logoUrl: d.logoUrl || null,
    phone: d.phone ? normalizeRwandaPhone(d.phone) : null,
    whatsappNumber: d.whatsappNumber ? normalizeRwandaPhone(d.whatsappNumber) : null,
    momoCode: d.momoCode || null,
    tiktok: d.tiktok || null,
    address: d.address || null,
    isOpen: d.isOpen,
    pickupEnabled: d.pickupEnabled,
    deliveryEnabled: d.deliveryEnabled,
    deliveryFee: d.deliveryFee,
    cashEnabled: d.cashEnabled,
    momoEnabled: d.momoEnabled,
  }
  await db.$transaction(async (tx) => {
    const old = await tx.restaurant.findUnique({ where: { id: "default" } })
    await tx.restaurant.upsert({ where: { id: "default" }, update: data, create: { id: "default", ...data } })
    await auditUpdate(tx, staffActor(guard.session), { action: "settings.update", entityType: "restaurant", entityId: "default" }, { ...old }, data)
  })
  revalidateAll()
  return ok(null)
}

/** The QR that links the restaurant's WhatsApp. Whoever scans it becomes the inbox, so only those who manage settings see it. */
export async function whatsappQr(): Promise<ActionResponse<{ qr: string | null }>> {
  const guard = await adminGuard("settings.manage")
  if ("error" in guard) return fail(guard.error)
  const { ok: reached, qr } = await linkQr()
  return reached ? ok({ qr }) : fail("NETWORK")
}
