import "server-only"

import * as z from "zod"

import { Prisma } from "@/generated/prisma/client"
import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { audit, staffActor } from "@/lib/audit"
import type { StaffSession } from "@/lib/auth"
import { db } from "@/lib/db"
import { can } from "@/lib/permissions"
import { sanitizeInput } from "@/lib/sanitization"

import { limited } from "./limit"

type Tx = Prisma.TransactionClient

/** Digits only: an empty box must be refused, never read as 0. */
const Francs = z.string().trim().regex(/^\d{1,9}$/, "AMOUNT_INVALID").transform(Number)
const Note = z.string().max(200, "TOO_LONG").optional().transform((v) => (v ? sanitizeInput(v) : ""))
const Reason = z.string().max(200, "TOO_LONG").transform(sanitizeInput).pipe(z.string().min(3, "REASON_REQUIRED"))
const Id = z.string().min(1).max(40)

export const OpenShiftSchema = z.object({ openingCash: Francs, note: Note })
export const CloseShiftSchema = z.object({ countedCash: Francs, note: Note })
export const MovementSchema = z.object({
  kind: z.enum(["EXPENSE", "CASH_IN", "CASH_OUT"]),
  amount: Francs.pipe(z.number().min(1, "AMOUNT_INVALID")),
  note: Reason,
})
export const ReceiveCashSchema = z.object({ paymentId: Id })
export const ApproveShiftSchema = z.object({ shiftId: Id, note: Note })
export const AdjustShiftSchema = z.object({
  shiftId: Id,
  amount: z.string().trim().regex(/^-?\d{1,9}$/, "AMOUNT_INVALID").transform(Number).pipe(z.number().refine((n) => n !== 0, "AMOUNT_INVALID")),
  reason: Reason,
})

class Refused extends Error {}

function invalid(error: z.ZodError) {
  const code = error.issues[0]?.message ?? ""
  return fail(/^[A-Z_]+$/.test(code) ? code : "VALIDATION")
}

/** Run a transaction; a `Refused` rolls it back and becomes its error code. */
async function attempt<T>(name: string, work: (tx: Tx) => Promise<T>): Promise<ActionResponse<T>> {
  try {
    return ok(await db.$transaction(work))
  } catch (error) {
    if (error instanceof Refused) return fail(error.message)
    console.error(`[${name}] failed`, error)
    return fail("GENERIC")
  }
}

async function guard(session: StaffSession, permission: "shift.use" | "shift.approve"): Promise<string | null> {
  if (!can(session.user.role, permission)) return "FORBIDDEN"
  return (await limited({ kind: "staff", userId: session.user.id, role: session.user.role })) ? "RATE_LIMITED" : null
}

/**
 * The caller's open drawer, held until the transaction ends so it can't be
 * counted while money is going in. Null = no open shift: the money is still
 * recorded and waits in "not in a drawer yet". Selling is never blocked.
 */
export async function openShiftId(tx: Tx, userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM shifts WHERE "openKey" = ${userId} FOR SHARE`
  return rows[0]?.id ?? null
}

/** A cash refund leaves the drawer that took the money while it is open, else the refunder's. */
export async function refundShiftId(tx: Tx, orderId: string, userId: string): Promise<string | null> {
  const payment = await tx.payment.findUnique({ where: { orderId }, select: { method: true, shiftId: true } })
  // Cash nobody received never entered a drawer, so it can't leave one.
  if (payment?.method !== "CASH" || !payment.shiftId) return null
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM shifts WHERE id = ${payment.shiftId} AND status = 'OPEN' FOR SHARE`
  return rows[0]?.id ?? openShiftId(tx, userId)
}

export type ShiftTotals = {
  sales: number
  salesCount: number
  refunds: number
  cashIn: number
  cashOut: number
  expenses: number
  adjustments: number
  /** opening + sales − refunds + in − out − expenses. Adjustments stay apart. */
  expected: number
}

/** Pure, so the rule is tested on its own. */
export function expectedCash(opening: number, t: Omit<ShiftTotals, "expected" | "adjustments" | "salesCount">): number {
  return opening + t.sales - t.refunds + t.cashIn - t.cashOut - t.expenses
}

export async function shiftTotals(client: Pick<Tx, "payment" | "cashMovement">, shift: { id: string; openingCash: number }): Promise<ShiftTotals> {
  const [sales, refunds, moves] = await Promise.all([
    client.payment.aggregate({ where: { shiftId: shift.id, method: "CASH", status: { in: ["PAID", "REFUNDED"] } }, _sum: { amount: true }, _count: true }),
    client.payment.aggregate({ where: { refundShiftId: shift.id, method: "CASH", status: "REFUNDED" }, _sum: { amount: true } }),
    client.cashMovement.groupBy({ by: ["kind"], where: { shiftId: shift.id }, _sum: { amount: true } }),
  ])
  const of = (kind: string) => moves.find((m) => m.kind === kind)?._sum.amount ?? 0
  const parts = {
    sales: sales._sum.amount ?? 0,
    refunds: refunds._sum.amount ?? 0,
    cashIn: of("CASH_IN"),
    cashOut: of("CASH_OUT"),
    expenses: of("EXPENSE"),
  }
  return { ...parts, salesCount: sales._count, adjustments: of("ADJUSTMENT"), expected: expectedCash(shift.openingCash, parts) }
}

