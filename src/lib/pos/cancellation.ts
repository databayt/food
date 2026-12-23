import "server-only"

import * as z from "zod"

import { Prisma } from "@/generated/prisma/client"
import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { audit, staffActor } from "@/lib/audit"
import type { StaffSession } from "@/lib/auth"
import { db } from "@/lib/db"
import { isTerminal } from "@/lib/order/status"
import { notifySoon } from "@/lib/notifications/run"
import { can, fulfillmentScope } from "@/lib/permissions"
import { sanitizeInput } from "@/lib/sanitization"
import { notifyOrderLater, updateForStatus } from "@/lib/whatsapp/order-updates"

import { actorName, actorNote, actorRole, actorUserId, type PosActor } from "./actor"
import { limited } from "./limit"
import { refundShiftId } from "./shift"

const Reason = z.string().max(200, "TOO_LONG").transform(sanitizeInput).pipe(z.string().min(3, "REASON_REQUIRED"))

export const CancelRequestSchema = z.object({ orderId: z.string().min(1).max(40), reason: Reason })

export const CancelDecisionSchema = z.object({
  requestId: z.string().min(1).max(40),
  approve: z.boolean(),
  /** The money already went back to the customer. */
  refunded: z.boolean().default(false),
  note: z.string().max(200, "TOO_LONG").optional().transform((v) => (v ? sanitizeInput(v) : "")),
})

class StaleError extends Error {}

function invalid(error: z.ZodError) {
  const code = error.issues[0]?.message ?? ""
  return fail(/^[A-Z_]+$/.test(code) ? code : "VALIDATION")
}

/**
 * Ask for a placed order to be cancelled or, once completed, reversed.
 * Nothing about the order or its money changes until someone decides.
 */
export async function requestCancellation(actor: PosActor, input: unknown): Promise<ActionResponse<{ id: string }>> {
  const role = actorRole(actor)
  if (!can(role, "order.cancel.request")) return fail("FORBIDDEN")
  if (await limited(actor)) return fail("RATE_LIMITED")
  const parsed = CancelRequestSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { orderId, reason } = parsed.data

  const order = await db.order.findUnique({
    where: { id: orderId },
    select: { status: true, placedAt: true, fulfillment: true },
  })
  if (!order || !order.placedAt) return fail("NOT_FOUND")
  const scope = fulfillmentScope(role)
  if (scope && order.fulfillment !== scope) return fail("FORBIDDEN")
  if (order.status === "CANCELLED") return fail("INVALID_TRANSITION")

  try {
    const id = await db.$transaction(async (tx) => {
      const row = await tx.cancellationRequest.create({
        data: { orderId, openKey: orderId, reason, requestedById: actorUserId(actor), requestedByName: actorName(actor) },
        select: { id: true },
      })
      await tx.orderStatusHistory.create({
        data: { orderId, event: "CANCEL_REQUESTED", actorId: actorUserId(actor), note: actorNote(actor, reason) },
      })
      return row.id
    })
    notifySoon("people")
    return ok({ id })
  } catch (error) {
    // openKey is unique: this order already has a request waiting.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return fail("CANCEL_ALREADY_REQUESTED")
    console.error("[requestCancellation] failed", error)
    return fail("GENERIC")
  }
}

/**
 * Approve or reject. Approval moves the order to CANCELLED from whatever
 * status it reached meanwhile, COMPLETED included: that reversal exists only
 * here, never in the everyday state machine. Timestamps, items, payment and
 * history all stay. Handing money back is its own fact: `refunded`, or
 * "Mark refunded" later.
 */
export async function decideCancellation(session: StaffSession, input: unknown): Promise<ActionResponse<{ status: "APPROVED" | "REJECTED" }>> {
  if (!can(session.user.role, "order.cancel.approve")) return fail("FORBIDDEN")
  if (await limited({ kind: "staff", userId: session.user.id, role: session.user.role })) return fail("RATE_LIMITED")
  const parsed = CancelDecisionSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { requestId, approve, refunded, note } = parsed.data

  const request = await db.cancellationRequest.findUnique({
    where: { id: requestId },
    select: { orderId: true, reason: true, order: { select: { status: true, payment: { select: { status: true } } } } },
  })
  if (!request) return fail("NOT_FOUND")
  const { orderId, reason, order } = request
  const refund = approve && refunded && order.payment?.status === "PAID"
  if (refund && !can(session.user.role, "payment.refund")) return fail("FORBIDDEN")

  const now = new Date()
  const actorId = session.user.id
  const status = approve ? ("APPROVED" as const) : ("REJECTED" as const)
  try {
    await db.$transaction(async (tx) => {
      const decided = await tx.cancellationRequest.updateMany({
        where: { id: requestId, status: "PENDING" },
        data: { status, openKey: null, decidedById: actorId, decidedAt: now, decisionNote: note || null },
      })
      if (decided.count !== 1) throw new StaleError()

      if (approve) {
        const moved = await tx.order.updateMany({
          where: { id: orderId, status: order.status },
          data: { status: "CANCELLED", cancelledAt: now, cancelReason: reason },
        })
        if (moved.count !== 1) throw new StaleError()
        await tx.orderStatusHistory.create({ data: { orderId, from: order.status, to: "CANCELLED", event: "STATUS", actorId, note: reason } })
        if (refund) {
          const paid = await tx.payment.updateMany({ where: { orderId, status: "PAID" }, data: { status: "REFUNDED", refundedAt: now, refundShiftId: await refundShiftId(tx, orderId, actorId) } })
          if (paid.count !== 1) throw new StaleError()
          await tx.orderStatusHistory.create({ data: { orderId, event: "PAYMENT_REFUNDED", actorId } })
        }
      } else {
        await tx.orderStatusHistory.create({ data: { orderId, event: "CANCEL_REJECTED", actorId, note: note || null } })
      }
      await audit(tx, staffActor(session), {
        action: approve ? "order.cancel.approve" : "order.cancel.reject",
        entityType: "order",
        entityId: orderId,
        before: { status: order.status, payment: order.payment?.status ?? null },
        after: approve ? { status: "CANCELLED", payment: refund ? "REFUNDED" : (order.payment?.status ?? null) } : null,
        reason: note ? `${reason} · ${note}` : reason,
      })
    })
  } catch (error) {
    if (error instanceof StaleError) return fail("STALE_STATE")
    console.error("[decideCancellation] failed", error)
    return fail("GENERIC")
  }
  // A guest whose order was already handed over doesn't need a "cancelled" message.
  const kind = approve && !isTerminal(order.status) ? updateForStatus("CANCELLED") : null
  if (kind) notifyOrderLater(orderId, kind)
  notifySoon("people")
  return ok({ status })
}
