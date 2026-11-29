import { localeParam, respond, withDevice } from "@/lib/pos/http"
import { fetchQueue } from "@/lib/pos/queue"

export const dynamic = "force-dynamic"

/** The cashier's live queue — what the web cashier screen polls every 5 s. */
export function GET(request: Request) {
  return withDevice(request, async () => respond(await fetchQueue(localeParam(request))))
}
