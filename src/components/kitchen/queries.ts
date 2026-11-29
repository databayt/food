import "server-only"

import { toQueueItems } from "@/components/cashier/queries"
import type { Locale } from "@/components/internationalization/config"
import { db } from "@/lib/db"

import type { KitchenTicket } from "./types"

/**
 * Kitchen display data. The `select` IS the privacy boundary: customer name,
 * phone, address, payment and totals are never read for this screen. Pickup
 * vs delivery is — the kitchen packs a delivery for the ride.
 */
export async function getKitchenQueue(locale: Locale): Promise<KitchenTicket[]> {
  const orders = await db.order.findMany({
    where: { status: { in: ["CONFIRMED", "PREPARING"] } },
    orderBy: { placedAt: "asc" },
    take: 100,
    select: {
      id: true,
      number: true,
      status: true,
      fulfillment: true,
      tableLabel: true,
      createdAt: true,
      placedAt: true,
      note: true,
      items: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, names: true, quantity: true, note: true, modifiers: { select: { optionNames: true } } },
      },
    },
  })
  return orders.map((o) => ({
    ...o,
    createdAt: o.createdAt.toISOString(),
    placedAt: (o.placedAt ?? o.createdAt).toISOString(),
    items: toQueueItems(o.items, locale),
  }))
}
