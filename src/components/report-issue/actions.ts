"use server"

import { auth } from "@/auth"
import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { assertRateLimit, getClientId, RateLimitError } from "@/lib/rate-limit"
import { resolveServiceEnv } from "@/lib/report-service/config"
import { serviceBody, type ReportInput } from "@/lib/report-service/schema"
import { postReport } from "@/lib/report-service/submit"

/** Which restaurant it came from: each has its own address. */
function restaurantHost(): string | undefined {
  try {
    return new URL(process.env.NEXT_PUBLIC_APP_URL ?? "").hostname
  } catch {
    return undefined
  }
}

/** Open to everyone, guests included. Who sent it comes from the session, never from the browser. */
export async function submitReport(input: ReportInput & { website?: string }): Promise<ActionResponse> {
  // A field no person sees: a bot fills it, and gets the same answer as a real report.
  if (input?.website) return ok(undefined)
  const client = await getClientId()
  try {
    await assertRateLimit("report", client)
  } catch (error) {
    if (error instanceof RateLimitError) return fail("RATE_LIMITED")
    throw error
  }
  const env = resolveServiceEnv()
  if (!env) return fail("REPORT_NOT_CONNECTED")
  const user = (await auth().catch(() => null))?.user
  const reporter = user?.id && user.role ? { id: user.id, role: user.role } : null
  const body = serviceBody(input, reporter, restaurantHost())
  if (!body) return fail("REPORT_TOO_SHORT")
  // The service tells staff apart by id; only a guest needs the address, against spam.
  return postReport(env, body, reporter || client === "unknown" ? undefined : client)
}
