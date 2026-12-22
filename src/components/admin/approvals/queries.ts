import "server-only"

import { db } from "@/lib/db"

/** Every open request (oldest first), then the last 50 decided ones. */
export async function getApprovals() {
  const select = {
    id: true,
    status: true,
    reason: true,
    requestedByName: true,
    createdAt: true,
    decidedAt: true,
    decidedBy: { select: { name: true } },
    order: { select: { id: true, number: true, status: true, total: true, payment: { select: { status: true, method: true } } } },
  } as const
  const [open, decided] = await Promise.all([
    db.cancellationRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, select }),
    db.cancellationRequest.findMany({ where: { status: { not: "PENDING" } }, orderBy: { decidedAt: "desc" }, take: 50, select }),
  ])
  return { open, decided }
}

export type Approval = Awaited<ReturnType<typeof getApprovals>>["open"][number]
