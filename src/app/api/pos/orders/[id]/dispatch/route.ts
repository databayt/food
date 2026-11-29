import * as z from "zod"

import { dispatchToRider } from "@/lib/riders/dispatch"
import { posError, requireDevice } from "@/lib/pos/device-auth"

export const dynamic = "force-dynamic"

const Body = z.object({ riderId: z.string().min(1).max(40), expectedStatus: z.string().min(1).max(20), lang: z.string().max(5).optional() })

/** Desktop POS: hand a READY delivery to a rider. Same core as the cashier's action. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const device = await requireDevice(request)
  if (device instanceof Response) return device
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return posError(400, "VALIDATION")
  const { id } = await params
  const result = await dispatchToRider({ orderId: id, ...parsed.data, actorId: null })
  return Response.json(result, { status: result.success ? 200 : result.error === "NOT_FOUND" ? 404 : result.error === "GENERIC" ? 500 : 409 })
}
