import "server-only"

import { fail, type ActionResponse } from "@/lib/action-response"
import { toLocale, type Locale } from "@/components/internationalization/config"

import { posError, requireDevice, type PosDevice } from "./device-auth"
import type { PosActor } from "./actor"

/**
 * HTTP status for an ActionResponse failure. The body is always the
 * ActionResponse JSON; the status tells the desktop app whether a retry can
 * help: 5xx / 429 / network = retry later, 4xx = the request itself is final.
 */
const STATUS_BY_ERROR: Record<string, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  STALE_STATE: 409,
  ALREADY_PAID: 409,
  INVALID_TRANSITION: 409,
  GENERIC: 500,
  NETWORK: 500,
}

/** `ok` → 200, failures → their mapped status (422 for validation and business rules). */
export function respond<T>(result: ActionResponse<T>, init: ResponseInit = {}): Response {
  const status = result.success ? 200 : (STATUS_BY_ERROR[result.error] ?? 422)
  const headers = new Headers(init.headers)
  headers.set("Cache-Control", "no-store")
  return Response.json(result, { ...init, status, headers })
}

/** JSON body or null when missing / not an object. */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json()
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Empty body is `{}` (cash with no tender, resend with no phone); broken JSON is VALIDATION. */
export async function readJsonOrEmpty(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text()
  if (!text.trim()) return {}
  try {
    const body: unknown = JSON.parse(text)
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function localeParam(request: Request): Locale {
  return toLocale(new URL(request.url).searchParams.get("locale"))
}

/**
 * Wrap a device-authenticated handler: 401 without a valid token, 500 (never
 * a stack trace) on an unexpected error.
 */
export async function withDevice(
  request: Request,
  handler: (ctx: { device: PosDevice; actor: PosActor }) => Promise<Response>
): Promise<Response> {
  try {
    const device = await requireDevice(request)
    if (device instanceof Response) return device
    return await handler({ device, actor: { kind: "device", deviceId: device.id, name: device.name } })
  } catch (error) {
    console.error("[api/pos] failed", error)
    return respond(fail("GENERIC"))
  }
}

export { posError }
