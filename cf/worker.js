// The deployed Worker: OpenNext's handler (the build writes ../.open-next/worker.js).
// One cron (wrangler.jsonc triggers): every 5 min it calls the app's /api/cron/settle through the
// self service binding, which re-checks pending MoMo prompts with MTN and expires unpaid orders.
import handler from "../.open-next/worker.js"

export { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "../.open-next/worker.js"

export default {
  fetch: handler.fetch,

  async scheduled(_controller, env, ctx) {
    if (!env.CRON_SECRET) {
      console.error("[cron] CRON_SECRET is not set — settle skipped")
      return
    }
    const base = env.NEXT_PUBLIC_APP_URL || "https://bu.databayt.org"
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
