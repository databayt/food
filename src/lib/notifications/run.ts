import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import { db } from "@/lib/db"
import { runAfter } from "@/lib/whatsapp/after"

import { deliver } from "./deliver"
import { peopleFacts, reportFacts, stockFacts, systemFacts } from "./facts"
import { plan, type Fact } from "./plan"
import { isMoment, kindsOf, type Kind, type Topic } from "./topics"

const DAY = 86_400_000

const PARTS = {
  people: { topics: ["approvals", "payments", "shifts"], facts: peopleFacts },
  stock: { topics: ["stock"], facts: () => stockFacts() },
  reports: { topics: ["reports"], facts: reportFacts },
  system: { topics: ["system"], facts: systemFacts },
} satisfies Record<string, { topics: Topic[]; facts: (now: Date) => Promise<Fact[]> }>
type Part = keyof typeof PARTS

/** Bring the notifications of one part in line with what is true now. */
async function sync(part: Part, now: Date): Promise<{ created: number; closed: number }> {
  const kinds: Kind[] = kindsOf(PARTS[part].topics)
  const facts = await PARTS[part].facts(now)
  const subjects = facts.map((f) => f.subject)
  const pick = { id: true, kind: true, subject: true } as const
  const [open, ended] = await Promise.all([
    db.notification.findMany({ where: { kind: { in: kinds }, OR: [{ openKey: { in: subjects } }, { openKey: { not: null }, kind: { in: kinds.filter((k) => !isMoment(k)) } }] }, select: pick }),
    db.notification.findMany({ where: { kind: { in: kinds }, openKey: null, subject: { in: subjects }, resolvedAt: { gte: new Date(now.getTime() - DAY) } }, orderBy: { resolvedAt: "desc" }, select: { ...pick, resolvedAt: true } }),
  ])
  const { close, reopen, create } = plan(facts, open, ended.map((e) => ({ ...e, resolvedAt: e.resolvedAt! })), now)

  if (close.length) await db.notification.updateMany({ where: { id: { in: close }, openKey: { not: null } }, data: { openKey: null, resolvedAt: now } })
  for (const r of reopen) {
    // Another run may have opened it a moment ago; the unique key decides.
    await db.$executeRaw`
      UPDATE notifications SET "openKey" = subject, "resolvedAt" = NULL
      WHERE id = ${r.id} AND "openKey" IS NULL AND NOT EXISTS (SELECT 1 FROM notifications o WHERE o."openKey" = ${r.subject})`
  }
  const made = create.length
    ? await db.notification.createMany({ data: create.map((f) => ({ kind: f.kind, subject: f.subject, openKey: f.subject, data: (f.data ?? {}) as Prisma.InputJsonObject, createdAt: now })), skipDuplicates: true })
    : { count: 0 }
  return { created: made.count, closed: close.length }
}

export type RunResult = { created: number; closed: number; sent: number; failed: string[] }

/**
 * The whole job, and the piece of it that follows an action. Every step reads
 * the records and is safe to repeat; one that fails doesn't stop the others.
 */
export async function runNotifications(parts: readonly Part[] = ["people", "stock", "reports", "system"], now: Date = new Date()): Promise<RunResult> {
  const result: RunResult = { created: 0, closed: 0, sent: 0, failed: [] }
  for (const part of parts) {
    try {
      const { created, closed } = await sync(part, now)
      result.created += created
      result.closed += closed
    } catch (error) {
      console.error(`[notifications] ${part} failed`, error)
      result.failed.push(part)
    }
  }
  try {
    result.sent = await deliver(now)
  } catch (error) {
    console.error("[notifications] delivery failed", error)
    result.failed.push("delivery")
  }
  return result
}

/**
 * Called when something changed that people wait for: they hear about it at
 * once, not at the next run. The change itself never waits for this or fails
 * with it, and the job every five minutes catches whatever is missed here.
 */
export function notifySoon(part: Part): void {
  runAfter(() => runNotifications([part]))
}
