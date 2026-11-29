"use server"

import { fail, type ActionResponse } from "@/lib/action-response"
import { assertRateLimit, getClientId, RateLimitError } from "@/lib/rate-limit"
import { completeDelivery } from "@/lib/riders/delivery"

/** The rider's "Delivered" button. The link's token is the credential. */
export async function markDelivered(token: string): Promise<ActionResponse<null>> {
  try {
    await assertRateLimit("track", await getClientId())
  } catch (error) {
    if (error instanceof RateLimitError) return fail("RATE_LIMITED")
    throw error
  }
  if (typeof token !== "string") return fail("NOT_FOUND")
  return completeDelivery(token)
}
