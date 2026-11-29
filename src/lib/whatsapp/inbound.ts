/**
 * Parse Evolution API v2 webhook bodies into plain events. Pure (no I/O) so
 * the fixtures in tests/lib/whatsapp-webhook.test.ts pin the shapes we rely on.
 */

export type InboundMessage = {
  type: "message"
  /** Digits only, country code first. */
  phone: string
  pushName: string | null
  externalId: string
  text: string
}

export type InboundStatus = {
  type: "status"
  externalId: string
  status: "DELIVERED" | "READ"
}

export type InboundEvent = InboundMessage | InboundStatus

type Json = Record<string, unknown>
const obj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null)
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null)

/** "messages.upsert" and "MESSAGES_UPSERT" are the same event. */
export function normalizeEvent(raw: unknown): string {
  return typeof raw === "string" ? raw.toLowerCase().replace(/_/g, ".") : ""
}

const MEDIA_LABELS: Record<string, string> = {
  imageMessage: "[image]",
  videoMessage: "[video]",
  audioMessage: "[voice]",
  documentMessage: "[document]",
  stickerMessage: "[sticker]",
  locationMessage: "[location]",
  contactMessage: "[contact]",
}

/** Text of a message: plain, extended (links/replies), a caption, or "[image]" etc. */
export function messageText(message: unknown): string {
  const m = obj(message)
  if (!m) return ""
  const plain = str(m.conversation)
  if (plain) return plain
  const extended = str(obj(m.extendedTextMessage)?.text)
  if (extended) return extended
  for (const [key, label] of Object.entries(MEDIA_LABELS)) {
    const part = obj(m[key])
    if (!part) continue
    const caption = str(part.caption)
    return caption ? `${label} ${caption}` : label
  }
  return ""
}

/** Phone digits from a JID, or null for groups, broadcasts and anything not a person. */
export function phoneFromJid(jid: unknown): string | null {
  const s = str(jid)
  if (!s || s.endsWith("@g.us") || s.includes("status@broadcast") || s.endsWith("@broadcast")) return null
  const m = s.match(/^(\d{6,16})(?::\d+)?@s\.whatsapp\.net$/)
  return m ? m[1] : null
}

function parseUpsert(data: Json): InboundMessage | null {
  const key = obj(data.key)
  if (!key || key.fromMe === true) return null
  // Privacy ids ("…@lid") carry the real number in remoteJidAlt.
  const phone = phoneFromJid(key.remoteJid) ?? phoneFromJid(key.remoteJidAlt)
  const externalId = str(key.id)
  if (!phone || !externalId) return null
  const text = messageText(data.message)
  return { type: "message", phone, pushName: str(data.pushName), externalId, text: text || "[message]" }
}

const STATUS_MAP: Record<string, InboundStatus["status"]> = {
  DELIVERY_ACK: "DELIVERED",
  DELIVERED: "DELIVERED",
  READ: "READ",
  PLAYED: "READ",
}

function parseUpdate(data: Json): InboundStatus | null {
  const externalId = str(data.keyId) ?? str(data.messageId) ?? str(obj(data.key)?.id)
  const status = STATUS_MAP[String(data.status ?? "").toUpperCase()]
  if (!externalId || !status) return null
  if (data.fromMe === false) return null
  return { type: "status", externalId, status }
}

export function parseWebhook(body: unknown): InboundEvent[] {
  const root = obj(body)
  if (!root) return []
  const event = normalizeEvent(root.event)
  const items = Array.isArray(root.data) ? root.data : [root.data]
  const out: InboundEvent[] = []
  for (const item of items) {
    const data = obj(item)
    if (!data) continue
    const parsed = event === "messages.upsert" ? parseUpsert(data) : event === "messages.update" ? parseUpdate(data) : null
    if (parsed) out.push(parsed)
  }
  return out
}
