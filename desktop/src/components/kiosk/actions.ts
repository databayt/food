// kiosk — the TS face of rust.rs (fullscreen, start with the computer).
import { call, inTauri } from "@/lib/tauri"

import type { KioskState } from "./types"

export type { KioskState }

export const kioskGet = () => (inTauri() ? call<KioskState>("kiosk", "kiosk_get") : Promise.resolve(null))
export const kioskSetFullscreen = (on: boolean) => call<KioskState>("kiosk", "kiosk_set_fullscreen", { on })
export const kioskSetAutostart = (on: boolean) => call<KioskState>("kiosk", "kiosk_set_autostart", { on })
