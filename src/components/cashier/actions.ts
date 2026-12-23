"use server"

import { toLocale } from "@/components/internationalization/config"
import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { audit, staffActor } from "@/lib/audit"
import { getStaffSession } from "@/lib/auth"
import { db } from "@/lib/db"
import { notifySoon } from "@/lib/notifications/run"
import { ALL_ROLES, can, rolesWith } from "@/lib/permissions"
import { openShiftId, refundShiftId } from "@/lib/pos/shift"
import { decideCancellation, requestCancellation } from "@/lib/pos/cancellation"
import { changeOrderStatus } from "@/lib/pos/status"
import { fetchQueue } from "@/lib/pos/queue"
import { dispatchToRider as dispatchCore, type DispatchResult } from "@/lib/riders/dispatch"
import { assertRateLimit, RateLimitError } from "@/lib/rate-limit"
import { sanitizeInput } from "@/lib/sanitization"
import { notifyOrderLater } from "@/lib/whatsapp/order-updates"
import { ROUTE_ROLES } from "@/routes"

import type { CashierOrder } from "./types"
import { DispatchSchema, DispatchToRiderSchema, MarkPaidSchema, RefundSchema } from "./validation"

class StaleStateError extends Error {}

async function limited(userId: string): Promise<boolean> {
  try {
    await assertRateLimit("mutation", userId)
    return false
  } catch (error) {
    if (error instanceof RateLimitError) return true
    throw error
  }
}

/** Live queue for the cashier screen (polled every 5 s). */
export async function fetchCashierQueue(locale: string): Promise<ActionResponse<CashierOrder[]>> {
  const session = await getStaffSession(ROUTE_ROLES.queue)
  if (!session) return fail("FORBIDDEN")
  return fetchQueue(toLocale(locale), { awaiting: can(session.user.role, "payment.record") })
}

/** Deliveries only, for the dispatch screen. */
export async function fetchDispatchQueue(locale: string): Promise<ActionResponse<CashierOrder[]>> {
  const session = await getStaffSession(ROUTE_ROLES.dispatch)
  if (!session) return fail("FORBIDDEN")
  return fetchQueue(toLocale(locale), { fulfillment: "DELIVERY" })
}

/**
 * Move an order along NEW → CONFIRMED → PREPARING → READY → COMPLETED, or to
 * CANCELLED. The rules live in `changeOrderStatus` (lib/pos/status.ts), shared
 * with the desktop POS API; kitchen staff may also move their own steps.
 */
export async function transitionOrder(input: unknown): Promise<ActionResponse<{ status: string }>> {
  const session = await getStaffSession(ALL_ROLES)
  if (!session) return fail("FORBIDDEN")
  return changeOrderStatus({ kind: "staff", userId: session.user.id, role: session.user.role, name: session.user.name }, input)
}

/**
 * A delivery order left with the rider. The status stays READY (the food is
 * done); `dispatchedAt` tells the guest it is on the way. Only once, and only
 * for a READY delivery — the conditional write makes a double tap harmless.
 */
export async function markDispatched(input: unknown): Promise<ActionResponse<null>> {
  const session = await getStaffSession(rolesWith("order.dispatch"))
  if (!session) return fail("FORBIDDEN")
  if (await limited(session.user.id)) return fail("RATE_LIMITED")

  const parsed = DispatchSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION")
  const { orderId } = parsed.data

  try {
    await db.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id: orderId, status: "READY", fulfillment: "DELIVERY", dispatchedAt: null },
        data: { dispatchedAt: new Date() },
      })
      if (updated.count !== 1) throw new StaleStateError()
      await tx.orderStatusHistory.create({ data: { orderId, event: "DISPATCHED", actorId: session.user.id } })
    })
  } catch (error) {
    if (error instanceof StaleStateError) {
      const exists = await db.order.findUnique({ where: { id: orderId }, select: { id: true } })
      return fail(exists ? "STALE_STATE" : "NOT_FOUND")
    }
    console.error("[markDispatched] failed", error)
    return fail("GENERIC")
  }
  notifyOrderLater(orderId, "on_the_way")
  return ok(null)
}

/**
 * "Send to rider": hand a READY delivery to one of our riders — rider, link,
 * pin and WhatsApp in one tap (core: lib/riders/dispatch.ts). When Evolution
 * can't send, the result carries a wa.me `fallbackUrl` for the client to open.
 */
export async function dispatchToRider(
  orderId: string,
  riderId: string,
  expectedStatus: string,
  lang?: string
): Promise<ActionResponse<DispatchResult>> {
  const session = await getStaffSession(rolesWith("order.dispatch"))
  if (!session) return fail("FORBIDDEN")
  if (await limited(session.user.id)) return fail("RATE_LIMITED")
  const parsed = DispatchToRiderSchema.safeParse({ orderId, riderId, expectedStatus })
  if (!parsed.success) return fail("VALIDATION")
  return dispatchCore({ ...parsed.data, actorId: session.user.id, lang })
}

