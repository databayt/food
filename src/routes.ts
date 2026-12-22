/**
 * Route access map (paths WITHOUT the locale prefix). The proxy only checks
 * that a session cookie exists for protected prefixes; the real role check
 * happens in each staff layout (`requireRole`) and every staff server action.
 */
import type { UserRole } from "@/generated/prisma/client"

import { rolesWith } from "@/lib/permissions"

export const authRoutes = ["/login"]

export const protectedPrefixes = ["/cashier", "/kitchen", "/admin"]

export const apiAuthPrefix = "/api/auth"

/** Desktop POS API: bearer-token auth (lib/pos/device-auth.ts), no staff session, no origin check. */
export const posApiPrefix = "/api/pos"

/** Which roles may open each staff surface. */
export const ROUTE_ROLES = {
  queue: rolesWith("queue.view"),
  pos: rolesWith("pos.sell"),
  shift: rolesWith("shift.use"),
  dispatch: rolesWith("order.dispatch"),
  inbox: rolesWith("inbox.use"),
  kitchen: rolesWith("kitchen.view"),
  admin: rolesWith("admin.view"),
} satisfies Record<string, readonly UserRole[]>

/** Where each role lands after login. */
export const HOME_BY_ROLE: Record<UserRole, string> = {
  ADMIN: "/cashier",
  CASHIER: "/cashier",
  KITCHEN: "/kitchen",
  OWNER: "/cashier",
  MANAGER: "/cashier",
  DISPATCHER: "/cashier",
  WAITER: "/cashier",
}
