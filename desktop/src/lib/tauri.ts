// The one door to Rust. Outside the app (next dev in a browser) every call is refused with a clear message.
import { invoke, isTauri } from "@tauri-apps/api/core"
import { listen, type UnlistenFn } from "@tauri-apps/api/event"

export const inTauri = (): boolean => {
  try {
    return isTauri()
  } catch {
    return false
  }
}

/** Calls a feature's command: `call("store", "menu_get", {locale})` → `plugin:store|menu_get`. */
export async function call<T>(plugin: string, command: string, args?: Record<string, unknown>): Promise<T> {
  if (!inTauri()) throw new Error("This needs the Charles POS app.")
  return invoke<T>(`plugin:${plugin}|${command}`, args)
}

/** Subscribes to a Rust event; a no-op outside the app. */
export async function on<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  if (!inTauri()) return () => {}
  return listen<T>(event, (e) => handler(e.payload))
}

/** Rust returns errors as plain strings. */
export function errorMessage(e: unknown): string {
  if (typeof e === "string") return e
  if (e instanceof Error) return e.message
  return String(e)
}
