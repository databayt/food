import { fetchPosResultCore } from "@/lib/pos/orders"
import { localeParam, respond, withDevice } from "@/lib/pos/http"

export const dynamic = "force-dynamic"

/** One ticket as the POS follows it. Settles a pending MoMo prompt with MTN first. */
export function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withDevice(request, async ({ actor }) => {
    const { id } = await ctx.params
    return respond(await fetchPosResultCore(actor, { orderId: id, locale: localeParam(request) }))
  })
}
