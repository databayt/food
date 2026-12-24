import "server-only"

/**
 * Evolution API v2 client (self-hosted, https://evo.databayt.org). Every call
 * has an 8 s timeout and NEVER throws: callers get `{ ok: false, error }` and
 * fall back to a wa.me link, so an unpaired phone or a down server can never
 * block an order.
 */

const TIMEOUT_MS = 8_000

export type SendResult = { ok: boolean; externalId?: string; error?: string }

type Config = { url: string; apiKey: string; instance: string }

function config(): Config | null {
  const url = process.env.EVOLUTION_URL?.trim().replace(/\/+$/, "")
  const apiKey = process.env.EVOLUTION_API_KEY?.trim()
  if (!url || !apiKey) return null
  return { url, apiKey, instance: process.env.EVOLUTION_INSTANCE?.trim() || "charles" }
}

export function isWhatsAppConfigured(): boolean {
  return config() !== null
}

async function call(method: "GET" | "POST", path: (instance: string) => string, body?: unknown): Promise<{ ok: boolean; status: number; json: unknown; error?: string }> {
  const c = config()
  if (!c) return { ok: false, status: 0, json: null, error: "NOT_CONFIGURED" }
  try {
    const res = await fetch(`${c.url}${path(encodeURIComponent(c.instance))}`, {
      method,
      headers: { apikey: c.apiKey, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    })
    const json: unknown = await res.json().catch(() => null)
    return { ok: res.ok, status: res.status, json, error: res.ok ? undefined : `HTTP_${res.status}` }
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
    return { ok: false, status: 0, json: null, error: timedOut ? "TIMEOUT" : "NETWORK" }
  }
}

/** Message id from Evolution's send response: `{ key: { id } }`. */
export function externalIdOf(json: unknown): string | undefined {
  const key = (json as { key?: { id?: unknown } } | null)?.key
  return typeof key?.id === "string" ? key.id : undefined
}

/** `phone`: digits only, country code first (250781234567). */
export async function sendText(phone: string, text: string): Promise<SendResult> {
  const r = await call("POST", (i) => `/message/sendText/${i}`, { number: phone, text })
  return r.ok ? { ok: true, externalId: externalIdOf(r.json) } : { ok: false, error: r.error }
}

export async function sendLocation(phone: string, lat: number, lng: number, name?: string): Promise<SendResult> {
  const r = await call("POST", (i) => `/message/sendLocation/${i}`, {
    number: phone,
    name: name ?? "",
    address: "",
    latitude: lat,
    longitude: lng,
  })
  return r.ok ? { ok: true, externalId: externalIdOf(r.json) } : { ok: false, error: r.error }
}

export type InstanceState = "open" | "connecting" | "close" | "not_configured" | "unreachable"

/** Is the phone paired and online? `open` is the only state that can send. */
export async function instanceStatus(): Promise<InstanceState> {
  if (!isWhatsAppConfigured()) return "not_configured"
  const r = await call("GET", (i) => `/instance/connectionState/${i}`)
  if (!r.ok) return r.status === 404 ? "close" : "unreachable"
  const state = (r.json as { instance?: { state?: string } } | null)?.instance?.state
  return state === "open" || state === "connecting" ? state : "close"
}

/** A fresh "Linked devices" QR as an image. WhatsApp retires each one in under a minute; `null` = paired already, or none yet. */
export async function linkQr(): Promise<{ ok: boolean; qr: string | null }> {
  const r = await call("GET", (i) => `/instance/connect/${i}`)
  const image = (r.json as { base64?: unknown } | null)?.base64
  return { ok: r.ok, qr: r.ok && typeof image === "string" && image.startsWith("data:image/") ? image : null }
}
