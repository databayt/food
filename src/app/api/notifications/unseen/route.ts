import { NextResponse } from "next/server"

import { countUnseen } from "@/components/admin/notifications/queries"
import { getStaffSession } from "@/lib/auth"
import { ROUTE_ROLES } from "@/routes"

/**
 * The number on the header bell. A plain request on purpose: server actions
 * of one page wait for each other, and a poll must never hold up a tap.
 */
export const dynamic = "force-dynamic"

export async function GET() {
  const session = await getStaffSession(ROUTE_ROLES.admin)
  if (!session) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 })
  return NextResponse.json({ unseen: await countUnseen(session.user) }, { headers: { "cache-control": "no-store" } })
}
