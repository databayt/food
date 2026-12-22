import "server-only"

import type { Prisma } from "@/generated/prisma/client"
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
  payment: { select: { method: true, status: true, reference: true, provider: true } },
  items: itemSelect,
} as const

type CashierOrderRow = Prisma.OrderGetPayload<{ select: typeof cashierOrderSelect }>

export function toCashierOrder(o: CashierOrderRow, locale: Locale): CashierOrder {
  const { rider, cancellationRequests, ...rest } = o
  const request = cancellationRequests[0]
  return {
    ...rest,
    riderName: rider?.name ?? null,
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
 * PLACED orders: a MoMo order waiting for its PIN (or one never paid) is not
 * the cashier's business.
 */
export async function getCashierQueue(locale: Locale): Promise<CashierOrder[]> {
  const orders = await db.order.findMany({
    where: {
      placedAt: { not: null },
      OR: [
        { status: { in: [...ACTIVE_STATUSES] } },
        { status: { in: [...TERMINAL_STATUSES] }, updatedAt: { gte: startOfTodayKigali() } },
      ],
    },
    orderBy: { placedAt: "asc" },
    take: 200,
    select: cashierOrderSelect,
  })
  return orders.map((o) => toCashierOrder(o, locale))
}
