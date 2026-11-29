import { fail, ok } from "@/lib/action-response"
import { db } from "@/lib/db"
import { PairRequestSchema } from "@/lib/pos/contract"
import { hashDeviceToken, newDeviceToken } from "@/lib/pos/device-auth"
import { readJson, respond } from "@/lib/pos/http"
import { assertRateLimit, getClientId, RateLimitError } from "@/lib/rate-limit"
import { sanitizeInput } from "@/lib/sanitization"

export const dynamic = "force-dynamic"

/**
 * Pair a desktop POS: the admin shows a 6-digit code (Admin → Devices); the
 * app trades it, once, for its bearer token. No auth — the code is the proof.
 * Unknown, expired, used and revoked codes all answer the same.
 */
export async function POST(request: Request) {
  try {
    await assertRateLimit("pair", await getClientId())
    await assertRateLimit("pair-all", "all")
  } catch (error) {
    if (error instanceof RateLimitError) return respond(fail("RATE_LIMITED", { details: { retryAfter: error.retryAfter } }))
    console.error("[api/pos/pair] rate limit failed", error)
    return respond(fail("GENERIC"))
  }

  const body = await readJson(request)
  const parsed = PairRequestSchema.safeParse(body)
  if (!parsed.success) return respond(fail("VALIDATION"))
  const { code } = parsed.data
  const name = sanitizeInput(parsed.data.name) || "POS"

  try {
    const now = new Date()
    const device = await db.device.findFirst({
      where: { pairingCode: code, revokedAt: null, pairingExpiresAt: { gt: now } },
      select: { id: true, restaurant: { select: { name: true } } },
    })
    if (!device) return respond(fail("PAIRING_CODE_INVALID"))

    const token = newDeviceToken()
    // Conditional on the code still being there: two apps racing on one code, one wins.
    const claimed = await db.device.updateMany({
      where: { id: device.id, pairingCode: code, revokedAt: null },
      data: { tokenHash: await hashDeviceToken(token), pairingCode: null, pairingExpiresAt: null, name, lastSeenAt: now },
    })
    if (claimed.count !== 1) return respond(fail("PAIRING_CODE_INVALID"))

    return respond(ok({ token, device: { id: device.id, name }, restaurant: { name: device.restaurant.name } }))
  } catch (error) {
    console.error("[api/pos/pair] failed", error)
    return respond(fail("GENERIC"))
  }
}
