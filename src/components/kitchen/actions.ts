"use server"

import { toLocale } from "@/components/internationalization/config"
import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { getStaffSession } from "@/lib/auth"
import { ROUTE_ROLES } from "@/routes"

import { getKitchenQueue } from "./queries"
import type { KitchenTicket } from "./types"

/** Live kitchen queue (polled every 5 s). Transitions use cashier/actions. */
export async function fetchKitchenQueue(locale: string): Promise<ActionResponse<KitchenTicket[]>> {
  const session = await getStaffSession(ROUTE_ROLES.kitchen)
  if (!session) return fail("FORBIDDEN")
  return ok(await getKitchenQueue(toLocale(locale)))
}
