import { requireDevice } from "@/lib/pos/device-auth"
import { listInbox } from "@/lib/whatsapp/inbox"

export const dynamic = "force-dynamic"

/** Desktop POS: WhatsApp contacts (unread first) and whether the phone is paired. */
export async function GET(request: Request) {
  const device = await requireDevice(request)
  if (device instanceof Response) return device
  return Response.json({ success: true, data: await listInbox(device.restaurantId) })
}
