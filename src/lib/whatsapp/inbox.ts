import "server-only"

import type { ActionResponse } from "@/lib/action-response"
import { fail, ok } from "@/lib/action-response"
import { db } from "@/lib/db"
import { sanitizeMultiline } from "@/lib/sanitization"

import { instanceStatus, type InstanceState } from "./evolution"
import { RESTAURANT_ID, sendWhatsApp } from "./outbox"

export type InboxContact = {
  id: string
  phone: string
  name: string | null
  unreadCount: number
  lastMessageAt: string | null
  preview: string
  previewDirection: "IN" | "OUT" | null
}

export type InboxMessage = {
  id: string
  direction: "IN" | "OUT"
  body: string
  status: string
  kind: string | null
  createdAt: string
}

export type InboxList = { contacts: InboxContact[]; unread: number; connection: InstanceState }
export type InboxThread = { contact: { id: string; phone: string; name: string | null }; messages: InboxMessage[] }

/** Unread first, then newest. */
export async function listInbox(restaurantId: string = RESTAURANT_ID): Promise<InboxList> {
  const [rows, connection] = await Promise.all([
    db.waContact.findMany({
      where: { restaurantId, lastMessageAt: { not: null } },
      orderBy: [{ lastMessageAt: "desc" }],
      take: 100,
      select: {
        id: true,
        phone: true,
        name: true,
        unreadCount: true,
        lastMessageAt: true,
        messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, direction: true } },
      },
    }),
    instanceStatus(),
  ])
  const contacts = rows
    .map((r) => ({
      id: r.id,
      phone: r.phone,
      name: r.name,
      unreadCount: r.unreadCount,
      lastMessageAt: r.lastMessageAt?.toISOString() ?? null,
      preview: r.messages[0]?.body.slice(0, 120) ?? "",
      previewDirection: r.messages[0]?.direction ?? null,
    }))
    .sort((a, b) => Number(b.unreadCount > 0) - Number(a.unreadCount > 0))
  return { contacts, unread: contacts.reduce((n, c) => n + c.unreadCount, 0), connection }
}

export async function unreadCount(restaurantId: string = RESTAURANT_ID): Promise<number> {
  const sum = await db.waContact.aggregate({ where: { restaurantId }, _sum: { unreadCount: true } })
  return sum._sum.unreadCount ?? 0
}

/** The conversation, oldest first; opening it marks it read. */
export async function openThread(contactId: string, restaurantId: string = RESTAURANT_ID): Promise<ActionResponse<InboxThread>> {
  const contact = await db.waContact.findFirst({ where: { id: contactId, restaurantId }, select: { id: true, phone: true, name: true, unreadCount: true } })
  if (!contact) return fail("NOT_FOUND")
  if (contact.unreadCount > 0) await db.waContact.update({ where: { id: contact.id }, data: { unreadCount: 0 } })
  const rows = await db.waMessage.findMany({
    where: { contactId: contact.id },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, direction: true, body: true, status: true, kind: true, createdAt: true },
  })
  return ok({
    contact: { id: contact.id, phone: contact.phone, name: contact.name },
    messages: rows.reverse().map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })),
  })
}

/** Staff reply. `fallbackUrl` is set when Evolution could not send it. */
export async function replyToContact(
  contactId: string,
  rawText: string,
  restaurantId: string = RESTAURANT_ID
): Promise<ActionResponse<{ sent: boolean; fallbackUrl: string | null }>> {
  const text = sanitizeMultiline(rawText).slice(0, 1000)
  if (!text) return fail("VALIDATION")
  const contact = await db.waContact.findFirst({ where: { id: contactId, restaurantId }, select: { phone: true } })
  if (!contact) return fail("NOT_FOUND")
  const result = await sendWhatsApp({ restaurantId, phone: contact.phone, text, kind: "reply" })
  return ok({ sent: result.ok, fallbackUrl: result.ok ? null : result.fallbackUrl })
}
