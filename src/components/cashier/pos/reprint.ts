import "server-only"

import type { Locale } from "@/components/internationalization/config"
import type { UserRole } from "@/generated/prisma/client"
import { db } from "@/lib/db"
import { isTerminal } from "@/lib/order/status"
import { can } from "@/lib/permissions"
import { startOfTodayKigali } from "@/lib/site"

import { loadPosResult } from "./queries"
import type { PosResult } from "./types"

/** The counter reprints what its queue shows (open, or finished today); older ones need the order history permission. */
export async function getReprint(orderId: string, locale: Locale, role: UserRole): Promise<PosResult | null> {
  if (!can(role, "receipt.print")) return null
  if (!can(role, "orders.history")) {
    const order = await db.order.findUnique({ where: { id: orderId }, select: { status: true, updatedAt: true } })
    if (!order || (isTerminal(order.status) && order.updatedAt < startOfTodayKigali())) return null
  }
  const result = await loadPosResult(orderId, locale, { cancelled: true })
  return result?.receipt ? result : null
}
