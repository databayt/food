import { fail } from "@/lib/action-response"
import { createPosOrderCore } from "@/lib/pos/orders"
import { readJson, respond, withDevice } from "@/lib/pos/http"
import { PosOrderRequestSchema } from "@/lib/pos/contract"

export const dynamic = "force-dynamic"

/**
 * Ring up a ticket (same rules as the web POS). Idempotent by
 * `idempotencyKey`; `offlineTicket` + `createdAtLocal` mark an order sold
 * while the app was offline (see lib/pos/README.md for the grace rules).
 */
export function POST(request: Request) {
  return withDevice(request, async ({ actor }) => {
    const body = await readJson(request)
    if (!body) return respond(fail("VALIDATION"))
    // The offline envelope; the order itself is validated (and sanitized) by the core.
    const envelope = PosOrderRequestSchema.pick({ offlineTicket: true, createdAtLocal: true }).safeParse(body)
    if (!envelope.success) return respond(fail("VALIDATION"))
    const { offlineTicket, createdAtLocal } = envelope.data
    const offline = offlineTicket
      ? { ticket: offlineTicket, createdAtLocal: createdAtLocal ? new Date(createdAtLocal) : null }
      : undefined
    return respond(await createPosOrderCore(actor, body, offline))
  })
}
