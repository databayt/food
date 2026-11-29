import assert from "node:assert/strict"
import { test } from "node:test"

import { bannerFor, minutesSince } from "./pure.ts"
import type { SyncStatus } from "./types.ts"

const s = (o: Partial<SyncStatus>): SyncStatus => ({ paired: true, online: true, unauthorized: false, pending: 0, dead: 0, lastError: null, ...o })

test("offline shows the number of tickets waiting", () => {
  assert.deepEqual(bannerFor(s({ online: false, pending: 3 })), { kind: "offline", pending: 3 })
  assert.deepEqual(bannerFor(s({ online: false })), { kind: "offline", pending: 0 })
})

test("online with tickets left says syncing; online and clear says nothing", () => {
  assert.deepEqual(bannerFor(s({ pending: 2 })), { kind: "syncing", pending: 2 })
  assert.deepEqual(bannerFor(s({})), { kind: "none" })
})

test("a revoked device is told to pair again, even while offline", () => {
  assert.deepEqual(bannerFor(s({ unauthorized: true, online: false })), { kind: "unauthorized" })
})

test("an unpaired device has no banner; no status at all counts as offline", () => {
  assert.deepEqual(bannerFor(s({ paired: false, online: false })), { kind: "none" })
  assert.deepEqual(bannerFor(null), { kind: "offline", pending: 0 })
})

test("elapsed minutes never go negative", () => {
  const now = Date.parse("2026-11-29T10:10:00Z")
  assert.equal(minutesSince("2026-11-29T10:00:00Z", now), 10)
  assert.equal(minutesSince("2026-11-29T10:20:00Z", now), 0)
  assert.equal(minutesSince("nonsense", now), 0)
})
