import "server-only"

import { revalidateTag } from "next/cache"
import type { PrismaClient } from "@/generated/prisma/client"

import { toLocale } from "@/components/internationalization/config"
import { loadPosResult } from "@/components/cashier/pos/queries"
import type { PosResult } from "@/components/cashier/pos/types"
import { PosOrderRefSchema, PosOrderSchema, PosTakeCashSchema } from "@/components/cashier/pos/validation"
import { fieldErrors } from "@/components/order/checkout/validation"
import { resolveOrderLines } from "@/components/order/checkout/resolve-order"
import { sendMomoPrompt } from "@/components/order/payment/prompt"
import { refreshPendingAttempts } from "@/components/order/payment/settle"
import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { MENU_TAG } from "@/lib/cache-tags"
import { db } from "@/lib/db"
import { getMomoConfig, toMomoPayer } from "@/lib/momo/config"
import { findOrderByKey, insertOrder } from "@/lib/order/create"
import { normalizeRwandaPhone } from "@/lib/order/phone"
import { computeOrderTotals } from "@/lib/order/pricing"
import { findShort } from "@/lib/stock/shortage"
import { assertRateLimit, RateLimitError } from "@/lib/rate-limit"
import * as z from "zod"

import { actorDeviceId, actorKey, actorNote, actorUserId, type PosActor } from "./actor"
import { limited } from "./limit"
import { openShiftId } from "./shift"

/**
 * An order rung up while the desktop POS was offline. `createdAtLocal` is the
 * moment the counter sold it; it decides whether sold-out items are tolerated.
 */
export type OfflineMeta = { ticket: string; createdAtLocal: Date | null }

/** The food was already handed over: accept an offline ticket up to this old. */
export const OFFLINE_GRACE_MS = 12 * 60 * 60_000

type Client = Parameters<typeof resolveOrderLines>[0]

/**
 * A read-through client that reports every existing menu row as available,
 * so `resolveOrderLines` still prices from the database (and still rejects an
 * unknown item or a modifier that doesn't belong) but no longer rejects
 * sold-out / archived / inactive ones. Used only for offline tickets.
 */
function lenientClient(): Client {
  return {
    menuItem: {
      findMany: async (args: Parameters<PrismaClient["menuItem"]["findMany"]>[0]) => {
        const items = await db.menuItem.findMany({
          ...args,
          include: {
            translations: true,
            category: { select: { isActive: true } },
            modifierGroups: { include: { group: { include: { translations: true, options: { include: { translations: true } } } } } },
          },
        })
        return items.map((item) => ({
          ...item,
          isArchived: false,
          isAvailable: true,
          pausedUntil: null,
          availableFrom: null,
          availableTo: null,
          availableDays: [],
          category: { isActive: true },
          modifierGroups: item.modifierGroups.map((mg) => ({
            ...mg,
            group: { ...mg.group, options: mg.group.options.map((o) => ({ ...o, isAvailable: true })) },
          })),
        }))
      },
    },
  } as unknown as Client
}

/**
 * Ring up a ticket. The cashier is the confirmation, so a cash ticket goes
 * straight to the kitchen (CONFIRMED): paid on the spot for pickup, collected
 * by the rider for a delivery. A MoMo ticket sends the PIN prompt to the
 * payer and waits, like guest checkout — MTN's confirmation places it.
 *
 * Idempotent by `idempotencyKey`: a retry (or an offline ticket re-sent after
 * reconnect) returns the order already stored.
 *
 * Offline tickets (`offline` set, from the desktop POS):
 *  - the food is already sold, so a line whose item became sold-out /
 *    archived meanwhile is still recorded when `createdAtLocal` is within the
 *    last 12 h and the item still exists (prices come from the database at
 *    sync time, never from the app);
 *  - cash was taken at the counter, so a `tendered` below the (re-priced)
 *    total does not reject the sale; it is recorded paid with no change.
 */
