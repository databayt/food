"use server"

import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { auditUpdate, staffActor } from "@/lib/audit"
import { db } from "@/lib/db"
import { sendTest } from "@/lib/notifications/deliver"
import { mayFollow } from "@/lib/notifications/topics"
import { normalizeRwandaPhone } from "@/lib/order/phone"

import { adminGuard } from "../guard"
import { firstError } from "../validation"
import { AlertsSchema, ReportHourSchema } from "./validation"

/** Seen up to the newest one that was on the screen; later ones still count. */
export async function markSeen(until: string): Promise<ActionResponse<null>> {
  const guard = await adminGuard("admin.view")
  if ("error" in guard) return fail(guard.error)
  const at = new Date(until)
  if (typeof until !== "string" || Number.isNaN(at.getTime()) || at > new Date()) return fail("VALIDATION")
  await db.user.updateMany({ where: { id: guard.session.user.id, OR: [{ notificationsSeenAt: null }, { notificationsSeenAt: { lt: at } }] }, data: { notificationsSeenAt: at } })
  return ok(null)
}

/** WhatsApp alerts, always and only for the person who is signed in. */
export async function saveAlerts(input: unknown): Promise<ActionResponse<null>> {
  const guard = await adminGuard("admin.view")
  if ("error" in guard) return fail(guard.error)
  const parsed = AlertsSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const { id, role } = guard.session.user
  const d = parsed.data
  if (d.topics.some((t) => !mayFollow(role, t))) return fail("FORBIDDEN")
  const data = { notifyPhone: d.phone ? normalizeRwandaPhone(d.phone) : null, notifyLocale: d.locale, notifyTopics: [...new Set(d.topics)], notifyAmounts: d.amounts }
  await db.$transaction(async (tx) => {
    const old = await tx.user.findUniqueOrThrow({ where: { id }, select: { notifyPhone: true, notifyLocale: true, notifyTopics: true, notifyAmounts: true, notifySince: true } })
    // Anything new to follow starts now: no backlog, and nothing meant for the old number.
    const fresh = data.notifyPhone !== old.notifyPhone || data.notifyTopics.some((t) => !old.notifyTopics.includes(t))
    const on = data.notifyPhone !== null && data.notifyTopics.length > 0
    await tx.user.update({ where: { id }, data: { ...data, notifySince: on ? (fresh || !old.notifySince ? new Date() : old.notifySince) : null } })
    if (!on || data.notifyPhone !== old.notifyPhone) await tx.notificationDelivery.deleteMany({ where: { userId: id, status: "WAITING" } })
    await auditUpdate(tx, staffActor(guard.session), { action: "staff.alerts", entityType: "user", entityId: id }, old, data)
  })
  return ok(null)
}

export async function testAlert(): Promise<ActionResponse<null>> {
  const guard = await adminGuard("admin.view")
  if ("error" in guard) return fail(guard.error)
  const me = await db.user.findUnique({ where: { id: guard.session.user.id }, select: { notifyPhone: true, notifyLocale: true } })
  if (!me?.notifyPhone) return fail("PHONE_REQUIRED")
  const sent = await sendTest(me.notifyPhone, me.notifyLocale)
  return sent.ok ? ok(null) : fail("WHATSAPP_NOT_SENT")
}

/** When yesterday's report is announced. For the whole restaurant, so not everyone's to change. */
export async function saveReportHour(hour: unknown): Promise<ActionResponse<null>> {
  const guard = await adminGuard("settings.manage")
  if ("error" in guard) return fail(guard.error)
  const parsed = ReportHourSchema.safeParse(hour)
  if (!parsed.success) return fail("VALIDATION")
  await db.$transaction(async (tx) => {
    const old = await tx.restaurant.findUnique({ where: { id: "default" }, select: { reportHour: true } })
    await tx.restaurant.update({ where: { id: "default" }, data: { reportHour: parsed.data } })
    await auditUpdate(tx, staffActor(guard.session), { action: "settings.update", entityType: "restaurant", entityId: "default" }, { ...old }, { reportHour: parsed.data })
  })
  return ok(null)
}
