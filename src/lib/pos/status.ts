import "server-only"

import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { audit } from "@/lib/audit"
import { db } from "@/lib/db"
import { canTransition, isValidTransition, STATUS_TIMESTAMP } from "@/lib/order/status"
import { notifySoon } from "@/lib/notifications/run"
import { fulfillmentScope } from "@/lib/permissions"
import { sanitizeInput } from "@/lib/sanitization"
import { notifyOrderLater, updateForStatus } from "@/lib/whatsapp/order-updates"
import { TransitionSchema } from "@/components/cashier/validation"

import { actorName, actorNote, actorRole, actorUserId, type PosActor } from "./actor"
import { limited } from "./limit"

class StaleStateError extends Error {}

/**
 * Move an order along NEW → CONFIRMED → PREPARING → READY → COMPLETED, or to
 * CANCELLED. The state machine and role rules live in lib/order/status.ts.
 * The write is conditional on the status the actor saw (`from`), so two
 * people tapping at once can't skip or double-apply a step (STALE_STATE).
 * A device acts as a cashier.
 */
export async function changeOrderStatus(actor: PosActor, input: unknown): Promise<ActionResponse<{ status: string }>> {
  if (await limited(actor)) return fail("RATE_LIMITED")

  const parsed = TransitionSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION")
  const { orderId, from, to } = parsed.data

  if (!isValidTransition(from, to)) return fail("INVALID_TRANSITION")
  if (!canTransition(from, to, actorRole(actor))) return fail("FORBIDDEN")

  const reason = to === "CANCELLED" && parsed.data.reason ? sanitizeInput(parsed.data.reason) || null : null
  if (to === "CANCELLED" && !reason) return fail("REASON_REQUIRED")
  const stamp = STATUS_TIMESTAMP[to]
  const scope = fulfillmentScope(actorRole(actor))
  const userId = actorUserId(actor)

  try {
    await db.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id: orderId, status: from, ...(scope ? { fulfillment: scope } : {}) },
        data: { status: to, ...(stamp ? { [stamp]: new Date() } : {}), ...(to === "CANCELLED" ? { cancelReason: reason } : {}) },
      })
      if (updated.count !== 1) throw new StaleStateError()
      await tx.orderStatusHistory.create({
        data: { orderId, from, to, event: "STATUS", actorId: userId, note: actorNote(actor, reason) },
      })
      if (to === "CANCELLED") {
        // Cancelling directly also answers a request that was waiting.
        await tx.cancellationRequest.updateMany({
          where: { openKey: orderId },
          data: { status: "APPROVED", openKey: null, decidedById: userId, decidedAt: new Date() },
        })
        await audit(tx, { id: userId, name: actorName(actor), role: actorRole(actor) }, {
          action: "order.cancel",
          entityType: "order",
          entityId: orderId,
          before: { status: from },
          after: { status: to },
          reason,
        })
      }
    })
  } catch (error) {
    if (error instanceof StaleStateError) {
      const exists = await db.order.findUnique({ where: { id: orderId }, select: { id: true } })
      return fail(exists ? "STALE_STATE" : "NOT_FOUND")
    }
    console.error("[changeOrderStatus] failed", error)
    return fail("GENERIC")
  }
  const kind = updateForStatus(to)
  if (kind) notifyOrderLater(orderId, kind)
  if (to === "CANCELLED") notifySoon("people")
  return ok({ status: to })
}