/** Record a cash or MoMo payment (PENDING → PAID). Cashier/admin only. */
export async function markPaid(input: unknown): Promise<ActionResponse<null>> {
  const session = await getStaffSession(rolesWith("payment.record"))
  if (!session) return fail("FORBIDDEN")
  if (await limited(session.user.id)) return fail("RATE_LIMITED")

  const parsed = MarkPaidSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION")
  const { orderId } = parsed.data
  const reference = parsed.data.reference ? sanitizeInput(parsed.data.reference) || null : null

  try {
    await db.$transaction(async (tx) => {
      const updated = await tx.payment.updateMany({
        where: { orderId, status: "PENDING" },
        data: { status: "PAID", paidAt: new Date(), reference, recordedById: session.user.id, shiftId: await openShiftId(tx, session.user.id) },
      })
      if (updated.count !== 1) throw new StaleStateError()
      await tx.orderStatusHistory.create({
        data: { orderId, event: "PAYMENT_PAID", actorId: session.user.id, note: reference },
      })
    })
  } catch (error) {
    if (error instanceof StaleStateError) {
      const payment = await db.payment.findUnique({ where: { orderId }, select: { status: true } })
      return fail(payment ? "ALREADY_PAID" : "NOT_FOUND")
    }
    console.error("[markPaid] failed", error)
    return fail("GENERIC")
  }
  return ok(null)
}

/** The guest says they paid, but the money isn't there: tell them, so they can check and send it again. */
export async function denyPaymentClaim(input: unknown): Promise<ActionResponse<null>> {
  const session = await getStaffSession(rolesWith("payment.record"))
  if (!session) return fail("FORBIDDEN")
  if (await limited(session.user.id)) return fail("RATE_LIMITED")
  const parsed = RefundSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION")
  const { orderId } = parsed.data

  const payment = await db.payment.findUnique({ where: { orderId }, select: { claimedReference: true } })
  const denied = await db.$transaction(async (tx) => {
    const { count } = await tx.payment.updateMany({ where: { orderId, status: "PENDING", claimedAt: { not: null }, claimDeniedAt: null }, data: { claimDeniedAt: new Date() } })
    if (count === 1) await audit(tx, staffActor(session), { action: "payment.claim.deny", entityType: "Order", entityId: orderId, after: { reference: payment?.claimedReference ?? null } })
    return count === 1
  })
  return denied ? ok(null) : fail("STALE_STATE")
}

/** Mark a paid payment refunded: an approver only, once the order is cancelled. Who took the money stays on the payment. */
export async function refundPayment(input: unknown): Promise<ActionResponse<null>> {
  const session = await getStaffSession(rolesWith("payment.refund"))
  if (!session) return fail("FORBIDDEN")
  if (await limited(session.user.id)) return fail("RATE_LIMITED")

  const parsed = RefundSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION")
  const { orderId } = parsed.data

  const order = await db.order.findUnique({ where: { id: orderId }, select: { status: true, payment: { select: { status: true } } } })
  if (!order?.payment) return fail("NOT_FOUND")
  if (order.status !== "CANCELLED") return fail("REFUND_REQUIRES_CANCEL")
  if (order.payment.status !== "PAID") return fail("NOT_PAID")

  try {
    await db.$transaction(async (tx) => {
      const updated = await tx.payment.updateMany({
        where: { orderId, status: "PAID" },
        data: { status: "REFUNDED", refundedAt: new Date(), refundShiftId: await refundShiftId(tx, orderId, session.user.id) },
      })
      if (updated.count !== 1) throw new StaleStateError()
      await tx.orderStatusHistory.create({ data: { orderId, event: "PAYMENT_REFUNDED", actorId: session.user.id } })
      await audit(tx, staffActor(session), {
        action: "payment.refund",
        entityType: "order",
        entityId: orderId,
        before: { payment: "PAID" },
        after: { payment: "REFUNDED" },
      })
    })
  } catch (error) {
    if (error instanceof StaleStateError) return fail("NOT_PAID")
    console.error("[refundPayment] failed", error)
    return fail("GENERIC")
  }
  notifySoon("people")
  return ok(null)
}

/** Ask an owner, admin or manager to cancel or reverse a placed order. */
export async function requestCancel(input: unknown): Promise<ActionResponse<{ id: string }>> {
  const session = await getStaffSession(rolesWith("order.cancel.request"))
  if (!session) return fail("FORBIDDEN")
  return requestCancellation({ kind: "staff", userId: session.user.id, role: session.user.role, name: session.user.name }, input)
}

/** Approve or reject a cancellation request. */
export async function decideCancel(input: unknown): Promise<ActionResponse<{ status: "APPROVED" | "REJECTED" }>> {
  const session = await getStaffSession(rolesWith("order.cancel.approve"))
  if (!session) return fail("FORBIDDEN")
  return decideCancellation(session, input)
}