export async function createPosOrderCore(
  actor: PosActor,
  input: unknown,
  offline?: OfflineMeta
): Promise<ActionResponse<PosResult>> {
  if (await limited(actor)) return fail("RATE_LIMITED")

  const parsed = PosOrderSchema.safeParse(input)
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error)
    return fail(errors.lines === "EMPTY_CART" ? "EMPTY_CART" : "VALIDATION", { errors })
  }
  const data = parsed.data
  const locale = toLocale(data.locale)

  // A retry of a ticket already rung up returns it as it stands.
  const already = await findOrderByKey(data.idempotencyKey)
  if (already) {
    const result = await loadPosResult(already.id, locale)
    return result ? ok(result) : fail("NOT_FOUND")
  }

  const settings = await db.restaurant.findUnique({ where: { id: "default" } })
  const isDelivery = data.fulfillment === "DELIVERY"
  if (isDelivery && !settings?.deliveryEnabled) return fail("FULFILLMENT_DISABLED")

  const momo = data.method === "MOMO" && settings?.momoEnabled ? getMomoConfig() : null
  if (data.method === "MOMO" && !momo) return fail("MOMO_UNAVAILABLE")
  const payer = momo ? toMomoPayer(data.phone, momo.targetEnv === "sandbox") : null
  if (momo && !payer) return fail("MOMO_NUMBER_INVALID", { errors: { phone: "MOMO_NUMBER_INVALID" } })
  // The phone the rider and WhatsApp use; a sandbox test payer may not be one.
  const phone = data.phone ? normalizeRwandaPhone(data.phone) : null
  if (data.phone && !phone && !payer) return fail("VALIDATION", { errors: { phone: "PHONE_INVALID" } })
  if (isDelivery && !phone) return fail("VALIDATION", { errors: { phone: "PHONE_INVALID" } })

  /** The food is already handed over: record it whatever the menu or the stock says. */
  const alreadySold = !!offline?.createdAtLocal && Date.now() - offline.createdAtLocal.getTime() <= OFFLINE_GRACE_MS
  let resolved = await resolveOrderLines(db, data.lines)
  if (!resolved.ok && alreadySold) {
    resolved = await resolveOrderLines(lenientClient(), data.lines)
  }
  if (!resolved.ok) {
    revalidateTag(MENU_TAG, { expire: 0 }) // the POS grid was stale — show the truth on refresh
    return fail(resolved.error, { details: { itemIds: resolved.itemIds } })
  }
  const short = alreadySold ? [] : await findShort(settings, resolved.lines)
  if (short.length > 0) return fail("NOT_ENOUGH_STOCK", { details: { itemIds: short } })
  const totals = computeOrderTotals(
    resolved.lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity, modifierPrices: l.modifiers.map((m) => m.price) })),
    isDelivery ? (settings?.deliveryFee ?? 0) : 0
  )

  // Cash over the counter is paid now; on a delivery the rider collects it.
  const cashNow = data.method === "CASH" && !isDelivery
  // An offline ticket was paid at the counter at the app's prices: a short tender is recorded, not refused.
  const tenderOk = offline ? data.tendered !== undefined : (data.tendered ?? 0) >= totals.total
  if (cashNow && !tenderOk) return fail("TENDER_SHORT", { errors: { tendered: "TENDER_SHORT" } })

  const historyNote = actorNote(
    actor,
    offline ? `OFFLINE ${offline.ticket}${offline.createdAtLocal ? ` @ ${offline.createdAtLocal.toISOString()}` : ""}` : null
  )

  let order: Awaited<ReturnType<typeof insertOrder>>
  try {
    order = await insertOrder({
      idempotencyKey: data.idempotencyKey,
      locale,
      stage: momo ? "AWAITING_PAYMENT" : "CONFIRMED",
      fulfillment: data.fulfillment,
      customer: { name: data.name, phone },
      delivery: isDelivery ? { address: data.address, lat: null, lng: null, accuracy: null } : null,
      note: data.note || null,
      lines: resolved.lines,
      totals,
      payment: { method: data.method, ...(cashNow ? { paid: { recordedById: actorUserId(actor), reference: null, tendered: data.tendered ?? null } } : {}) },
      actorId: actorUserId(actor),
      deviceId: actorDeviceId(actor),
      offlineTicket: offline?.ticket ?? null,
      historyNote,
    })
  } catch (error) {
    console.error("[createPosOrder] failed", error)
    return fail("GENERIC")
  }

  if (momo && payer && order.created && order.payment) {
    try {
      await sendMomoPrompt(momo, { paymentId: order.payment.id, orderNumber: order.number, amount: totals.total, payer })
    } catch (error) {
      // The ticket exists either way; the wait screen offers "send again".
      console.error("[createPosOrder] prompt failed", error)
    }
  }
  const result = await loadPosResult(order.id, locale)
  return result ? ok(result) : fail("GENERIC")
}

