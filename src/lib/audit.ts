import "server-only"

import type { Prisma } from "@/generated/prisma/client"
import type { StaffSession } from "@/lib/auth"

type Writer = Pick<Prisma.TransactionClient, "auditLog">

export type AuditActor = { id: string | null; name: string; role: string | null }

export function staffActor(session: StaffSession): AuditActor {
  return { id: session.user.id, name: session.user.name || session.user.id, role: session.user.role }
}

export type AuditEntry = {
  /** `<entity>.<verb>`, e.g. "menu.item.update". */
  action: string
  entityType: string
  entityId: string
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  reason?: string | null
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Keep only what changed, so a price change reads as a price change. */
export function changes(before: Record<string, unknown>, after: Record<string, unknown>) {
  const keys = Object.keys(after).filter((k) => !same(before[k], after[k]))
  const pick = (row: Record<string, unknown>) => Object.fromEntries(keys.map((k) => [k, row[k] ?? null]))
  return { changed: keys.length > 0, before: pick(before), after: pick(after) }
}

/**
 * Write one row to the append-only audit log. Pass the transaction that makes
 * the change, so neither can exist without the other. Never put a password,
 * token or pairing code in `before` / `after`.
 */
export async function audit(tx: Writer, actor: AuditActor, entry: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: (entry.before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (entry.after ?? undefined) as Prisma.InputJsonValue | undefined,
      reason: entry.reason ?? null,
    },
  })
}

/** An update that changed nothing leaves no row. */
export async function auditUpdate(
  tx: Writer,
  actor: AuditActor,
  entry: Omit<AuditEntry, "before" | "after">,
  before: Record<string, unknown>,
  after: Record<string, unknown>
): Promise<void> {
  const diff = changes(before, after)
  if (diff.changed) await audit(tx, actor, { ...entry, before: diff.before, after: diff.after })
}
