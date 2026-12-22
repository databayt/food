import { timingSafeEqual } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"

import { expireUnpaidOrders, refreshPendingAttempts } from "@/components/order/payment/settle"
import { db } from "@/lib/db"

/**
 * Scheduled settlement (Cloudflare cron, every 5 min — cf/worker.js): re-reads
 * every still-pending MoMo prompt from MTN, then cancels unpaid pay-then-place
 * orders, and retries stock deductions that failed. It backs up the callback and the polls, so money settles and stale
 * orders expire even when nobody has a page open.
 *
 * Auth: header `x-cron-secret` must equal env CRON_SECRET (503 if unset).
 */
export const dynamic = "force-dynamic"

function sameSecret(given: string | null, expected: string): boolean {
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 })
  if (!sameSecret(request.headers.get("x-cron-secret"), secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    // Every pending prompt, however old (the staff poll only looks at recent ones): a stuck
    // PENDING attempt would also keep its order from ever expiring.
    const pending = await db.paymentAttempt.findMany({ where: { status: "PENDING" }, select: { paymentId: true }, distinct: ["paymentId"], take: 100 })
    const pendingBefore = await db.paymentAttempt.count({ where: { status: "PENDING" } })
    for (const { paymentId } of pending) await refreshPendingAttempts(paymentId)
    const pendingAfter = await db.paymentAttempt.count({ where: { status: "PENDING" } })
    const awaitingBefore = await db.order.count({ where: { status: "AWAITING_PAYMENT" } })
    await expireUnpaidOrders()
    const awaitingAfter = await db.order.count({ where: { status: "AWAITING_PAYMENT" } })
    // Orders whose stock could not be taken at the time (a lock, a broken recipe) get another try.
    const [stock] = await db.$queryRaw<{ done: number }[]>`SELECT stock_apply_missed() AS done`
    return NextResponse.json({
      ok: true,
      stockDeducted: stock?.done ?? 0,
      attemptsChecked: pendingBefore,
      attemptsSettled: Math.max(0, pendingBefore - pendingAfter),
      ordersExpired: Math.max(0, awaitingBefore - awaitingAfter),
    })
  } catch (error) {
    console.error("[cron settle] failed", error)
    return NextResponse.json({ ok: false, error: "FAILED" }, { status: 500 })
  }
}
