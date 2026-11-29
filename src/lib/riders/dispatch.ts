import "server-only"

import { toLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { getCashierOrder } from "@/components/cashier/queries"
import { riderMessage, type RiderTemplates } from "@/components/cashier/rider-message"
import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { db } from "@/lib/db"
import { generateTrackingToken } from "@/lib/order/token"
import { orderPin } from "@/lib/order/location"
import { BRAND_NAME } from "@/lib/site"
import { notifyOrderLater } from "@/lib/whatsapp/order-updates"
import { riderUrl } from "@/lib/whatsapp/messages"
import { sendWhatsApp } from "@/lib/whatsapp/outbox"

export type DispatchResult = {
  riderName: string
  /** True when Evolution delivered the message to the rider. */
  sent: boolean
  /** wa.me link to the rider's chat with the message prefilled — open it when `sent` is false. */
  fallbackUrl: string | null
}

class StaleStateError extends Error {}

/**
 * One tap: hand a READY delivery to a rider from our own list. Sets the rider,
 * a fresh unguessable link token and `dispatchedAt` (status stays READY), then
 * WhatsApps the rider the job (+ a map pin) and tells the guest. The write is
 * conditional on what the cashier saw, so a double tap or a race is a
 * STALE_STATE, never two riders. `lang` is the staff UI language: the rider
 * message is written in it.
 */
export async function dispatchToRider(args: {
  orderId: string
  riderId: string
  expectedStatus: string
  actorId: string | null
  lang?: string
}): Promise<ActionResponse<DispatchResult>> {
  const { orderId, riderId, expectedStatus, actorId } = args
  if (expectedStatus !== "READY") return fail("INVALID_TRANSITION")

  const rider = await db.rider.findFirst({ where: { id: riderId, active: true }, select: { id: true, name: true, phone: true } })
  if (!rider) return fail("NOT_FOUND")

  const token = generateTrackingToken()
  try {
    await db.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id: orderId, status: "READY", fulfillment: "DELIVERY", dispatchedAt: null },
        data: { riderId: rider.id, riderToken: token, dispatchedAt: new Date() },
      })
      if (updated.count !== 1) throw new StaleStateError()
      await tx.orderStatusHistory.create({ data: { orderId, event: "DISPATCHED", actorId, riderId: rider.id } })
    })
  } catch (error) {
    if (error instanceof StaleStateError) {
      const exists = await db.order.findUnique({ where: { id: orderId }, select: { id: true } })
      return fail(exists ? "STALE_STATE" : "NOT_FOUND")
    }
    console.error("[dispatchToRider] failed", error)
    return fail("GENERIC")
  }

  // From here the order IS dispatched; messaging problems only change `sent`.
  const locale = toLocale(args.lang)
  const [dict, order] = await Promise.all([getDictionary(locale), getCashierOrder(orderId, locale)])
  let sent = false
  let fallbackUrl: string | null = null
  if (order) {
    const text = riderMessage(order, dict.cashier.rider as RiderTemplates, {
      restaurant: BRAND_NAME,
      methodLabel: order.payment ? (dict.enums.paymentMethod as Record<string, string>)[order.payment.method] ?? order.payment.method : "",
      riderUrl: riderUrl(locale, token),
    })
    const pin = orderPin(order)
    const outcome = await sendWhatsApp({
      phone: rider.phone,
      text,
      kind: "rider",
      orderId,
      location: pin ? { lat: pin.lat, lng: pin.lng, name: `#${order.number}` } : undefined,
    })
    sent = outcome.ok
    fallbackUrl = outcome.fallbackUrl
  }
  notifyOrderLater(orderId, "on_the_way")
  return ok({ riderName: rider.name, sent, fallbackUrl })
}

export type RiderOption = { id: string; name: string }

export async function listActiveRiders(): Promise<RiderOption[]> {
  return db.rider.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })
}
