import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ role: "CASHIER" as string }))

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock("@/lib/auth", () => ({
  getStaffSession: vi.fn(async (roles: string[]) => (roles.includes(state.role) ? { user: { id: "u1", role: state.role } } : null)),
}))
vi.mock("@/lib/rate-limit", () => ({ RateLimitError: class extends Error {}, assertRateLimit: vi.fn(async () => {}) }))
// Any database access at all is a failure: the guard must answer first.
vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get: (_t, prop) => { throw new Error(`database touched: ${String(prop)}`) } }),
}))

import * as categories from "@/components/admin/categories/actions"
import * as devices from "@/components/admin/devices/actions"
import * as menu from "@/components/admin/menu/actions"
import * as modifiers from "@/components/admin/modifiers/actions"
import * as notifications from "@/components/admin/notifications/actions"
import * as riders from "@/components/admin/riders/actions"
import * as settings from "@/components/admin/settings/actions"
import * as staff from "@/components/admin/staff/actions"
import * as stock from "@/components/admin/stock/actions"
import * as tables from "@/components/admin/tables/actions"
import { decideCancel, refundPayment } from "@/components/cashier/actions"

type Action = (...args: never[]) => Promise<{ success: boolean; error?: string }>
const modules = { categories, devices, menu, modifiers, notifications, riders, settings, staff, stock, tables }
const actions = Object.entries(modules).flatMap(([name, mod]) => Object.entries(mod).map(([fn, action]) => [`${name}.${fn}`, action as Action] as const))

beforeEach(() => {
  state.role = "CASHIER"
})

describe("admin actions refuse the counter before touching the database", () => {
  it("covers every exported admin action", () => expect(actions.length).toBeGreaterThanOrEqual(15))

  for (const role of ["CASHIER", "KITCHEN", "DISPATCHER", "WAITER", "NOBODY"]) {
    it.each([...actions, ["decideCancel", decideCancel as Action] as const, ["refundPayment", refundPayment as Action] as const])(`${role} → %s`, async (_name, action) => {
      state.role = role
      expect(await action("x" as never, {} as never, {} as never)).toMatchObject({ success: false, error: "FORBIDDEN" })
    })
  }

  it.each(actions.filter(([n]) => /^(staff|settings|devices)\.|saveStockRules$|saveReportHour$/.test(n)))("MANAGER → %s", async (_name, action) => {
    state.role = "MANAGER"
    expect(await action("x" as never, {} as never)).toMatchObject({ success: false, error: "FORBIDDEN" })
  })
})