export async function openShift(session: StaffSession, input: unknown): Promise<ActionResponse<{ id: string }>> {
  const refused = await guard(session, "shift.use")
  if (refused) return fail(refused)
  const parsed = OpenShiftSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { id: userId } = session.user
  return attempt("openShift", async (tx) => {
    try {
      return await tx.shift.create({
        data: { userId, openKey: userId, userName: staffActor(session).name, openingCash: parsed.data.openingCash, openNote: parsed.data.note || null },
        select: { id: true },
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new Refused("SHIFT_ALREADY_OPEN")
      throw error
    }
  })
}

export async function addMovement(session: StaffSession, input: unknown): Promise<ActionResponse<null>> {
  const refused = await guard(session, "shift.use")
  if (refused) return fail(refused)
  const parsed = MovementSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  return attempt("addMovement", async (tx) => {
    const shiftId = await openShiftId(tx, session.user.id)
    if (!shiftId) throw new Refused("NO_OPEN_SHIFT")
    await tx.cashMovement.create({ data: { shiftId, ...parsed.data, createdById: session.user.id, createdByName: staffActor(session).name } })
    return null
  })
}

/** Cash a rider, a paired till or a cashier without a shift took: it enters the drawer now. */
export async function receiveCash(session: StaffSession, input: unknown): Promise<ActionResponse<null>> {
  const refused = await guard(session, "shift.use")
  if (refused) return fail(refused)
  const parsed = ReceiveCashSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  return attempt("receiveCash", async (tx) => {
    const shiftId = await openShiftId(tx, session.user.id)
    if (!shiftId) throw new Refused("NO_OPEN_SHIFT")
    const id = parsed.data.paymentId
    const moved = await tx.payment.updateMany({ where: { id, method: "CASH", status: "PAID", shiftId: null }, data: { shiftId } })
    if (moved.count !== 1) throw new Refused("STALE_STATE")
    await audit(tx, staffActor(session), { action: "shift.receive", entityType: "payment", entityId: id, after: { shiftId } })
    return null
  })
}

/** Count the drawer. The expected amount is worked out here and shown only after the count. */
export async function closeShift(session: StaffSession, input: unknown): Promise<ActionResponse<{ expected: number; counted: number }>> {
  const refused = await guard(session, "shift.use")
  if (refused) return fail(refused)
  const parsed = CloseShiftSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const counted = parsed.data.countedCash
  return attempt("closeShift", async (tx) => {
    // Waits for sales already writing to this drawer; later ones find it closed.
    const [shift] = await tx.$queryRaw<{ id: string; openingCash: number }[]>`SELECT id, "openingCash" FROM shifts WHERE "openKey" = ${session.user.id} FOR UPDATE`
    if (!shift) throw new Refused("NO_OPEN_SHIFT")
    const { expected } = await shiftTotals(tx, shift)
    await tx.shift.update({
      where: { id: shift.id },
      data: { status: "CLOSED", openKey: null, countedCash: counted, expectedCash: expected, closeNote: parsed.data.note || null, closedAt: new Date() },
    })
    await audit(tx, staffActor(session), { action: "shift.close", entityType: "shift", entityId: shift.id, after: { expected, counted }, reason: parsed.data.note || null })
    return { expected, counted }
  })
}

export async function approveShift(session: StaffSession, input: unknown): Promise<ActionResponse<null>> {
  const refused = await guard(session, "shift.approve")
  if (refused) return fail(refused)
  const parsed = ApproveShiftSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { shiftId, note } = parsed.data
  const actor = staffActor(session)
  return attempt("approveShift", async (tx) => {
    const shift = await tx.shift.findUnique({ where: { id: shiftId }, select: { userId: true, expectedCash: true, countedCash: true } })
    if (!shift) throw new Refused("NOT_FOUND")
    // A manager's own drawer needs someone else; an owner or admin may work alone.
    if (shift.userId === session.user.id && session.user.role === "MANAGER") throw new Refused("OWN_SHIFT")
    const done = await tx.shift.updateMany({
      where: { id: shiftId, status: "CLOSED" },
      data: { status: "APPROVED", approvedById: actor.id, approvedByName: actor.name, approveNote: note || null, approvedAt: new Date() },
    })
    if (done.count !== 1) throw new Refused("STALE_STATE")
    await audit(tx, actor, { action: "shift.approve", entityType: "shift", entityId: shiftId, after: { expected: shift.expectedCash, counted: shift.countedCash }, reason: note || null })
    return null
  })
}

/** Correct a counted shift without rewriting it: a signed amount and a reason, before or after approval. */
export async function adjustShift(session: StaffSession, input: unknown): Promise<ActionResponse<null>> {
  const refused = await guard(session, "shift.approve")
  if (refused) return fail(refused)
  const parsed = AdjustShiftSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { shiftId, amount, reason } = parsed.data
  const actor = staffActor(session)
  return attempt("adjustShift", async (tx) => {
    const shift = await tx.shift.findUnique({ where: { id: shiftId }, select: { status: true, userId: true } })
    if (!shift) throw new Refused("NOT_FOUND")
    if (shift.status === "OPEN") throw new Refused("INVALID_TRANSITION")
    if (shift.userId === session.user.id && session.user.role === "MANAGER") throw new Refused("OWN_SHIFT")
    await tx.cashMovement.create({ data: { shiftId, kind: "ADJUSTMENT", amount, note: reason, createdById: session.user.id, createdByName: actor.name } })
    await audit(tx, actor, { action: "shift.adjust", entityType: "shift", entityId: shiftId, after: { amount }, reason })
    return null
  })
}
