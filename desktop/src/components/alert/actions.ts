// alert — the TS face of rust.rs. The chime itself is native; this only mutes it and tests it.
import { call, inTauri } from "@/lib/tauri"

export const alertSetMuted = (muted: boolean) => (inTauri() ? call<void>("alert", "alert_set_muted", { muted }) : Promise.resolve())
export const alertTest = () => call<void>("alert", "alert_test")
export const alertAttention = (on: boolean) => (inTauri() ? call<void>("alert", "alert_attention", { on }) : Promise.resolve())
