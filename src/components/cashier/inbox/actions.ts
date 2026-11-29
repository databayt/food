"use server"

import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { getStaffSession } from "@/lib/auth"
import { assertRateLimit, RateLimitError } from "@/lib/rate-limit"
import { listInbox, openThread, replyToContact, unreadCount, type InboxList, type InboxThread } from "@/lib/whatsapp/inbox"
import { ROUTE_ROLES } from "@/routes"

/** Unread badge in the cashier header (polled). */
export async function fetchUnread(): Promise<ActionResponse<number>> {
  const session = await getStaffSession(ROUTE_ROLES.cashier)
  if (!session) return fail("FORBIDDEN")
  return ok(await unreadCount())
}

export async function fetchInbox(): Promise<ActionResponse<InboxList>> {
  const session = await getStaffSession(ROUTE_ROLES.cashier)
  if (!session) return fail("FORBIDDEN")
  return ok(await listInbox())
}

/** Opening a conversation marks it read. */
export async function fetchThread(contactId: string): Promise<ActionResponse<InboxThread>> {
  const session = await getStaffSession(ROUTE_ROLES.cashier)
  if (!session) return fail("FORBIDDEN")
  if (typeof contactId !== "string" || !contactId) return fail("VALIDATION")
  return openThread(contactId)
}

export async function sendReply(contactId: string, text: string): Promise<ActionResponse<{ sent: boolean; fallbackUrl: string | null }>> {
  const session = await getStaffSession(ROUTE_ROLES.cashier)
  if (!session) return fail("FORBIDDEN")
  try {
    await assertRateLimit("mutation", session.user.id)
  } catch (error) {
    if (error instanceof RateLimitError) return fail("RATE_LIMITED")
    throw error
  }
  if (typeof contactId !== "string" || typeof text !== "string") return fail("VALIDATION")
  return replyToContact(contactId, text)
}
