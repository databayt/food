import { ok } from "@/lib/action-response"
import { loadPosMenu, matchesVersion } from "@/lib/pos/menu"
import { localeParam, respond, withDevice } from "@/lib/pos/http"

export const dynamic = "force-dynamic"

/** The counter's menu + settings. `If-None-Match: "<version>"` → 304. */
export function GET(request: Request) {
  return withDevice(request, async () => {
    const data = await loadPosMenu(localeParam(request))
    const etag = `"${data.version}"`
    if (matchesVersion(request.headers.get("if-none-match"), data.version)) {
      return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "private, no-cache" } })
    }
    return respond(ok(data), { headers: { ETag: etag, "Cache-Control": "private, no-cache" } })
  })
}
