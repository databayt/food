import { describe, expect, it } from "vitest"

import { changes } from "@/lib/audit"
import { ALL_ROLES, can, canAssignRole, PERMISSIONS, rolesWith } from "@/lib/permissions"
import { HOME_BY_ROLE, ROUTE_ROLES } from "@/routes"

describe("permissions", () => {
  it("keeps everything that protects money or prices away from the counter", () => {
    const forbidden = PERMISSIONS.filter((p) => /manage$|^admin|^audit|^orders|^reports|approve$|refund$/.test(p))
    expect(forbidden.length).toBeGreaterThan(8)
    for (const role of ["CASHIER", "KITCHEN", "DISPATCHER", "WAITER"] as const) for (const p of forbidden) expect(can(role, p), `${role} ${p}`).toBe(false)
  })

  it("lets a manager approve, but not run staff, settings, tills, the log or financial reports", () => {
    expect(can("MANAGER", "order.cancel.approve")).toBe(true)
    expect(can("MANAGER", "inventory.manage")).toBe(true)
    for (const p of ["staff.manage", "settings.manage", "devices.manage", "audit.view", "reports.view"] as const) expect(can("MANAGER", p)).toBe(false)
  })

  it("lets the counter recognise and correct customers, but not see their spending", () => {
    for (const p of ["customers.lookup", "customers.edit", "receipt.print"] as const) expect(can("CASHIER", p)).toBe(true)
    expect(can("CASHIER", "customers.view")).toBe(false)
    expect(can("MANAGER", "customers.view")).toBe(true)
    for (const role of ["KITCHEN", "DISPATCHER", "WAITER"] as const) for (const p of PERMISSIONS.filter((x) => /^customers|^receipt/.test(x))) expect(can(role, p), `${role} ${p}`).toBe(false)
    // Nobody deletes a customer or an invoice: there is no such permission to give.
    expect(PERMISSIONS.filter((p) => /delete/.test(p))).toEqual([])
  })

  it("gives nobody anything without a role", () => {
    for (const p of PERMISSIONS) expect(can(undefined, p)).toBe(false)
  })

  it("lands every role on a page it may open (no redirect loop)", () => {
    for (const role of ALL_ROLES) {
      const allowed = HOME_BY_ROLE[role] === "/kitchen" ? ROUTE_ROLES.kitchen : ROUTE_ROLES.queue
      expect(allowed, role).toContain(role)
    }
  })

  it("protects owner accounts from admins once an owner exists", () => {
    expect(canAssignRole("ADMIN", "OWNER", false)).toBe(true)
    expect(canAssignRole("ADMIN", "OWNER", true)).toBe(false)
    expect(canAssignRole("OWNER", "OWNER", true)).toBe(true)
    expect(canAssignRole("ADMIN", "MANAGER", true)).toBe(true)
    expect(canAssignRole("MANAGER", "CASHIER", true)).toBe(false)
    expect(rolesWith("staff.manage").sort()).toEqual(["ADMIN", "OWNER"])
  })
})

describe("audit changes", () => {
  it("keeps only the fields that moved", () => {
    expect(changes({ price: 3000, name: "A", extra: 1 }, { price: 3500, name: "A" })).toEqual({ changed: true, before: { price: 3000 }, after: { price: 3500 } })
    expect(changes({ price: 3000 }, { price: 3000 }).changed).toBe(false)
  })
})
