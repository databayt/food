import "server-only"

import type { Locale } from "@/components/internationalization/config"
import { db } from "@/lib/db"
import { snapshotName } from "@/lib/order/localize"

import type { PosResult } from "./types"

/**
 * One read for everything that is printed or followed at the till: payment
 * state, latest prompt, and the receipt once placed. The done screen and every
 * reprint use it, so they can't disagree. A cancelled order has no receipt
 * unless `cancelled` asks for one (a reprint marked as cancelled).
 */
export async function loadPosResult(orderId: string, locale: Locale, { cancelled = false } = {}): Promise<PosResult | null> {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      number: true,
      invoiceNumber: true,
      publicToken: true,
      status: true,
      fulfillment: true,
      customerName: true,
      customerPhone: true,
      deliveryAddress: true,
      tableLabel: true,
      note: true,
      placedAt: true,
      subtotal: true,
      deliveryFee: true,
      total: true,
      payment: {
        select: {
          method: true,
          status: true,
          reference: true,
          tendered: true,
          recordedBy: { select: { name: true } },
          attempts: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, reason: true, createdAt: true } },
        },
      },
      // The first staff member to touch it: whoever rang it up or confirmed it.
      history: { where: { actorId: { not: null } }, orderBy: { createdAt: "asc" }, take: 1, select: { actor: { select: { name: true } } } },
      items: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, names: true, quantity: true, unitPrice: true, lineTotal: true, note: true, modifiers: { select: { optionNames: true } } },
      },
    },
  })
  if (!order?.payment) return null
  const { payment } = order
  const attempt = payment.attempts[0]
  const printable = order.placedAt !== null && (cancelled || order.status !== "CANCELLED")
  return {
    orderId: order.id,
    token: order.publicToken,
    number: order.number,
    status: order.status,
    fulfillment: order.fulfillment,
    total: order.total,
    payment: { method: payment.method, status: payment.status, reference: payment.reference },
    attempt: attempt ? { ...attempt, createdAt: attempt.createdAt.toISOString() } : null,
    // An offline ticket re-priced at sync may be short: no change, never negative.
    change: payment.tendered === null ? null : Math.max(0, payment.tendered - order.total),
    receipt: printable
      ? {
          number: order.number,
          invoiceNumber: order.invoiceNumber,
          placedAt: order.placedAt!.toISOString(),
          fulfillment: order.fulfillment,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          deliveryAddress: order.deliveryAddress,
          tableLabel: order.tableLabel,
          cashierName: payment.recordedBy?.name ?? order.history[0]?.actor?.name ?? null,
          note: order.note,
          subtotal: order.subtotal,
          deliveryFee: order.deliveryFee,
          total: order.total,
          tendered: payment.tendered,
          items: order.items.map((i) => ({
            id: i.id,
            name: snapshotName(i.names, locale),
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            lineTotal: i.lineTotal,
            note: i.note,
            modifiers: i.modifiers.map((m) => snapshotName(m.optionNames, locale)),
          })),
        }
      : null,
  }
}
