"use server"

import { adminGuard } from "@/components/admin/guard"
import { toLocale } from "@/components/internationalization/config"
import { fieldErrors } from "@/components/order/checkout/validation"
import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { auditUpdate, staffActor } from "@/lib/audit"
import { parseCustomerSearch, type Suggestion } from "@/lib/customers"
import { db } from "@/lib/db"
import { normalizeRwandaPhone } from "@/lib/order/phone"

import { findKnownCustomer, suggestCustomers } from "./queries"
import type { KnownCustomer } from "./types"
import { CustomerSchema, LookupSchema, SuggestSchema } from "./validation"

/** Who is calling? Staff only: this is never reachable from guest checkout. Null = a new customer. */
export async function lookupCustomer(input: unknown): Promise<ActionResponse<KnownCustomer | null>> {
  const guard = await adminGuard("customers.lookup")
  if ("error" in guard) return fail(guard.error)
  const parsed = LookupSchema.safeParse(input)
  const phone = parsed.success ? normalizeRwandaPhone(parsed.data.phone) : null
  if (!parsed.success || !phone) return fail("PHONE_INVALID")
  return ok(await findKnownCustomer(phone, toLocale(parsed.data.locale)))
}

/** Type-ahead at the till, from the first character. Its own rate limit: typing must not use up the one for selling. */
export async function searchCustomers(input: unknown): Promise<ActionResponse<Suggestion[]>> {
  const guard = await adminGuard("customers.lookup", "suggest")
  if ("error" in guard) return fail(guard.error)
  const parsed = SuggestSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION")
  const search = parseCustomerSearch(parsed.data)
  return ok(search ? await suggestCustomers(search) : [])
}

/** Correct a customer's details. Past orders keep the name they were placed with. */
export async function updateCustomer(input: unknown): Promise<ActionResponse<{ id: string }>> {
  const guard = await adminGuard("customers.edit")
  if ("error" in guard) return fail(guard.error)
  const parsed = CustomerSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", { errors: fieldErrors(parsed.error) })
  const { id, ...after } = parsed.data
  try {
    const found = await db.$transaction(async (tx) => {
      const before = await tx.customer.findUnique({ where: { id }, select: { name: true, email: true, comments: true, preferences: true } })
      if (!before) return false
      await tx.customer.update({ where: { id }, data: after })
      await auditUpdate(tx, staffActor(guard.session), { action: "customer.update", entityType: "customer", entityId: id }, before, after)
      return true
    })
    return found ? ok({ id }) : fail("NOT_FOUND")
  } catch (error) {
    console.error("[updateCustomer] failed", error)
    return fail("GENERIC")
  }
}
