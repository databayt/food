import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ failed: [] as string[], notes: [] as Array<{ name: string; error: string | null }> }))
vi.mock("@/lib/notifications/run", () => ({ runNotifications: vi.fn(async () => ({ created: 2, closed: 1, sent: 1, failed: state.failed })) }))
vi.mock("@/lib/db", () => ({ db: { jobRun: { upsert: vi.fn(async ({ create }: { create: { name: string; error: string | null } }) => void state.notes.push(create)) } } }))

import { GET } from "@/app/api/cron/notify/route"
import { runNotifications } from "@/lib/notifications/run"

const call = (secret?: string) => GET(new Request("https://bu.databayt.org/api/cron/notify", { headers: secret ? { "x-cron-secret": secret } : {} }) as never)

beforeEach(() => {
  vi.clearAllMocks()
  state.failed = []
  state.notes = []
  vi.stubEnv("CRON_SECRET", "s3cret-value")
})

describe("GET /api/cron/notify", () => {
  it("does nothing without the right secret", async () => {
    expect((await call()).status).toBe(401)
    expect((await call("wrong")).status).toBe(401)
    vi.stubEnv("CRON_SECRET", "")
    expect((await call("s3cret-value")).status).toBe(503)
    expect(runNotifications).not.toHaveBeenCalled()
  })

  it("runs and notes that it ran", async () => {
    const res = await call("s3cret-value")
    expect(await res.json()).toEqual({ ok: true, created: 2, closed: 1, sent: 1, failed: [] })
    expect(state.notes).toMatchObject([{ name: "notify", error: null }])
  })

  it("says which part failed", async () => {
    state.failed = ["stock"]
    expect((await call("s3cret-value")).status).toBe(500)
    expect(state.notes).toMatchObject([{ name: "notify", error: "stock" }])
  })
})
