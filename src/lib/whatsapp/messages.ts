import { interpolate } from "@/components/internationalization/interpolate"
import { SITE_URL } from "@/lib/site"

/**
 * Text builders for the WhatsApp messages the app sends by itself. Pure: the
 * templates come from the dictionary (`dict.whatsapp`) in the order's locale.
 */

export type WhatsAppTemplates = {
  autoReply: string
  confirmed: string
  readyPickup: string
  onTheWay: string
  onTheWayNoRider: string
  completed: string
  riderLink: string
}

export type OrderUpdateKind = "confirmed" | "ready_pickup" | "on_the_way" | "completed"

export function trackUrl(locale: string, publicToken: string, base: string = SITE_URL): string {
  return `${base}/${locale}/track/${publicToken}`
}

export function riderUrl(locale: string, riderToken: string, base: string = SITE_URL): string {
  return `${base}/${locale}/r/${riderToken}`
}

export function menuUrl(locale: string, base: string = SITE_URL): string {
  return `${base}/${locale}/order`
}

export function firstName(full: string | null | undefined): string {
  return (full ?? "").trim().split(/\s+/)[0] ?? ""
}

export function orderUpdateText(
  t: WhatsAppTemplates,
  kind: OrderUpdateKind,
  p: { name: string; number: number; url: string; rider?: string | null }
): string {
  const params = { name: firstName(p.name), number: p.number, url: p.url, rider: firstName(p.rider) }
  switch (kind) {
    case "confirmed":
      return interpolate(t.confirmed, params)
    case "ready_pickup":
      return interpolate(t.readyPickup, params)
    case "on_the_way":
      return interpolate(params.rider ? t.onTheWay : t.onTheWayNoRider, params)
    case "completed":
      return interpolate(t.completed, params)
  }
}

/** First-contact / "menu" reply: the same text in each given locale, blank line between. */
export function autoReplyText(templates: WhatsAppTemplates[], restaurant: string, locales: string[]): string {
  return templates
    .map((t, i) => interpolate(t.autoReply, { restaurant, url: menuUrl(locales[i] ?? "en") }))
    .join("\n\n")
}

const MENU_WORDS = new Set(["menu", "order", "ifunguro", "قائمة"])

/** Is the whole message just a request for the menu? (case-insensitive, trims punctuation) */
export function isMenuKeyword(text: string): boolean {
  const word = text.trim().toLowerCase().replace(/[\s.!?؟]+$/g, "")
  return MENU_WORDS.has(word)
}

/** The line appended to a rider message so the rider can close the order. */
export function riderLinkLine(t: Pick<WhatsAppTemplates, "riderLink">, url: string): string {
  return interpolate(t.riderLink, { url })
}
