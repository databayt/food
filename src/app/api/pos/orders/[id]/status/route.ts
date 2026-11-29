import { fail } from "@/lib/action-response"
import { StatusRequestSchema } from "@/lib/pos/contract"
import { readJson, respond, withDevice } from "@/lib/pos/http"
import { changeOrderStatus } from "@/lib/pos/status"

export const dynamic = "force-dynamic"

/** Move an order along the state machine as a cashier (`lib/order/status.ts`). */
export function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withDevice(request, async ({ actor }) => {
    const { id } = await ctx.params
    const parsed = StatusRequestSchema.safeParse(await readJson(request))
    if (!parsed.success) return respond(fail("VALIDATION"))
    const { to, expectedStatus, reason } = parsed.data
    return respond(await changeOrderStatus(actor, { orderId: id, from: expectedStatus, to, reason }))
  })
}
