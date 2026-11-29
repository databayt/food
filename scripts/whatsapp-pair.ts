/**
 * Pair the restaurant's WhatsApp phone with the Evolution instance.
 *   pnpm wa:pair              # prints the QR in the terminal
 *   pnpm wa:pair ./qr.png     # saves it as a PNG instead
 * Creates the instance when missing. On the phone: WhatsApp → Linked devices →
 * Link a device → scan. Re-run to get a fresh QR (they expire after ~60 s).
 */
import "dotenv/config"

import { writeFileSync } from "node:fs"

import QRCode from "qrcode"

const base = (process.env.EVOLUTION_URL ?? "").trim().replace(/\/+$/, "")
const apiKey = (process.env.EVOLUTION_API_KEY ?? "").trim()
const instance = (process.env.EVOLUTION_INSTANCE ?? "charles").trim()
const out = process.argv[2]

async function api(method: "GET" | "POST", path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { apikey: apiKey, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  })
  const json: unknown = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, json }
}

async function state(): Promise<string | null> {
  const r = await api("GET", `/instance/connectionState/${encodeURIComponent(instance)}`)
  if (!r.ok) return null
  return (r.json as { instance?: { state?: string } } | null)?.instance?.state ?? null
}

async function main() {
  if (!base || !apiKey) {
    console.error("Set EVOLUTION_URL and EVOLUTION_API_KEY first.")
    process.exit(1)
  }

  const current = await state()
  if (current === "open") {
    console.log(`Instance "${instance}" is already paired and online.`)
    return
  }

  let code: string | undefined
  if (current === null) {
    const created = await api("POST", "/instance/create", { instanceName: instance, integration: "WHATSAPP-BAILEYS", qrcode: true })
    if (!created.ok) {
      console.error(`Could not create the instance (${created.status}).`)
      process.exit(1)
    }
    code = (created.json as { qrcode?: { code?: string } } | null)?.qrcode?.code
    console.log(`Created instance "${instance}".`)
  }
  if (!code) {
    const connect = await api("GET", `/instance/connect/${encodeURIComponent(instance)}`)
    code = (connect.json as { code?: string } | null)?.code
  }
  if (!code) {
    console.error("Evolution returned no QR yet — wait a few seconds and run again.")
    process.exit(1)
  }

  if (out) {
    writeFileSync(out, await QRCode.toBuffer(code, { width: 512, margin: 2 }))
    console.log(`QR saved to ${out}. Scan it from WhatsApp → Linked devices.`)
  } else {
    console.log(await QRCode.toString(code, { type: "terminal", small: true }))
    console.log("Scan it from WhatsApp → Linked devices → Link a device.")
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
