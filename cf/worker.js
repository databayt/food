// The deployed Worker: OpenNext's handler (the build writes ../.open-next/worker.js).
// One cron (wrangler.jsonc triggers): every 5 min it calls the app's /api/cron/settle through the
// self service binding, which re-checks pending MoMo prompts with MTN and expires unpaid orders.
import handler from "../.open-next/worker.js"

export { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "../.open-next/worker.js"

// Charles Burgers moved from bu.databayt.org to charles.food.databayt.org (one deploy per restaurant).
// Browsers get a 301 to the same path + query. Anything that is not a plain page read (POS API
// POSTs from paired cashiers, the MoMo callback, the WhatsApp webhook) is served as before, because
// a redirect would turn a POST into a GET or drop the body. /api/ GETs are served too: paired cashiers
// poll them with a bearer token, and HTTP clients drop Authorization on a cross-host redirect.
const LEGACY_HOST = "bu.databayt.org"
const NEW_ORIGIN = "https://charles.food.databayt.org"

export default {
  fetch(request, env, ctx) {
    if (request.method === "GET" || request.method === "HEAD") {
      const url = new URL(request.url)
      if (url.hostname === LEGACY_HOST && !url.pathname.startsWith("/api/")) {
        return Response.redirect(`${NEW_ORIGIN}${url.pathname}${url.search}`, 301)
      }
    }
    return handler.fetch(request, env, ctx)
  },

  async scheduled(_controller, env, ctx) {
    if (!env.CRON_SECRET) {
      console.error("[cron] CRON_SECRET is not set — settle skipped")
      return
    }
    const base = env.NEXT_PUBLIC_APP_URL || NEW_ORIGIN
    const request = new Request(new URL("/api/cron/settle", base), { headers: { "x-cron-secret": env.CRON_SECRET } })
    // WORKER_SELF_REFERENCE is this Worker (wrangler.jsonc services): no trip through the public edge.
    const run = (env.WORKER_SELF_REFERENCE ?? { fetch: (r) => handler.fetch(r, env, ctx) }).fetch(request)
    ctx.waitUntil(
      run
        .then(async (res) => {
          if (!res.ok) console.error("[cron] settle failed", res.status, await res.text().catch(() => ""))
        })
        .catch((error) => console.error("[cron] settle threw", error))
    )
  },
}
