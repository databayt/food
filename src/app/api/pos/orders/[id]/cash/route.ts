import { fail } from "@/lib/action-response"
import { takeCashCore } from "@/lib/pos/orders"
import { localeParam, readJsonOrEmpty, respond, withDevice } from "@/lib/pos/http"

export const dynamic = "force-dynamic"

/** "Take cash instead" for a counter MoMo ticket still waiting on MTN. */
export function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withDevice(request, async ({ actor }) => {
    const { id } = await ctx.params
    const body = await readJsonOrEmpty(request)
    if (!body) return respond(fail("VALIDATION"))
    return respond(await takeCashCore(actor, { orderId: id, locale: localeParam(request), tendered: body.tendered }))
  })
}
