import "server-only"

import { toLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { interpolate } from "@/components/internationalization/interpolate"
import type { UserRole } from "@/generated/prisma/client"
import { db } from "@/lib/db"
import { toWhatsAppDigits } from "@/lib/order/phone"
import { BRAND_NAME, SITE_URL } from "@/lib/site"
import { isWhatsAppConfigured, sendText } from "@/lib/whatsapp/evolution"

import { retryAt } from "./plan"
import { describe, digest } from "./text"
import { kindsOf, mayFollow, type Topic } from "./topics"

/**
 * WhatsApp delivery. It never goes through lib/whatsapp/outbox: that writes to
 * the inbox every cashier can read. At most one copy leaves: a row is claimed
 * first, and when nobody can say whether a message arrived it is not repeated.
 */
const DAY = 86_400_000
/** Lines in one message; the rest follows with the next run. */
const LINES = 10
/** Each send may wait 8 s for the server, so a run serves a few people only. */
const PEOPLE = 5
const CLAIM_LOST_MS = 10 * 60_000

const FOLLOWER = { id: true, role: true, notifyPhone: true, notifyLocale: true, notifyTopics: true, notifyAmounts: true, notifySince: true } as const
type Follower = { id: string; role: UserRole; notifyPhone: string | null; notifyLocale: string; notifyTopics: string[]; notifyAmounts: boolean; notifySince: Date | null }

/** What this person follows and, by today's role, still may. */
const allowed = (u: Follower): Topic[] => (u.notifyTopics as Topic[]).filter((t) => mayFollow(u.role, t))

async function enqueue(people: Follower[], now: Date): Promise<void> {
  for (const u of people) {
    const since = new Date(Math.max(u.notifySince!.getTime(), now.getTime() - DAY))
    const fresh = await db.notification.findMany({
      where: { kind: { in: kindsOf(allowed(u)) }, createdAt: { gte: since }, resolvedAt: null, deliveries: { none: { userId: u.id } } },
      select: { id: true },
    })
    if (fresh.length) await db.notificationDelivery.createMany({ data: fresh.map((n) => ({ notificationId: n.id, userId: u.id, nextAt: now })), skipDuplicates: true })
  }
}

async function sendTo(u: Follower, now: Date): Promise<number> {
  const waiting = await db.notificationDelivery.findMany({
    where: { userId: u.id, status: "WAITING", nextAt: { lte: now } },
    orderBy: { createdAt: "asc" },
    take: LINES,
    include: { notification: true },
  })
  if (waiting.length === 0) return 0
  // Over before it was sent, or no longer theirs to see: say nothing.
  const kinds: string[] = kindsOf(allowed(u))
  const stale = waiting.filter((w) => w.notification.resolvedAt || !kinds.includes(w.notification.kind))
  if (stale.length) await db.notificationDelivery.deleteMany({ where: { id: { in: stale.map((s) => s.id) }, status: "WAITING" } })
  const wanted = waiting.filter((w) => !stale.includes(w)).map((w) => w.id)
  if (wanted.length === 0) return 0

  // Two runs at once: each row goes to whoever turns it to SENDING.
  const mine = await db.notificationDelivery.updateManyAndReturn({
    where: { id: { in: wanted }, status: "WAITING" },
    data: { status: "SENDING", claimedAt: now, attempts: { increment: 1 } },
    select: { id: true, attempts: true },
  })
  if (mine.length === 0) return 0
  const locale = toLocale(u.notifyLocale)
  const dict = await getDictionary(locale)
  const lines = waiting.filter((w) => mine.some((m) => m.id === w.id)).flatMap((w) => describe(w.notification, dict, locale, { amounts: u.notifyAmounts }) ?? [])
  const phone = toWhatsAppDigits(u.notifyPhone!)
  const result = phone ? await sendText(phone, digest(lines, BRAND_NAME, SITE_URL)) : { ok: false, error: "PHONE_INVALID" }
  if (result.ok) {
    await db.notificationDelivery.updateMany({ where: { id: { in: mine.map((m) => m.id) } }, data: { status: "SENT", sentAt: new Date(), error: null } })
    return mine.length
  }
  for (const m of mine) {
    // After a timeout the message may well have arrived.
    const again = result.error === "TIMEOUT" || result.error === "PHONE_INVALID" ? null : retryAt(m.attempts, now)
    await db.notificationDelivery.update({ where: { id: m.id }, data: { status: again ? "WAITING" : "FAILED", error: result.error ?? "UNKNOWN", ...(again ? { nextAt: again } : {}) } })
  }
  return 0
}

export async function deliver(now: Date = new Date()): Promise<number> {
  if (!isWhatsAppConfigured()) return 0
  await db.notificationDelivery.updateMany({ where: { status: "SENDING", claimedAt: { lt: new Date(now.getTime() - CLAIM_LOST_MS) } }, data: { status: "FAILED", error: "TIMEOUT" } })
  const people = await db.user.findMany({ where: { isActive: true, notifyPhone: { not: null }, notifySince: { not: null }, notifyTopics: { isEmpty: false } }, select: FOLLOWER })
  await enqueue(people, now)
  const due = await db.notificationDelivery.findMany({ where: { status: "WAITING", nextAt: { lte: now }, userId: { in: people.map((p) => p.id) } }, distinct: ["userId"], orderBy: [{ userId: "asc" }, { nextAt: "asc" }], select: { userId: true, nextAt: true } })
  const next = due.sort((a, b) => a.nextAt.getTime() - b.nextAt.getTime()).slice(0, PEOPLE)
  const sent = await Promise.all(next.map(({ userId }) => sendTo(people.find((p) => p.id === userId)!, now)))
  return sent.reduce((a, b) => a + b, 0)
}

/** "Send me a test": straight to the number they saved. */
export async function sendTest(phone: string, locale: string): Promise<{ ok: boolean; error?: string }> {
  const digits = toWhatsAppDigits(phone)
  if (!digits) return { ok: false, error: "PHONE_INVALID" }
  const dict = await getDictionary(toLocale(locale))
  return sendText(digits, interpolate(dict.notifications.test, { restaurant: BRAND_NAME }))
}
