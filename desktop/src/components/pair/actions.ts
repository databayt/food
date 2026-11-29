// pair — the TS face of rust.rs (Tauri IPC). The token never comes back: only who this device is.
import { call, inTauri } from "@/lib/tauri"

import type { PairInfo } from "./types"

export type { PairInfo }

export const pairStatus = () => (inTauri() ? call<PairInfo | null>("pair", "pair_status") : Promise.resolve(null))

/** Exchanges the 6-digit code for a device token (kept in the OS keychain). Rejects with the server's error code. */
export const pairDevice = (serverUrl: string, code: string, name: string) => call<PairInfo>("pair", "pair_device", { serverUrl, code, name })

export const pairForget = () => call<void>("pair", "pair_forget")
