import "server-only"

import { fail, ok, type ActionResponse } from "@/lib/action-response"

import type { ServiceEnv } from "./config"

/** One POST to the shared report service (codebase/services/report). The key never reaches the browser. */
export async function postReport(env: ServiceEnv, body: Record<string, unknown>, clientIp?: string): Promise<ActionResponse> {
  const headers = new Headers({ "content-type": "application/json", "x-app-id": env.appId, "x-app-key": env.appKey })
  if (clientIp) headers.set("x-forwarded-for", clientIp)
  try {
    const res = await fetch(`${env.url}/v1/reports`, { method: "POST", headers, body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(15_000) })
    if (res.ok) {
      const { ref } = (await res.json()) as { ref?: unknown }
      return typeof ref === "string" && ref ? ok(undefined) : fail("REPORT_NOT_SENT")
    }
    console.error(`[report] service answered ${res.status}`)
    if (res.status === 401 || res.status === 403) return fail("REPORT_NOT_CONNECTED")
    return fail(res.status === 400 || res.status === 422 ? "REPORT_TOO_SHORT" : "REPORT_NOT_SENT")
  } catch (error) {
    console.error("[report] service unreachable", error instanceof Error ? error.name : "")
    return fail("REPORT_NOT_SENT")
  }
}
