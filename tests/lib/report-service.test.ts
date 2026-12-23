import { readdirSync } from "node:fs"

import { beforeEach, describe, expect, it, vi } from "vitest"

const auth = vi.hoisted(() => vi.fn())
const limit = vi.hoisted(() => vi.fn())
vi.mock("@/auth", () => ({ auth }))
vi.mock("@/lib/rate-limit", () => {
  class RateLimitError extends Error {}
  return { RateLimitError, assertRateLimit: limit, getClientId: async () => "41.0.0.1" }
})

import { submitReport } from "@/components/report-issue/actions"
import { RateLimitError } from "@/lib/rate-limit"
import { resolveServiceEnv } from "@/lib/report-service/config"
import { maskLinks, maskPath, maskUrl, meetsFloor } from "@/lib/report-service/schema"

const TOKEN = "k3J9xQ2mPz"
const INPUT = { description: "The menu does not open", pageUrl: `https://bu.databayt.org/en/track/${TOKEN}?new=1`, route: `/en/track/${TOKEN}` }
const post = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  auth.mockResolvedValue(null)
  limit.mockResolvedValue(undefined)
  post.mockImplementation(async () => Response.json({ ref: "rp1" }))
  vi.stubGlobal("fetch", post)
  vi.stubEnv("REPORT_SERVICE_URL", "https://report.test/")
  vi.stubEnv("REPORT_APP_ID", "food")
  vi.stubEnv("REPORT_APP_KEY", "secret\n")
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://tcc.databayt.org")
})
const sent = () => ({ url: post.mock.calls[0]![0] as string, headers: post.mock.calls[0]![1].headers as Headers, body: JSON.parse(post.mock.calls[0]![1].body) })

describe("private links", () => {
  it.each([
    [`/en/track/${TOKEN}`, "/en/track/[id]"],
    ["/ar/r/short", "/ar/r/[id]"],
    ["/en/track/admin2?new=1#x", "/en/track/[id]"],
    ["/en/admin/customers/cmx1", "/en/admin/customers/[id]"],
    ["/rw/cashier/receipt/cmx1", "/rw/cashier/receipt/[id]"],
    ["/en/admin/stock/suppliers", "/en/admin/stock/suppliers"],
  ])("%s → %s", (from, to) => expect(maskPath(from)).toBe(to))

  it("masks addresses and pasted links", () => {
    expect(maskUrl(INPUT.pageUrl)).toBe("https://bu.databayt.org/en/track/[id]")
    expect(maskUrl("javascript:alert(1)")).toBe("")
    expect(maskLinks(`see https://bu.databayt.org/en/r/${TOKEN}?a=b now`)).toBe("see https://bu.databayt.org/en/r/[id] now")
  })

  it("knows every page, so a report says where it came from", () => {
    const pages: string[] = []
    const walk = (dir: string, path: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        // `ref` is a design sketch, not a page of the app.
        if (e.isDirectory() && !(path === "" && e.name === "ref")) walk(`${dir}/${e.name}`, /^[([]/.test(e.name) ? path : `${path}/${e.name}`)
        else if (e.name === "page.tsx") pages.push(path)
      }
    }
    walk("src/app/[lang]", "")
    expect(pages.length).toBeGreaterThan(20)
    expect(pages.filter((p) => maskPath(p) !== p)).toEqual([])
  })
})

describe("submitReport", () => {
  it("sends a guest's words with no identity and no token", async () => {
    expect(await submitReport({ ...INPUT, description: `Broken: https://bu.databayt.org/en/track/${TOKEN}`, reporter: { id: "x", role: "OWNER" } } as never)).toEqual({ success: true, data: undefined })
    const { url, headers, body } = sent()
    expect(url).toBe("https://report.test/v1/reports")
    expect([headers.get("x-app-id"), headers.get("x-app-key"), headers.get("x-forwarded-for")]).toEqual(["food", "secret", "41.0.0.1"])
    expect(body).toMatchObject({ route: "/en/track/[id]", pageUrl: "https://bu.databayt.org/en/track/[id]", tenantId: "tcc.databayt.org" })
    expect(body.reporter).toBeUndefined()
    expect(JSON.stringify(body)).not.toContain(TOKEN)
  })

  it("takes a staff member from the session: id and role only", async () => {
    auth.mockResolvedValue({ user: { id: "u1", role: "CASHIER", name: "Alice", email: "a@b.c" } })
    await submitReport(INPUT)
    expect(sent().body.reporter).toEqual({ id: "u1", role: "CASHIER" })
    expect(sent().headers.get("x-forwarded-for")).toBeNull()
  })

  it.each([[401, "REPORT_NOT_CONNECTED"], [403, "REPORT_NOT_CONNECTED"], [422, "REPORT_TOO_SHORT"], [500, "REPORT_NOT_SENT"]])("service %i → %s", async (status, error) => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    post.mockResolvedValue(new Response("{}", { status }))
    expect(await submitReport(INPUT)).toMatchObject({ success: false, error })
  })

  it("never calls the service for a bot, a short text, too many tries or a missing key", async () => {
    expect(await submitReport({ ...INPUT, website: "x" })).toMatchObject({ success: true })
    expect(await submitReport({ ...INPUT, description: "hmm" })).toMatchObject({ error: "REPORT_TOO_SHORT" })
    limit.mockRejectedValueOnce(new RateLimitError(1))
    expect(await submitReport(INPUT)).toMatchObject({ error: "RATE_LIMITED" })
    vi.stubEnv("REPORT_APP_KEY", "")
    expect(await submitReport(INPUT)).toMatchObject({ error: "REPORT_NOT_CONNECTED" })
    expect(post).not.toHaveBeenCalled()
  })
})

it("needs two words, in any of the languages", () => {
  expect(["ab cd ef", "القائمة لا تفتح", "menu ntifunguka"].every(meetsFloor)).toBe(true)
  expect(["broken", "a b c d", "menu menu"].some(meetsFloor)).toBe(false)
})

it("refuses an address that is not https, except on this computer", () => {
  const env = (REPORT_SERVICE_URL: string) => resolveServiceEnv({ REPORT_SERVICE_URL, REPORT_APP_ID: "food", REPORT_APP_KEY: "k" })
  expect(env("http://report.test")).toBeNull()
  expect(env("http://127.0.0.1:3298")).not.toBeNull()
})
