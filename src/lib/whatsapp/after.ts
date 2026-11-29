import { after } from "next/server"

/**
 * Run best-effort work after the response (Workers keep it alive via
 * waitUntil). Outside a request (tests, scripts) it just runs detached.
 * Errors are logged, never rethrown: a WhatsApp hiccup must not touch the
 * status change that triggered it.
 */
export function runAfter(task: () => Promise<unknown>): void {
  const safe = () =>
    task().catch((error) => {
      console.error("[whatsapp] background task failed", error)
    })
  try {
    after(safe)
  } catch {
    void safe()
  }
}
