import { requireDevice } from "@/lib/pos/device-auth"
import { listActiveRiders } from "@/lib/riders/dispatch"

export const dynamic = "force-dynamic"

/** Active riders for the desktop POS "send to rider" picker. */
export async function GET(request: Request) {
  const device = await requireDevice(request)
  if (device instanceof Response) return device
  return Response.json({ success: true, data: await listActiveRiders() })
}
