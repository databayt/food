import type { OrderStatus, UserRole } from "@/generated/prisma/client"
import { describe, expect, it } from "vitest"

import { canTransition, isTerminal, isValidTransition, nextStatus, nextStep } from "@/lib/order/status"

const ALL: OrderStatus[] = ["NEW", "CONFIRMED", "PREPARING", "READY", "COMPLETED", "CANCELLED"]

describe("order state machine", () => {
  it("has exactly one forward step per active status", () => {
    expect(nextStatus("NEW")).toBe("CONFIRMED")
    expect(nextStatus("CONFIRMED")).toBe("PREPARING")
    expect(nextStatus("PREPARING")).toBe("READY")
    expect(nextStatus("READY")).toBe("COMPLETED")
    expect(nextStatus("COMPLETED")).toBeNull()
    expect(nextStatus("CANCELLED")).toBeNull()
  })

  const legal: Array<[OrderStatus, OrderStatus]> = [
    ["NEW", "CONFIRMED"],
    ["CONFIRMED", "PREPARING"],
    ["PREPARING", "READY"],
    ["READY", "COMPLETED"],
    ["NEW", "CANCELLED"],
    ["CONFIRMED", "CANCELLED"],
    ["PREPARING", "CANCELLED"],
    ["READY", "CANCELLED"],
  ]

  it("accepts every legal edge", () => {
    for (const [from, to] of legal) expect(isValidTransition(from, to), `${from}→${to}`).toBe(true)
  })

  it("rejects every other edge (skips, reversals, terminal exits, self-loops)", () => {
    for (const from of ALL) {
      for (const to of ALL) {
        const isLegal = legal.some(([f, t]) => f === from && t === to)
        expect(isValidTransition(from, to), `${from}→${to}`).toBe(isLegal)
      }
    }
    expect(isValidTransition("NEW", "READY")).toBe(false)
    expect(isValidTransition("READY", "PREPARING")).toBe(false)
    expect(isValidTransition("COMPLETED", "CANCELLED")).toBe(false)
    expect(isValidTransition("CANCELLED", "NEW")).toBe(false)
  })

  it("marks completed and cancelled as terminal", () => {
    expect(isTerminal("COMPLETED")).toBe(true)
    expect(isTerminal("CANCELLED")).toBe(true)
    expect(isTerminal("READY")).toBe(false)
  })
})

describe("role rules", () => {
  const staff: UserRole[] = ["OWNER", "ADMIN", "MANAGER", "CASHIER"]

  it("lets the counter and management move an order forward", () => {
    for (const role of staff) {
      expect(canTransition("NEW", "CONFIRMED", role)).toBe(true)
      expect(canTransition("READY", "COMPLETED", role)).toBe(true)
    }
  })

  it("lets only an approver cancel", () => {
    for (const role of ["OWNER", "ADMIN", "MANAGER"] as UserRole[]) expect(canTransition("PREPARING", "CANCELLED", role), role).toBe(true)
    for (const role of ["CASHIER", "KITCHEN", "DISPATCHER", "WAITER"] as UserRole[]) {
      for (const from of ["NEW", "CONFIRMED", "PREPARING", "READY"] as OrderStatus[]) expect(canTransition(from, "CANCELLED", role), `${role} ${from}`).toBe(false)
    }
  })

  it("limits the dispatcher and the waiter to handing the food over", () => {
    for (const role of ["DISPATCHER", "WAITER"] as UserRole[]) {
      expect(canTransition("READY", "COMPLETED", role)).toBe(true)
      expect(canTransition("NEW", "CONFIRMED", role)).toBe(false)
      expect(canTransition("PREPARING", "READY", role)).toBe(false)
    }
  })

  it("limits the kitchen to start preparing and mark ready", () => {
    expect(canTransition("CONFIRMED", "PREPARING", "KITCHEN")).toBe(true)
    expect(canTransition("PREPARING", "READY", "KITCHEN")).toBe(true)
    expect(canTransition("NEW", "CONFIRMED", "KITCHEN")).toBe(false)
    expect(canTransition("READY", "COMPLETED", "KITCHEN")).toBe(false)
    expect(canTransition("CONFIRMED", "CANCELLED", "KITCHEN")).toBe(false)
  })

  it("never allows an illegal edge, whatever the role", () => {
    for (const role of ["OWNER", "ADMIN", "MANAGER", "CASHIER", "KITCHEN", "DISPATCHER", "WAITER"] as UserRole[]) {
      expect(canTransition("NEW", "COMPLETED", role)).toBe(false)
      expect(canTransition("COMPLETED", "NEW", role)).toBe(false)
    }
  })
})

describe("nextStep", () => {
  const step = (status: Parameters<typeof nextStep>[0]["status"], fulfillment: Parameters<typeof nextStep>[0]["fulfillment"] = "PICKUP", dispatchedAt: unknown = null) => nextStep({ status, fulfillment, dispatchedAt })

  it("names who finishes each kind of order", () => {
    expect(step("READY")).toEqual({ action: "COMPLETED", who: "CASHIER" })
    expect(step("READY", "DINE_IN")).toEqual({ action: "COMPLETED", who: "WAITER" })
    expect(step("READY", "DELIVERY")).toEqual({ action: "DISPATCH", who: "DISPATCHER" })
    expect(step("READY", "DELIVERY", new Date())).toEqual({ action: "DELIVER", who: "RIDER" })
  })
  it("sends cooking to the kitchen and stops when the order is over", () => {
    expect(step("CONFIRMED")?.who).toBe("KITCHEN")
    expect(step("PREPARING")?.who).toBe("KITCHEN")
    expect(step("AWAITING_PAYMENT")).toEqual({ action: "PAY", who: "CUSTOMER" })
    expect(step("COMPLETED")).toBeNull()
    expect(step("CANCELLED")).toBeNull()
  })
  it("only names someone whose role may really do it", () => {
    expect(canTransition("NEW", "CONFIRMED", step("NEW")!.who as never)).toBe(true)
    expect(canTransition("CONFIRMED", "PREPARING", step("CONFIRMED")!.who as never)).toBe(true)
    expect(canTransition("READY", "COMPLETED", step("READY", "DINE_IN")!.who as never)).toBe(true)
  })
})
