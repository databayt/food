/**
 * Point the Evolution instance at our webhook (run once per environment):
 *   pnpm wa:webhook            # uses NEXT_PUBLIC_APP_URL + WHATSAPP_WEBHOOK_SECRET
 *   pnpm wa:webhook https://charles.food.databayt.org   # or WEBHOOK_HOST=<host>; default charles.food.databayt.org
 * Env (dotenv, central .env): EVOLUTION_URL, EVOLUTION_API_KEY, EVOLUTION_INSTANCE,
 * WHATSAPP_WEBHOOK_SECRET. Never prints the key or the secret.
 */
import "dotenv/config"

const base = (process.env.EVOLUTION_URL ?? "").trim().replace(/\/+$/, "")
const apiKey = (process.env.EVOLUTION_API_KEY ?? "").trim()
const instance = (process.env.EVOLUTION_INSTANCE ?? "charles").trim()
const secret = (process.env.WHATSAPP_WEBHOOK_SECRET ?? "").trim()
const site = (process.argv[2] ?? process.env.WEBHOOK_HOST ?? process.env.NEXT_PUBLIC_APP_URL ?? "https://charles.food.databayt.org").trim().replace(/\/+$/, "")

async function main() {
  if (!base || !apiKey || !secret) {
    console.error("Set EVOLUTION_URL, EVOLUTION_API_KEY and WHATSAPP_WEBHOOK_SECRET first.")
    process.exit(1)
  }
  const res = await fetch(`${base}/webhook/set/${encodeURIComponent(instance)}`, {
    method: "POST",
    headers: { apikey: apiKey, "content-type": "application/json" },
    body: JSON.stringify({
      webhook: {
        enabled: true,
        url: `${site}/api/whatsapp/webhook/${secret}`,
        events: ["MESSAGES_UPSERT", "MESSAGES_UPDATE", "CONNECTION_UPDATE"],
        byEvents: false,
        base64: false,
      },
    }),
    signal: AbortSignal.timeout(15_000),
  })
  const text = await res.text()
  if (!res.ok) {
    console.error(`Evolution answered ${res.status}: ${text.slice(0, 300)}`)
    process.exit(1)
  }
  console.log(`Webhook set for instance "${instance}" → ${site}/api/whatsapp/webhook/<secret>`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
