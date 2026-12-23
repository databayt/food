// The deployed Worker: OpenNext's handler (the build writes ../.open-next/worker.js).
// One cron (wrangler.jsonc triggers): every 5 min it calls the app's /api/cron/settle through the
// self service binding, which re-checks pending MoMo prompts with MTN and expires unpaid orders,
// then /api/cron/notify: alerts, automatic reports and the WhatsApp messages people asked for.
import handler from "../.open-next/worker.js"

export { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "../.open-next/worker.js"

export default {
  fetch: handler.fetch,

  async scheduled(_controller, env, ctx) {
    if (!env.CRON_SECRET) {
      console.error("[cron] CRON_SECRET is not set — jobs skipped")
      return
    }
    const base = env.NEXT_PUBLIC_APP_URL || "https://bu.databayt.org"
    // WORKER_SELF_REFERENCE is this Worker (wrangler.jsonc services): no trip through the public edge.
    const self = env.WORKER_SELF_REFERENCE ?? { fetch: (r) => handler.fetch(r, env, ctx) }
    const run = async (job) => {
      try {
        const res = await self.fetch(new Request(new URL(`/api/cron/${job}`, base), { headers: { "x-cron-secret": env.CRON_SECRET } }))
        if (!res.ok) console.error(`[cron] ${job} failed`, res.status, await res.text().catch(() => ""))
      } catch (error) {
        console.error(`[cron] ${job} threw`, error)
      }
    }
    // Money first; the alerts then see stock that was just deducted. One failing doesn't stop the other.
    ctx.waitUntil(run("settle").then(() => run("notify")))
  },
}
