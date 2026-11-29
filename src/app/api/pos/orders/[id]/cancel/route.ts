import { cancelPaymentCore } from "@/lib/pos/orders"
import { localeParam, respond, withDevice } from "@/lib/pos/http"

export const dynamic = "force-dynamic"

/** Drop a counter MoMo ticket that won't be paid (only while AWAITING_PAYMENT). */
export function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withDevice(request, async ({ actor }) => {
    const { id } = await ctx.params
    return respond(await cancelPaymentCore(actor, { orderId: id, locale: localeParam(request) }))
  })
}
