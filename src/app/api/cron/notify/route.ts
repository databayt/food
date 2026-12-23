import { NextResponse, type NextRequest } from "next/server"

import { noteRun, refuseCron } from "@/lib/jobs"
import { runNotifications } from "@/lib/notifications/run"

/**
 * Scheduled notifications (the same Cloudflare cron as /api/cron/settle, called
 * after it — cf/worker.js): stock alerts, finished reports, things waiting for
 * a person, and WhatsApp messages to whoever asked for them. Its own request,
 * so nothing here can get in the way of settling money.
 */
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const refused = refuseCron(request)
  if (refused) return refused
  const { failed, ...counts } = await runNotifications()
  await noteRun("notify", failed.length ? failed.join(", ") : null)
  return NextResponse.json({ ok: failed.length === 0, ...counts, failed }, { status: failed.length ? 500 : 200 })
}