/** Settle a pending MoMo prompt with MTN, then report the order as it stands. */
export async function fetchPosResultCore(_actor: PosActor, input: unknown): Promise<ActionResponse<PosResult>> {
  const parsed = PosOrderRefSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION")

  const payment = await db.payment.findUnique({ where: { orderId: parsed.data.orderId }, select: { id: true, status: true } })
  if (!payment) return fail("NOT_FOUND")
  if (payment.status === "PENDING") await refreshPendingAttempts(payment.id)
  const result = await loadPosResult(parsed.data.orderId, toLocale(parsed.data.locale))
  return result ? ok(result) : fail("NOT_FOUND")
}

/**
 * The payer can't approve (no balance, wrong phone): take cash instead. The
 * order goes to the kitchen now — paid for pickup, collected by the rider
 * for a delivery. If MTN confirms a prompt that was already out, settlement
 * records it as a duplicate to refund.
 */
export async function takeCashCore(actor: PosActor, input: unknown): Promise<ActionResponse<PosResult>> {
  if (await limited(actor)) return fail("RATE_LIMITED")
  const parsed = PosTakeCashSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION")
  const { orderId, tendered } = parsed.data
  const locale = toLocale(parsed.data.locale)
  const userId = actorUserId(actor)

  const order = await db.order.findUnique({
    where: { id: orderId },
    select: { status: true, total: true, fulfillment: true, payment: { select: { id: true } } },
  })
  if (!order?.payment) return fail("NOT_FOUND")
  const cashNow = order.fulfillment !== "DELIVERY"
  if (cashNow && (tendered ?? 0) < order.total) return fail("TENDER_SHORT", { errors: { tendered: "TENDER_SHORT" } })

  // Money may have landed a second ago — settle first.
  await refreshPendingAttempts(order.payment.id)
  const now = new Date()
  const moved = await db.$transaction(async (tx) => {
    const placed = await tx.order.updateMany({
      where: { id: orderId, status: "AWAITING_PAYMENT" },
      data: { status: "CONFIRMED", confirmedAt: now, placedAt: now },
    })
    if (placed.count !== 1) return false
    await tx.payment.updateMany({
      where: { orderId, status: "PENDING" },
      data: cashNow
        ? { method: "CASH", status: "PAID", paidAt: now, tendered: tendered ?? null, recordedById: userId, provider: null, shiftId: await openShiftId(tx, userId) }
        : { method: "CASH" },
    })
    await tx.orderStatusHistory.create({
      data: { orderId, from: "AWAITING_PAYMENT", to: "CONFIRMED", event: "STATUS", actorId: userId, note: actorNote(actor, "CASH_INSTEAD") },
    })
    if (cashNow) {
      await tx.orderStatusHistory.create({ data: { orderId, event: "PAYMENT_PAID", actorId: userId, note: actorNote(actor, "Cash at counter") } })
    }
    return true
  })
  if (!moved) {
    const current = await loadPosResult(orderId, locale)
    if (current?.status === "CANCELLED") return fail("INVALID_TRANSITION")
    // MTN got there first: it's paid and already in the kitchen.
    return current ? ok(current) : fail("NOT_FOUND")
  }
  const result = await loadPosResult(orderId, locale)
  return result ? ok(result) : fail("GENERIC")
}

