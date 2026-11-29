import "server-only"

import { Prisma } from "@/generated/prisma/client"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { db } from "@/lib/db"
import { BRAND_NAME } from "@/lib/site"

import { parseWebhook, type InboundMessage, type InboundStatus } from "./inbound"
import { autoReplyText, isMenuKeyword } from "./messages"
import { RESTAURANT_ID, sendWhatsApp } from "./outbox"
import { runAfter } from "./after"

/** Stored inbound message, or null when this webhook delivery was a duplicate. */
async function storeMessage(m: InboundMessage): Promise<{ firstContact: boolean } | null> {
  const now = new Date()
  const contact = await db.waContact.upsert({
    where: { restaurantId_phone: { restaurantId: RESTAURANT_ID, phone: m.phone } },
    update: { lastMessageAt: now, unreadCount: { increment: 1 }, ...(m.pushName ? { name: m.pushName } : {}) },
    create: { restaurantId: RESTAURANT_ID, phone: m.phone, name: m.pushName, lastMessageAt: now, unreadCount: 1 },
    select: { id: true },
  })
  const before = await db.waMessage.count({ where: { contactId: contact.id, direction: "IN" } })
  try {
    await db.waMessage.create({
      data: { contactId: contact.id, direction: "IN", body: m.text, status: "RECEIVED", externalId: m.externalId },
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // Same webhook twice: undo the unread bump the upsert just made.
      await db.waContact.updateMany({ where: { id: contact.id, unreadCount: { gt: 0 } }, data: { unreadCount: { decrement: 1 } } })
      return null
    }
    throw error
  }
  return { firstContact: before === 0 }
}

async function sendAutoReply(phone: string): Promise<void> {
  const [en, rw] = await Promise.all([getDictionary("en"), getDictionary("rw")])
  const text = autoReplyText([en.whatsapp, rw.whatsapp], BRAND_NAME, ["en", "rw"])
  await sendWhatsApp({ phone, text, kind: "auto" })
}

async function applyStatus(s: InboundStatus): Promise<void> {
  // Never move backwards: READ is final, DELIVERED only replaces SENT.
  const from = s.status === "READ" ? (["SENT", "DELIVERED"] as const) : (["SENT"] as const)
  await db.waMessage.updateMany({
    where: { externalId: s.externalId, direction: "OUT", status: { in: [...from] } },
    data: { status: s.status },
  })
}

/** Apply one Evolution webhook body. Throws only on database errors. */
export async function processWebhook(body: unknown): Promise<void> {
  for (const event of parseWebhook(body)) {
    if (event.type === "status") {
      await applyStatus(event)
      continue
    }
    const stored = await storeMessage(event)
    if (stored && (stored.firstContact || isMenuKeyword(event.text))) {
      runAfter(() => sendAutoReply(event.phone))
    }
  }
}
