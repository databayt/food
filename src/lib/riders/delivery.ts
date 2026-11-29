import "server-only"

import type { Locale } from "@/components/internationalization/config"
import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { db } from "@/lib/db"
import { snapshotName } from "@/lib/order/localize"
import { canRiderComplete } from "@/lib/order/status"
import { TRACKING_TOKEN_PATTERN } from "@/lib/order/token"
import { notifyOrderLater } from "@/lib/whatsapp/order-updates"

/** What the rider's page shows. No phone numbers: the link may be forwarded. */
export type RiderJob = {
  number: number
  firstName: string
  address: string | null
  lat: number | null
  lng: number | null
  note: string | null
  total: number
  /** Cash still to collect at the door; false once paid, or when the guest pays by MoMo. */
  collectCash: boolean
  items: { id: string; name: string; quantity: number; modifiers: string[] }[]
}

/** The job behind a rider link, or null once delivered, cancelled or never valid. */
export async function getRiderJob(token: string, locale: Locale): Promise<RiderJob | null> {
  if (!TRACKING_TOKEN_PATTERN.test(token)) return null
  const order = await db.order.findUnique({
    where: { riderToken: token },
    select: {
      number: true,
      status: true,
      dispatchedAt: true,
      customerName: true,
      deliveryAddress: true,
      deliveryLat: true,
      deliveryLng: true,
      note: true,
      total: true,
      payment: { select: { status: true, method: true } },
      items: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, names: true, quantity: true, modifiers: { select: { optionNames: true } } },
      },
    },
  })
  if (!order || order.status !== "READY" || !order.dispatchedAt) return null
  return {
    number: order.number,
    firstName: order.customerName.trim().split(/\s+/)[0] ?? "",
    address: order.deliveryAddress,
    lat: order.deliveryLat,
    lng: order.deliveryLng,
    note: order.note,
    total: order.total,
    collectCash: order.payment?.method === "CASH" && order.payment.status === "PENDING",
    items: order.items.map((i) => ({
      id: i.id,
      name: snapshotName(i.names, locale),
      quantity: i.quantity,
      modifiers: i.modifiers.map((m) => snapshotName(m.optionNames, locale)),
    })),
  }
}

class StaleError extends Error {}

/**
 * "Delivered": READY → COMPLETED by the rider's token. A cash order is marked
 * paid in the same transaction (the rider just took the money). The token dies
 * with the delivery, so a forwarded link can't be replayed.
 */
export async function completeDelivery(token: string): Promise<ActionResponse<null>> {
  if (!TRACKING_TOKEN_PATTERN.test(token)) return fail("NOT_FOUND")
  const order = await db.order.findUnique({
    where: { riderToken: token },
    select: { id: true, status: true, riderId: true, dispatchedAt: true },
  })
  if (!order || !order.dispatchedAt) return fail("NOT_FOUND")
  if (!canRiderComplete(order.status, "COMPLETED")) return fail("INVALID_TRANSITION")

  try {
    await db.$transaction(async (tx) => {
      const now = new Date()
      const moved = await tx.order.updateMany({
        where: { id: order.id, riderToken: token, status: "READY" },
        data: { status: "COMPLETED", completedAt: now, riderToken: null },
      })
      if (moved.count !== 1) throw new StaleError()
      await tx.orderStatusHistory.create({
        data: { orderId: order.id, from: "READY", to: "COMPLETED", event: "STATUS", riderId: order.riderId, note: "RIDER" },
      })
      const paid = await tx.payment.updateMany({
        where: { orderId: order.id, status: "PENDING", method: "CASH" },
        data: { status: "PAID", paidAt: now },
      })
      if (paid.count === 1) {
        await tx.orderStatusHistory.create({
          data: { orderId: order.id, event: "PAYMENT_PAID", riderId: order.riderId, note: "RIDER cash" },
        })
      }
    })
  } catch (error) {
    if (error instanceof StaleError) return fail("STALE_STATE")
    console.error("[completeDelivery] failed", error)
    return fail("GENERIC")
  }
  notifyOrderLater(order.id, "completed")
  return ok(null)
}
