import { beforeEach, describe, expect, it, vi } from "vitest"

import { messageText, parseWebhook, phoneFromJid } from "@/lib/whatsapp/inbound"

const upsert = (over: Record<string, unknown> = {}, key: Record<string, unknown> = {}) => ({
  event: "messages.upsert",
  instance: "charles",
  data: {
    key: { remoteJid: "250781234567@s.whatsapp.net", fromMe: false, id: "ABC123", ...key },
    pushName: "Aline",
    message: { conversation: "Hello" },
    messageType: "conversation",
    ...over,
  },
})

describe("parseWebhook", () => {
  it("reads a plain text message", () => {
    expect(parseWebhook(upsert())).toEqual([{ type: "message", phone: "250781234567", pushName: "Aline", externalId: "ABC123", text: "Hello" }])
  })
  it("accepts the MESSAGES_UPSERT spelling and array data", () => {
    const body = { ...upsert(), event: "MESSAGES_UPSERT" }
    expect(parseWebhook({ ...body, data: [body.data] })).toHaveLength(1)
  })
  it("reads extended text, captions and labels media", () => {
    expect(messageText({ extendedTextMessage: { text: "see https://x.org" } })).toBe("see https://x.org")
    expect(messageText({ imageMessage: { caption: "my gate" } })).toBe("[image] my gate")
    expect(messageText({ imageMessage: {} })).toBe("[image]")
    expect(messageText({ audioMessage: {} })).toBe("[voice]")
    expect(parseWebhook(upsert({ message: { stickerMessage: {} } }))[0]).toMatchObject({ text: "[sticker]" })
  })
  it("ignores our own messages, groups and status broadcasts", () => {
    expect(parseWebhook(upsert({}, { fromMe: true }))).toEqual([])
    expect(parseWebhook(upsert({}, { remoteJid: "1203630@g.us" }))).toEqual([])
    expect(parseWebhook(upsert({}, { remoteJid: "status@broadcast" }))).toEqual([])
  })
  it("uses the alternate JID for privacy ids", () => {
    const events = parseWebhook(upsert({}, { remoteJid: "9988@lid", remoteJidAlt: "250788000111@s.whatsapp.net" }))
    expect(events[0]).toMatchObject({ phone: "250788000111" })
  })
  it("maps delivery receipts, never to anything else", () => {
    const update = (status: string, extra = {}) => ({ event: "messages.update", data: { keyId: "ABC123", status, ...extra } })
    expect(parseWebhook(update("DELIVERY_ACK"))).toEqual([{ type: "status", externalId: "ABC123", status: "DELIVERED" }])
    expect(parseWebhook(update("READ"))).toEqual([{ type: "status", externalId: "ABC123", status: "READ" }])
    expect(parseWebhook(update("SERVER_ACK"))).toEqual([])
    expect(parseWebhook({ event: "connection.update", data: { state: "open" } })).toEqual([])
    expect(parseWebhook(null)).toEqual([])
  })
  it("phoneFromJid rejects non-person ids", () => {
    expect(phoneFromJid("250781234567:12@s.whatsapp.net")).toBe("250781234567")
    expect(phoneFromJid("abc@g.us")).toBeNull()
    expect(phoneFromJid(undefined)).toBeNull()
  })
})

// ---- route + processing -------------------------------------------------

const state = vi.hoisted(() => ({
  inCount: 0,
  duplicate: false,
  created: [] as Array<Record<string, unknown>>,
  contactUpserts: [] as Array<Record<string, unknown>>,
  statusUpdates: [] as Array<Record<string, unknown>>,
  sent: [] as Array<Record<string, unknown>>,
}))

vi.mock("@/lib/db", () => ({
  db: {
    waContact: {
      upsert: vi.fn(async (args: Record<string, unknown>) => {
        state.contactUpserts.push(args)
        return { id: "c1" }
      }),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    waMessage: {
      count: vi.fn(async () => state.inCount),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (state.duplicate) {
          const { Prisma } = await import("@/generated/prisma/client")
          throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" })
        }
        state.created.push(data)
        return data
      }),
      updateMany: vi.fn(async (args: Record<string, unknown>) => {
        state.statusUpdates.push(args)
        return { count: 1 }
      }),
    },
  },
}))
vi.mock("@/lib/whatsapp/outbox", () => ({
  RESTAURANT_ID: "default",
  sendWhatsApp: vi.fn(async (input: Record<string, unknown>) => {
    state.sent.push(input)
    return { ok: true, fallbackUrl: null }
  }),
}))
vi.mock("@/lib/whatsapp/after", () => ({ runAfter: (task: () => Promise<unknown>) => void task() }))

import { POST } from "@/app/api/whatsapp/webhook/[secret]/route"

const call = (secret: string, body: unknown) =>
  POST(new Request("https://bu.databayt.org/api/whatsapp/webhook/x", { method: "POST", body: JSON.stringify(body) }) as never, {
    params: Promise.resolve({ secret }),
  })

beforeEach(() => {
  Object.assign(state, { inCount: 0, duplicate: false, created: [], contactUpserts: [], statusUpdates: [], sent: [] })
  vi.stubEnv("WHATSAPP_WEBHOOK_SECRET", "hook-secret")
})

describe("POST /api/whatsapp/webhook/[secret]", () => {
  it("404s on a wrong secret or when unset, and does nothing", async () => {
    expect((await call("nope", upsert())).status).toBe(404)
    expect((await call("hook-secret-longer", upsert())).status).toBe(404)
    vi.stubEnv("WHATSAPP_WEBHOOK_SECRET", "")
    expect((await call("", upsert())).status).toBe(404)
    expect(state.created).toHaveLength(0)
  })

  it("stores a first message as RECEIVED and auto-replies in en + rw", async () => {
    const res = await call("hook-secret", upsert())
    expect(res.status).toBe(200)
    expect(state.created[0]).toMatchObject({ direction: "IN", status: "RECEIVED", externalId: "ABC123", body: "Hello" })
    await vi.waitFor(() => expect(state.sent).toHaveLength(1))
    expect(state.sent[0]).toMatchObject({ phone: "250781234567", kind: "auto" })
    expect(String(state.sent[0].text)).toContain("/rw/order")
  })

  it("does not auto-reply to a returning contact, except for a menu keyword", async () => {
    state.inCount = 3
    await call("hook-secret", upsert())
    await new Promise((r) => setTimeout(r, 10))
    expect(state.sent).toHaveLength(0)
    await call("hook-secret", upsert({ message: { conversation: "Menu" } }, { id: "ABC124" }))
    await vi.waitFor(() => expect(state.sent).toHaveLength(1))
  })

  it("is idempotent: a duplicate delivery sends nothing and still answers 200", async () => {
    state.duplicate = true
    const res = await call("hook-secret", upsert())
    expect(res.status).toBe(200)
    await new Promise((r) => setTimeout(r, 10))
    expect(state.sent).toHaveLength(0)
  })

  it("moves OUT messages forward on read receipts only", async () => {
    await call("hook-secret", { event: "messages.update", data: { keyId: "OUT1", status: "READ" } })
    expect(state.statusUpdates[0]).toMatchObject({
      where: { externalId: "OUT1", direction: "OUT", status: { in: ["SENT", "DELIVERED"] } },
      data: { status: "READ" },
    })
  })
})
