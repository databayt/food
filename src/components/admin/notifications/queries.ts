import "server-only"

import type { StaffSession } from "@/lib/auth"
import { db } from "@/lib/db"
import { JOB_LATE_MINUTES } from "@/lib/notifications/facts"
import { isMoment, kindsOf, topicsFor, type Topic } from "@/lib/notifications/topics"
import { isWhatsAppConfigured } from "@/lib/whatsapp/evolution"

export const LIST_SIZE = 50

/** What this person has not looked at yet. Light: every admin screen asks. */
export async function countUnseen(user: StaffSession["user"]): Promise<number> {
  const me = await db.user.findUnique({ where: { id: user.id }, select: { notificationsSeenAt: true } })
  return db.notification.count({ where: { kind: { in: kindsOf(topicsFor(user.role)) }, ...(me?.notificationsSeenAt ? { createdAt: { gt: me.notificationsSeenAt } } : {}) } })
}

export async function getNotifications(user: StaffSession["user"], topic: Topic | "", page: number) {
  const topics = topicsFor(user.role)
  const kinds = kindsOf(topic && topics.includes(topic) ? [topic] : topics)
  const now = { openKey: { not: null }, kind: { in: kinds.filter((k) => !isMoment(k)) } }
  const earlier = { kind: { in: kinds }, OR: [{ openKey: null }, { kind: { in: kinds.filter(isMoment) } }] }
  const [open, rows, total, me, job, settings] = await Promise.all([
    db.notification.findMany({ where: now, orderBy: { createdAt: "desc" }, take: LIST_SIZE }),
    db.notification.findMany({ where: earlier, orderBy: { createdAt: "desc" }, skip: (page - 1) * LIST_SIZE, take: LIST_SIZE }),
    db.notification.count({ where: earlier }),
    db.user.findUnique({
      where: { id: user.id },
      select: { notificationsSeenAt: true, notifyPhone: true, notifyLocale: true, notifyTopics: true, notifyAmounts: true, deliveries: { orderBy: { createdAt: "desc" }, take: 1, where: { status: { in: ["SENT", "FAILED"] } }, select: { status: true, sentAt: true, claimedAt: true, error: true } } },
    }),
    db.jobRun.findUnique({ where: { name: "notify" } }),
    db.restaurant.findUnique({ where: { id: "default" }, select: { reportHour: true } }),
  ])
  return {
    topics,
    open,
    rows,
    total,
    seenAt: me?.notificationsSeenAt ?? null,
    alerts: { phone: me?.notifyPhone ?? "", locale: me?.notifyLocale ?? "en", topics: (me?.notifyTopics ?? []).filter((t): t is Topic => (topics as string[]).includes(t)), amounts: me?.notifyAmounts ?? false },
    lastMessage: me?.deliveries[0] ?? null,
    whatsapp: isWhatsAppConfigured(),
    reportHour: settings?.reportHour ?? 7,
    job: { ranAt: job?.lastRunAt ?? null, late: !job || Date.now() - job.lastRunAt.getTime() > JOB_LATE_MINUTES * 60_000, error: job?.error ?? null },
  }
}
export type NotificationsPage = Awaited<ReturnType<typeof getNotifications>>
