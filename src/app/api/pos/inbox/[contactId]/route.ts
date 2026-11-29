import { requireDevice } from "@/lib/pos/device-auth"
import { openThread } from "@/lib/whatsapp/inbox"

export const dynamic = "force-dynamic"

/** Desktop POS: one conversation (opening it marks it read). */
export async function GET(request: Request, { params }: { params: Promise<{ contactId: string }> }) {
  const device = await requireDevice(request)
  if (device instanceof Response) return device
  const { contactId } = await params
  const result = await openThread(contactId, device.restaurantId)
  return Response.json(result, { status: result.success ? 200 : 404 })
}
