import "server-only"

import { db } from "@/lib/db"
import { shiftTotals } from "@/lib/pos/shift"

const movement = { id: true, kind: true, amount: true, note: true, createdByName: true, createdAt: true } as const

/** The caller's own drawer. The expected amount is left out on purpose: the count comes first. */
export async function getMyShift(userId: string) {
  const [open, last, first] = await Promise.all([
    db.shift.findUnique({
      where: { openKey: userId },
      select: { id: true, openingCash: true, openedAt: true, movements: { orderBy: { createdAt: "desc" }, select: movement } },
    }),
    db.shift.findFirst({
      where: { userId, status: { not: "OPEN" } },
      orderBy: { closedAt: "desc" },
      select: { expectedCash: true, countedCash: true, closedAt: true, status: true },
    }),
    db.shift.findFirst({ orderBy: { openedAt: "asc" }, select: { openedAt: true } }),
  ])
  // Cash taken before anyone ever opened a shift was settled the old way.
  const waiting = first
    ? await db.payment.findMany({
        where: { method: "CASH", status: "PAID", shiftId: null, paidAt: { gte: first.openedAt } },
        orderBy: { paidAt: "asc" },
        take: 100,
        select: {
          id: true,
          amount: true,
          paidAt: true,
          recordedBy: { select: { name: true } },
          order: { select: { number: true, rider: { select: { name: true } }, device: { select: { name: true } } } },
        },
      })
    : []
  return {
    open,
    last,
    waiting: waiting.map((p) => ({
      id: p.id,
      amount: p.amount,
      paidAt: p.paidAt,
      number: p.order.number,
      from: p.order.rider?.name ?? p.recordedBy?.name ?? p.order.device?.name ?? null,
    })),
  }
}
export type MyShift = Awaited<ReturnType<typeof getMyShift>>

/** Every open drawer, those waiting for approval, then the last 60 approved. */
export async function getShifts() {
  const include = { movements: { orderBy: { createdAt: "asc" }, select: movement } } as const
  const [open, closed, approved] = await Promise.all([
    db.shift.findMany({ where: { status: "OPEN" }, orderBy: { openedAt: "asc" }, include }),
    db.shift.findMany({ where: { status: "CLOSED" }, orderBy: { closedAt: "asc" }, include }),
    db.shift.findMany({ where: { status: "APPROVED" }, orderBy: { closedAt: "desc" }, take: 60, include }),
  ])
  return Promise.all([...closed, ...open, ...approved].map(async (s) => ({ ...s, totals: await shiftTotals(db, s) })))
}
export type ShiftView = Awaited<ReturnType<typeof getShifts>>[number]
