// What the cashier is told about the connection — pure, tested with node --test.
import type { SyncStatus } from "./types.ts"

export type Banner =
  | { kind: "none" }
  | { kind: "unauthorized" }
  | { kind: "offline"; pending: number }
  | { kind: "syncing"; pending: number }

/**
 * The persistent banner. Offline wins whenever the last request got no answer; an unpaired or
 * revoked device is told to pair again. Outside the app there is no connection to speak of.
 */
export function bannerFor(status: SyncStatus | null): Banner {
  if (!status) return { kind: "offline", pending: 0 }
  if (status.unauthorized) return { kind: "unauthorized" }
  if (!status.paired) return { kind: "none" }
  if (!status.online) return { kind: "offline", pending: status.pending }
  if (status.pending > 0) return { kind: "syncing", pending: status.pending }
  return { kind: "none" }
}

/** Minutes since `iso`, floored, never negative. */
export function minutesSince(iso: string, now: number): number {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : Math.max(Math.floor((now - t) / 60_000), 0)
}
