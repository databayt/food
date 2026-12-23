/** REPORT_SERVICE_URL, REPORT_APP_ID, REPORT_APP_KEY: server only, never NEXT_PUBLIC_. */
export type ServiceEnv = { url: string; appId: string; appKey: string }

/** A newline pasted into an env value breaks a header silently: trim every read. */
const read = (v: string | undefined) => v?.trim() || undefined

/** Null when any of the three is missing or the address is not https (http only for localhost). */
export function resolveServiceEnv(env: Record<string, string | undefined> = process.env): ServiceEnv | null {
  const url = read(env.REPORT_SERVICE_URL)
  const appId = read(env.REPORT_APP_ID)
  const appKey = read(env.REPORT_APP_KEY)
  if (!url || !appId || !appKey) return null
  try {
    const u = new URL(url)
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1"
    if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return null
    return { url: `${u.origin}${u.pathname}`.replace(/\/+$/, ""), appId, appKey }
  } catch {
    return null
  }
}
