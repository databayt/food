import type { FulfillmentType, UserRole } from "@/generated/prisma/client"

/**
 * The one place that says what each role may do. Pages, server actions, the
 * device API and the UI all ask `can(role, permission)`; a hidden button is
 * never the check. Pure, so client components can import it too.
 */
export const PERMISSIONS = [
  "queue.view",
  "pos.sell",
  "kitchen.view",
  "payment.record",
  "shift.use",
  "shift.approve",
  "order.dispatch",
  "order.cancel.request",
  "order.cancel.approve",
  "payment.refund",
  "inbox.use",
  "admin.view",
  "orders.history",
  "receipt.print",
  "customers.lookup",
  "customers.edit",
  "customers.view",
  "menu.manage",
  "inventory.manage",
  "tables.manage",
  "riders.manage",
  "settings.manage",
  "staff.manage",
  "devices.manage",
  "audit.view",
  "reports.view",
] as const
export type Permission = (typeof PERMISSIONS)[number]

const CASHIER: readonly Permission[] = [
  "queue.view",
  "pos.sell",
  "kitchen.view",
  "payment.record",
  "shift.use",
  "order.dispatch",
  "order.cancel.request",
  "inbox.use",
  // Recognise a caller, correct their details, reprint a receipt. Nobody deletes a customer.
  "receipt.print",
  "customers.lookup",
  "customers.edit",
]

/** Runs the floor and approves corrections, but not staff, settings, tills or financial reports. */
const MANAGER: readonly Permission[] = [
  ...CASHIER,
  "shift.approve",
  "order.cancel.approve",
  "payment.refund",
  "admin.view",
  "orders.history",
  "customers.view",
  "menu.manage",
  "inventory.manage",
  "tables.manage",
  "riders.manage",
]

const GRANTS: Record<UserRole, readonly Permission[]> = {
  OWNER: PERMISSIONS,
  ADMIN: PERMISSIONS,
  MANAGER,
  CASHIER,
  KITCHEN: ["kitchen.view"],
  DISPATCHER: ["queue.view", "order.dispatch", "order.cancel.request"],
  WAITER: ["queue.view", "order.cancel.request"],
}

export const ALL_ROLES = Object.keys(GRANTS) as UserRole[]

export function can(role: UserRole | null | undefined, permission: Permission): boolean {
  return !!role && (GRANTS[role]?.includes(permission) ?? false)
}

export function rolesWith(permission: Permission): UserRole[] {
  return ALL_ROLES.filter((role) => can(role, permission))
}

/** A role that only works one kind of order; null = every kind. */
export function fulfillmentScope(role: UserRole): FulfillmentType | null {
  if (role === "DISPATCHER") return "DELIVERY"
  if (role === "WAITER") return "DINE_IN"
  return null
}

/**
 * Who may give or take away a role. An admin runs staff but can't make or
 * edit an owner, except to name the first one.
 */
export function canAssignRole(actor: UserRole, target: UserRole, ownerExists: boolean): boolean {
  if (!can(actor, "staff.manage")) return false
  return target !== "OWNER" || actor === "OWNER" || !ownerExists
}
