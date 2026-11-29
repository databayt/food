import "server-only"

import { db } from "@/lib/db"

/**
 * Paired cashier devices (the desktop POS) call /api/pos/* with
 * `Authorization: Bearer <token>`. The database keeps only the token's
 * SHA-256, so a leaked table can't sign in. An admin pairs a device with a
 * short-lived code (Admin → Devices) and can revoke it at any time.
 */

export type PosDevice = { id: string; restaurantId: string; name: string }

const SEEN_EVERY_MS = 60_000

/** A new random device token: 32 bytes, base64url. Shown to the device once, never stored. */
export function newDeviceToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export async function hashDeviceToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

/** JSON error in the same shape as ActionResponse failures. */
export function posError(status: number, error: string): Response {
  return Response.json({ success: false, error }, { status })
}

/**
 * The calling device, or a 401 Response to return as is.
 *
 *   const device = await requireDevice(request)
 *   if (device instanceof Response) return device
 */
export async function requireDevice(request: Request): Promise<PosDevice | Response> {
  const header = request.headers.get("authorization") ?? ""
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : ""
  if (!token) return posError(401, "UNAUTHORIZED")

  const device = await db.device.findUnique({
    where: { tokenHash: await hashDeviceToken(token) },
    select: { id: true, restaurantId: true, name: true, revokedAt: true, lastSeenAt: true },
  })
  if (!device || device.revokedAt) return posError(401, "UNAUTHORIZED")

  if (!device.lastSeenAt || Date.now() - device.lastSeenAt.getTime() > SEEN_EVERY_MS) {
    await db.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } })
  }
  return { id: device.id, restaurantId: device.restaurantId, name: device.name }
}
