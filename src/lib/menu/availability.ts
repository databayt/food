/**
 * Why a menu item can't be ordered right now. One rule for the menu, the till
 * and the order itself. Pure: the clock and the stock come in as arguments.
 *
 *   OFF           somebody turned it off (`isAvailable`)
 *   PAUSED        off until a moment, then back by itself
 *   SCHEDULED     outside the hours or days it is sold
 *   OUT_OF_STOCK  worked out from the ingredients; nobody has to turn it back on
 */
export type OffReason = "OFF" | "PAUSED" | "SCHEDULED" | "OUT_OF_STOCK"

export type AvailabilityRules = {
  isAvailable: boolean
  /** A date in the database, milliseconds in the cached menu. */
  pausedUntil?: Date | number | null
  availableFrom?: number | null
  availableTo?: number | null
  availableDays?: number[]
}

/** Kigali is UTC+2 all year (same assumption as lib/site.ts). */
function kigaliClock(now: Date): { day: number; minute: number } {
  const local = new Date(now.getTime() + 2 * 3_600_000)
  return { day: local.getUTCDay(), minute: local.getUTCHours() * 60 + local.getUTCMinutes() }
}

function inSchedule(r: AvailabilityRules, now: Date): boolean {
  const { day, minute } = kigaliClock(now)
  const on = (d: number) => !r.availableDays?.length || r.availableDays.includes(d)
  const from = r.availableFrom ?? null
  const to = r.availableTo ?? null
  if (from === null || to === null || from === to) return on(day)
  if (from < to) return on(day) && minute >= from && minute < to
  // Crosses midnight: after 00:00 it still belongs to the evening before.
  return (on(day) && minute >= from) || (on((day + 6) % 7) && minute < to)
}

export function offReason(r: AvailabilityRules, now: Date, outOfStock = false): OffReason | null {
  if (!r.isAvailable) return "OFF"
  if (r.pausedUntil && Number(r.pausedUntil) > now.getTime()) return "PAUSED"
  if (!inSchedule(r, now)) return "SCHEDULED"
  return outOfStock ? "OUT_OF_STOCK" : null
}

export const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`

/** "11:00–15:00", or null when it is sold at any hour. */
export function hoursLabel(r: Pick<AvailabilityRules, "availableFrom" | "availableTo">): string | null {
  const from = r.availableFrom ?? null
  const to = r.availableTo ?? null
  return from === null || to === null ? null : `${clock(from)}–${clock(to)}`
}
