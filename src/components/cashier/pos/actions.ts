"use server"

import type { ActionResponse } from "@/lib/action-response"
import { fail } from "@/lib/action-response"
import { getStaffSession } from "@/lib/auth"
import { cancelPaymentCore, createPosOrderCore, fetchPosResultCore, takeCashCore } from "@/lib/pos/orders"
import type { PosActor } from "@/lib/pos/actor"
import { ROUTE_ROLES } from "@/routes"

import type { PosResult } from "./types"

/** The signed-in cashier as an actor, or null. The rules live in lib/pos. */
async function cashier(): Promise<PosActor | null> {
  const session = await getStaffSession(ROUTE_ROLES.pos)
  return session ? { kind: "staff", userId: session.user.id, role: session.user.role, name: session.user.name } : null
}

/** Ring up a ticket at the counter (see `createPosOrderCore`). */
export async function createPosOrder(input: unknown): Promise<ActionResponse<PosResult>> {
  const actor = await cashier()
  return actor ? createPosOrderCore(actor, input) : fail("FORBIDDEN")
}

/** Polled while a counter MoMo prompt is out: settles it with MTN, then reports. */
export async function fetchPosPayment(input: unknown): Promise<ActionResponse<PosResult>> {
  const actor = await cashier()
  return actor ? fetchPosResultCore(actor, input) : fail("FORBIDDEN")
}

/** The payer can't approve: take cash instead (see `takeCashCore`). */
export async function posTakeCash(input: unknown): Promise<ActionResponse<PosResult>> {
  const actor = await cashier()
  return actor ? takeCashCore(actor, input) : fail("FORBIDDEN")
}

/** Drop a counter MoMo ticket that won't be paid. It never reached any screen. */
export async function posCancelPayment(input: unknown): Promise<ActionResponse<null>> {
  const actor = await cashier()
  return actor ? cancelPaymentCore(actor, input) : fail("FORBIDDEN")
}
