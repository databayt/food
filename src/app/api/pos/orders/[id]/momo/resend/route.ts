import { fail } from "@/lib/action-response"
import { resendMomoCore } from "@/lib/pos/orders"
import { localeParam, readJsonOrEmpty, respond, withDevice } from "@/lib/pos/http"

export const dynamic = "force-dynamic"

/** Send the MoMo PIN prompt again, optionally to another number. */
export function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withDevice(request, async ({ actor }) => {
    const { id } = await ctx.params
    const body = await readJsonOrEmpty(request)
    if (!body) return respond(fail("VALIDATION"))
    return respond(await resendMomoCore(actor, { orderId: id, locale: localeParam(request), phone: body.phone }))
  })
}
