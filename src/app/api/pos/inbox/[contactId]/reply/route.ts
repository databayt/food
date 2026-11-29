import * as z from "zod"

import { posError, requireDevice } from "@/lib/pos/device-auth"
import { replyToContact } from "@/lib/whatsapp/inbox"

export const dynamic = "force-dynamic"

const Body = z.object({ text: z.string().min(1).max(1000) })

/** Desktop POS: reply on WhatsApp. `fallbackUrl` is set when Evolution could not send. */
export async function POST(request: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const device = await requireDevice(request)
  if (device instanceof Response) return device
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return posError(400, "VALIDATION")
  const { contactId } = await params
  const result = await replyToContact(contactId, parsed.data.text, device.restaurantId)
  return Response.json(result, { status: result.success ? 200 : result.error === "NOT_FOUND" ? 404 : 400 })
}
