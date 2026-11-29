import { createHash, timingSafeEqual } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"

import { processWebhook } from "@/lib/whatsapp/webhook"

/**
 * Evolution API → us. The secret in the path is the only credential Evolution
 * can present, so anything else is a 404 (not a 401: the URL isn't advertised).
 * Valid calls always answer 200 — a retry storm helps nobody — and failures
 * are logged.
 */
export const dynamic = "force-dynamic"

function sameSecret(given: string, expected: string): boolean {
  // Hash first so the comparison is constant-time even across lengths.
  const a = createHash("sha256").update(given).digest()
  const b = createHash("sha256").update(expected).digest()
  return timingSafeEqual(a, b)
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ secret: string }> }) {
  const expected = process.env.WHATSAPP_WEBHOOK_SECRET?.trim()
  const { secret } = await params
  if (!expected || !sameSecret(secret, expected)) return new NextResponse(null, { status: 404 })

  try {
    await processWebhook(await request.json())
  } catch (error) {
    console.error("[whatsapp] webhook failed", error)
  }
  return NextResponse.json({ ok: true })
}
