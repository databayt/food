import "server-only"

import type { Locale } from "@/components/internationalization/config"
import { expireUnpaidOrders, refreshPendingAttempts } from "@/components/order/payment/settle"
import { db } from "@/lib/db"
import { snapshotName } from "@/lib/order/localize"
import { TRACKING_TOKEN_PATTERN } from "@/lib/order/token"

import type { TrackedOrder } from "./types"

/**
 * Re-read an in-flight MoMo prompt from MTN, so a missed callback still
 * settles (and a paid order is placed); then give up on one nobody paid.
 */
async function settlePendingMomo(token: string) {
  try {
    const order = await db.order.findUnique({
      where: { publicToken: token },
      select: { id: true, status: true, payment: { select: { id: true, status: true, method: true } } },
    })
    if (!order?.payment || order.payment.status !== "PENDING" || order.payment.method !== "MOMO") return
    await refreshPendingAttempts(order.payment.id)
    if (order.status === "AWAITING_PAYMENT") await expireUnpaidOrders(order.id)
  } catch (error) {
    console.error("[track] momo refresh failed", error)
  }
}

/**
 * Look up an order by its unguessable tracking token. The `select` is the
 * privacy boundary: phone, address and customer id are never read here.
 */
export async function getTrackedOrder(token: string, locale: Locale): Promise<TrackedOrder | null> {
  if (!TRACKING_TOKEN_PATTERN.test(token)) return null
  await settlePendingMomo(token)
  const order = await db.order.findUnique({
    where: { publicToken: token },
    select: {
      number: true,
      status: true,
      fulfillment: true,
      customerName: true,
      createdAt: true,
      updatedAt: true,
      dispatchedAt: true,
      tableLabel: true,
      rider: { select: { name: true } },
      placedAt: true,
      subtotal: true,
      deliveryFee: true,
      total: true,
      payment: {
        select: {
          method: true,
          status: true,
          reference: true,
          claimedAt: true,
          claimDeniedAt: true,
          attempts: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, reason: true, createdAt: true } },
        },
      },
      items: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          names: true,
          quantity: true,
          lineTotal: true,
          note: true,
          modifiers: { select: { optionNames: true } },
        },
      },
    },
  })
  if (!order) return null
  return {
    number: order.number,
    status: order.status,
    fulfillment: order.fulfillment,
    firstName: order.customerName.split(" ")[0] ?? "",
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    dispatchedAt: order.dispatchedAt?.toISOString() ?? null,
    riderFirstName: order.rider?.name.trim().split(/\s+/)[0] ?? null,
    tableLabel: order.tableLabel,
    placed: order.placedAt !== null,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    total: order.total,
    payment: order.payment && {
      method: order.payment.method,
      status: order.payment.status,
      reference: order.payment.status === "PAID" ? order.payment.reference : null,
      attempt: order.payment.attempts[0]
        ? { ...order.payment.attempts[0], createdAt: order.payment.attempts[0].createdAt.toISOString() }
        : null,
      claim: order.payment.claimedAt ? { denied: order.payment.claimDeniedAt !== null } : null,
    },
    items: order.items.map((i) => ({
      id: i.id,
      name: snapshotName(i.names, locale),
      quantity: i.quantity,
      lineTotal: i.lineTotal,
      note: i.note,
      modifiers: i.modifiers.map((m) => snapshotName(m.optionNames, locale)),
    })),
  }
}
