// sync — the TS face of rust.rs (Tauri IPC). Every server call goes through Rust: the token never reaches the page.
import type { ApiFailure } from "@/lib/contract"
import { call, inTauri } from "@/lib/tauri"

import type { ApiReply, SyncStatus } from "./types"

export type { ApiReply, SyncStatus }

export type Api<T> =
  | { ok: true; status: number; data: T }
  // `offline` = no answer from the server at all (no connection, timeout or 5xx): the request may or may not have arrived.
  | { ok: false; offline: boolean; status: number; error: string; errors?: ApiFailure["errors"]; details?: ApiFailure["details"] }

/** One call to `/api/pos/…`. Never throws on a network problem: `offline` says so. */
export async function api<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<Api<T>> {
  if (!inTauri()) return { ok: false, offline: true, status: 0, error: "OFFLINE" }
  let reply: ApiReply
  try {
    reply = await call<ApiReply>("sync", "api_request", { request: { method, path, body: body ?? null, etag: null } })
  } catch (e) {
    // NotPaired / Forbidden come back as a rejected promise with a sentence.
    return { ok: false, offline: false, status: 0, error: typeof e === "string" ? e : "GENERIC" }
  }
  const b = reply.body as { success?: boolean; data?: T; error?: string; errors?: ApiFailure["errors"]; details?: ApiFailure["details"] } | null
  if (reply.ok && b?.success !== false) return { ok: true, status: reply.status, data: b?.data as T }
  return { ok: false, offline: reply.offline, status: reply.status, error: b?.error ?? (reply.offline ? "OFFLINE" : "GENERIC"), errors: b?.errors, details: b?.details }
}

export const syncStatus = () => call<SyncStatus>("sync", "sync_status")
/** Wake the loop: poll the queue and the menu now. */
export const syncKick = () => (inTauri() ? call<void>("sync", "sync_kick") : Promise.resolve())