/** Drop a counter MoMo ticket that won't be paid. It never reached any screen. */
export async function cancelPaymentCore(actor: PosActor, input: unknown): Promise<ActionResponse<null>> {
  if (await limited(actor)) return fail("RATE_LIMITED")
  const parsed = PosOrderRefSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION")
  const { orderId } = parsed.data

  const cancelled = await db.$transaction(async (tx) => {
    const moved = await tx.order.updateMany({
      where: { id: orderId, status: "AWAITING_PAYMENT" },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    })
    if (moved.count !== 1) return false
    await tx.orderStatusHistory.create({
      data: { orderId, from: "AWAITING_PAYMENT", to: "CANCELLED", event: "STATUS", actorId: actorUserId(actor), note: actorNote(actor, "UNPAID") },
    })
    return true
  })
  return cancelled ? ok(null) : fail("STALE_STATE")
}

/** A second tap within this window returns the prompt already on its way. */
const REUSE_MS = 2 * 60_000

const ResendSchema = PosOrderRefSchema.extend({ phone: z.string().trim().max(20, "MOMO_NUMBER_INVALID").optional() })

/**
 * Send the MoMo "enter your PIN" prompt again for a counter ticket still
 * waiting on MTN, optionally to another number. The amount always comes from
 * the order row. Mirrors `startMomoPayment` (guest tracking page), keyed by
 * order id because the counter has no tracking token.
 */
export async function resendMomoCore(actor: PosActor, input: unknown): Promise<ActionResponse<PosResult>> {
  const config = getMomoConfig()
  if (!config) return fail("MOMO_UNAVAILABLE")
  const parsed = ResendSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message === "MOMO_NUMBER_INVALID" ? "MOMO_NUMBER_INVALID" : "VALIDATION")
  const { orderId, phone } = parsed.data
  const locale = toLocale(parsed.data.locale)

  try {
    await assertRateLimit("momo", actorKey(actor))
    await assertRateLimit("momo-order", orderId)
  } catch (error) {
    if (error instanceof RateLimitError) return fail("RATE_LIMITED", { details: { retryAfter: error.retryAfter } })
    throw error
  }

  const order = await db.order.findUnique({
    where: { id: orderId },
    select: { number: true, status: true, customerPhone: true, payment: { select: { id: true, method: true, status: true, amount: true } } },
  })
  const payment = order?.payment
  if (!order || !payment || payment.method !== "MOMO") return fail("NOT_FOUND")
  if (order.status === "CANCELLED") return fail("INVALID_TRANSITION")
  if (payment.status !== "PENDING") return fail("ALREADY_PAID")

  const payer = toMomoPayer(phone || order.customerPhone || "", config.targetEnv === "sandbox")
  if (!payer) return fail("MOMO_NUMBER_INVALID")

  // Settle anything already in flight first — it may have just been paid.
  await refreshPendingAttempts(payment.id)
  const latest = await db.paymentAttempt.findFirst({
    where: { paymentId: payment.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, payerPhone: true, createdAt: true, payment: { select: { status: true } } },
  })
  if (latest?.payment.status === "PAID") return fail("ALREADY_PAID")
  const reuse = latest?.status === "PENDING" && latest.payerPhone === payer && Date.now() - latest.createdAt.getTime() < REUSE_MS
  if (!reuse) {
    const sent = await sendMomoPrompt(config, { paymentId: payment.id, orderNumber: order.number, amount: payment.amount, payer })
    if (!sent.ok) return fail(sent.error)
  }
  const result = await loadPosResult(orderId, locale)
  return result ? ok(result) : fail("NOT_FOUND")
}
