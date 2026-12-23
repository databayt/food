import "server-only"

import type { FulfillmentType, Prisma } from "@/generated/prisma/client"
import type { Locale } from "@/components/internationalization/config"
import { db } from "@/lib/db"
import { snapshotName } from "@/lib/order/localize"
import { ACTIVE_STATUSES, TERMINAL_STATUSES } from "@/lib/order/status"
import { startOfTodayKigali } from "@/lib/site"

import type { CashierOrder, QueueItem } from "./types"

const itemSelect = {
  orderBy: { sortOrder: "asc" },
  select: {
    id: true,
    names: true,
    quantity: true,
    note: true,
    modifiers: { select: { optionNames: true } },
  },
} as const

export function toQueueItems(
  items: { id: string; names: unknown; quantity: number; note: string | null; modifiers: { optionNames: unknown }[] }[],
  locale: Locale
): QueueItem[] {
  return items.map((i) => ({
    id: i.id,
    name: snapshotName(i.names, locale),
    quantity: i.quantity,
    note: i.note,
    modifiers: i.modifiers.map((m) => snapshotName(m.optionNames, locale)),
  }))
}

export const cashierOrderSelect = {
  id: true,
  number: true,
  status: true,
  fulfillment: true,
  createdAt: true,
  placedAt: true,
  customerName: true,
  customerPhone: true,
  deliveryAddress: true,
  deliveryLat: true,
  deliveryLng: true,
  deliveryAccuracy: true,
  dispatchedAt: true,
  tableLabel: true,
  rider: { select: { name: true } },
  note: true,
  total: true,
  cancelReason: true,
  cancellationRequests: { where: { status: "PENDING" }, take: 1, select: { id: true, reason: true, requestedByName: true } },
  payment: { select: { method: true, status: true, reference: true, provider: true, claimedAt: true, claimedReference: true, claimDeniedAt: true } },
  history: { where: { event: "STATUS" }, orderBy: { createdAt: "desc" }, take: 1, select: { from: true, note: true, actor: { select: { name: true } } } },
  items: itemSelect,
} as const

type CashierOrderRow = Prisma.OrderGetPayload<{ select: typeof cashierOrderSelect }>

export function toCashierOrder(o: CashierOrderRow, locale: Locale): CashierOrder {
  const { rider, cancellationRequests, history, payment, ...rest } = o
  const claimed = payment?.status === "PENDING" && payment.claimedAt !== null && payment.claimDeniedAt === null
  const last = history[0]
  const request = cancellationRequests[0]
  return {
    ...rest,
    payment: payment && { method: payment.method, status: payment.status, reference: payment.reference, provider: payment.provider },
    claim: claimed ? { reference: payment.claimedReference } : null,
    riderName: rider?.name ?? null,
    previous: last?.from ?? null,
    // A till has no person: its name is at the start of the note (lib/pos/actor.ts).
    lastBy: last?.actor?.name ?? last?.note?.match(/^device:(.+?)(?: · |$)/)?.[1] ?? null,
    cancelRequest: request ? { id: request.id, reason: request.reason, by: request.requestedByName } : null,
    createdAt: o.createdAt.toISOString(),
    placedAt: (o.placedAt ?? o.createdAt).toISOString(),
    dispatchedAt: o.dispatchedAt?.toISOString() ?? null,
    items: toQueueItems(o.items, locale),
  }
}

export async function getCashierOrder(id: string, locale: Locale): Promise<CashierOrder | null> {
  const row = await db.order.findUnique({ where: { id }, select: cashierOrderSelect })
  return row ? toCashierOrder(row, locale) : null
}

/**
 * Active orders (oldest first) plus today's completed/cancelled ones. Only
 * PLACED orders, unless `awaiting` also asks for the MoMo ones still waiting
 * for a PIN: the web queue lists those apart, with nothing to do on them.
 */
export async function getCashierQueue(
  locale: Locale,
  { awaiting = false, fulfillment }: { awaiting?: boolean; fulfillment?: FulfillmentType } = {}
): Promise<CashierOrder[]> {
  const orders = await db.order.findMany({
    where: {
      ...(fulfillment ? { fulfillment } : {}),
      OR: [
        { placedAt: { not: null }, status: { in: [...ACTIVE_STATUSES] } },
        { placedAt: { not: null }, status: { in: [...TERMINAL_STATUSES] }, updatedAt: { gte: startOfTodayKigali() } },
        ...(awaiting ? [{ status: "AWAITING_PAYMENT" as const }] : []),
      ],
    },
    orderBy: { placedAt: "asc" },
    take: 200,
    select: cashierOrderSelect,
  })
  return orders.map((o) => toCashierOrder(o, locale))
}
