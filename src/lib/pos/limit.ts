import "server-only"

import { actorKey, type PosActor } from "./actor"
import { assertRateLimit, RateLimitError } from "@/lib/rate-limit"

/** True when the actor is over the staff-mutation budget (60 / min). */
export async function limited(actor: PosActor): Promise<boolean> {
  try {
    await assertRateLimit("mutation", actorKey(actor))
    return false
  } catch (error) {
    if (error instanceof RateLimitError) return true
    throw error
  }
}
