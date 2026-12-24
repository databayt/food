import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { linkQr } from "@/lib/whatsapp/evolution"

const answer = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })))

beforeEach(() => {
  vi.stubEnv("EVOLUTION_URL", "http://evo.test")
  vi.stubEnv("EVOLUTION_API_KEY", "k")
  vi.stubEnv("EVOLUTION_INSTANCE", "charles")
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("linkQr", () => {
  it("hands over the QR image", async () => {
    answer(200, { pairingCode: null, code: "2@x", base64: "data:image/png;base64,AAAA", count: 1 })
    expect(await linkQr()).toEqual({ ok: true, qr: "data:image/png;base64,AAAA" })
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe("http://evo.test/instance/connect/charles")
  })

  it("has no QR when the phone is linked already", async () => {
    answer(200, { instance: { instanceName: "charles", state: "open" } })
    expect(await linkQr()).toEqual({ ok: true, qr: null })
  })

  it("never passes on something that isn't an image", async () => {
    answer(200, { base64: "javascript:alert(1)" })
    expect(await linkQr()).toEqual({ ok: true, qr: null })
  })

  it("says so when the server refuses or isn't set up", async () => {
    answer(500, {})
    expect(await linkQr()).toEqual({ ok: false, qr: null })
    vi.stubEnv("EVOLUTION_URL", "")
    expect(await linkQr()).toEqual({ ok: false, qr: null })
  })
})
