// store — the TS face of rust.rs (Tauri IPC). Outside the app there is no local database: reads are empty.
import { call, inTauri } from "@/lib/tauri"

import type { MenuRow, OutboxRow, OutboxStats, SyncedTicket } from "./types"

export type { MenuRow, OutboxRow, OutboxStats, SyncedTicket }

export const menuGet = (locale: string) => (inTauri() ? call<MenuRow | null>("store", "menu_get", { locale }) : Promise.resolve(null))
export const menuPut = (locale: string, version: string, json: string) => call<void>("store", "menu_put", { locale, version, json })

export const outboxAdd = (idempotencyKey: string, payload: string, offlineTicket: string | null) =>
  call<void>("store", "outbox_add", { idempotencyKey, payload, offlineTicket })
export const outboxListPending = () => call<OutboxRow[]>("store", "outbox_list_pending")
export const outboxListDead = () => (inTauri() ? call<OutboxRow[]>("store", "outbox_list_dead") : Promise.resolve([]))
export const outboxRetry = (idempotencyKey: string) => call<void>("store", "outbox_retry", { idempotencyKey })
export const outboxStats = () => (inTauri() ? call<OutboxStats>("store", "outbox_stats") : Promise.resolve({ pending: 0, dead: 0 }))
export const outboxSyncedTickets = () => (inTauri() ? call<SyncedTicket[]>("store", "outbox_synced_tickets") : Promise.resolve([]))
export const nextOfflineTicket = () => call<string>("store", "next_offline_ticket")

/** A stored setting, parsed from JSON; `fallback` when unset, unreadable or outside the app. */
export async function settingGet<T>(key: string, fallback: T): Promise<T> {
  if (!inTauri()) return fallback
  try {
    const raw = await call<string | null>("store", "setting_get", { key })
    return raw == null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export const settingSet = (key: string, value: unknown) => call<void>("store", "setting_set", { key, value: JSON.stringify(value) })

/** Raw string settings the Rust side reads itself (`locale`, `device_seq`): stored as typed, not as JSON. */
export const settingGetRaw = async (key: string): Promise<string | null> => (inTauri() ? call<string | null>("store", "setting_get", { key }).catch(() => null) : null)
export const settingSetRaw = (key: string, value: string) => call<void>("store", "setting_set", { key, value })
