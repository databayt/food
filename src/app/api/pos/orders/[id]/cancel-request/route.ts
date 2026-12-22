import { requestCancellation } from "@/lib/pos/cancellation"
import { readJson, respond, withDevice } from "@/lib/pos/http"

export const dynamic = "force-dynamic"

/** A till can't cancel a placed order; it asks, and a manager decides in the web app. */
export function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return withDevice(request, async ({ actor }) => {
    const { id } = await ctx.params
    return respond(await requestCancellation(actor, { ...(await readJson(request)), orderId: id }))
  })
}
