import "server-only"

import { db } from "@/lib/db"
import { toWhatsAppDigits } from "@/lib/order/phone"
import { whatsAppHref } from "@/lib/order/whatsapp"

import { isWhatsAppConfigured, sendLocation, sendText } from "./evolution"

export const RESTAURANT_ID = "default"

export type WaKind = "reply" | "order_update" | "rider" | "auto"

export type SendInput = {
  restaurantId?: string
  phone: string
  text: string
  kind: WaKind
  orderId?: string
  location?: { lat: number; lng: number; name?: string }
}

export type SendOutcome = {
  ok: boolean
  /** wa.me link with the text prefilled — open it when Evolution can't send. */
  fallbackUrl: string | null
  error?: string
}

/**
 * Send a WhatsApp message through Evolution and record it. Never throws.
 * The message row is written first (QUEUED) so a crash still leaves a trace,
 * then flipped to SENT or FAILED.
 */
export async function sendWhatsApp(input: SendInput): Promise<SendOutcome> {
  const restaurantId = input.restaurantId ?? RESTAURANT_ID
  const digits = toWhatsAppDigits(input.phone) ?? input.phone.replace(/\D/g, "")
  const fallbackUrl = whatsAppHref(input.phone, input.text)
  if (!digits) return { ok: false, fallbackUrl, error: "PHONE_INVALID" }

  let messageId: string | null = null
  try {
    const contact = await db.waContact.upsert({
      where: { restaurantId_phone: { restaurantId, phone: digits } },
      update: { lastMessageAt: new Date() },
      create: { restaurantId, phone: digits, lastMessageAt: new Date() },
      select: { id: true },
    })
    const row = await db.waMessage.create({
      data: {
        contactId: contact.id,
        direction: "OUT",
        body: input.text,
        status: "QUEUED",
        kind: input.kind,
        orderId: input.orderId ?? null,
      },
      select: { id: true },
    })
    messageId = row.id
  } catch (error) {
    console.error("[whatsapp] could not record outgoing message", error)
  }

  let result: Awaited<ReturnType<typeof sendText>> = { ok: false, error: "NOT_CONFIGURED" }
  if (isWhatsAppConfigured()) {
    result = await sendText(digits, input.text)
    // The pin is a courtesy: its failure never fails the message.
    if (result.ok && input.location) await sendLocation(digits, input.location.lat, input.location.lng, input.location.name)
  }

  if (messageId) {
    try {
      await db.waMessage.update({
        where: { id: messageId },
        data: result.ok ? { status: "SENT", externalId: result.externalId ?? null } : { status: "FAILED" },
      })
    } catch (error) {
      console.error("[whatsapp] could not update message status", error)
    }
  }
  return { ok: result.ok, fallbackUrl, error: result.error }
}
