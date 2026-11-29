// Every string the till asks for exists in English, and the three desk dictionaries have the same keys.
import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

const here = new URL(".", import.meta.url).pathname
const food = join(here, "../../../../src/components/internationalization")
const load = (p: string) => JSON.parse(readFileSync(p, "utf8")) as Record<string, unknown>
const en = { ...load(join(food, "en.json")), desk: load(join(here, "desk.en.json")) }

const flat = (o: unknown, prefix = ""): string[] =>
  o && typeof o === "object" ? Object.entries(o).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k)) : [prefix]
const has = (path: string) => path.split(".").reduce<unknown>((cur, k) => (cur && typeof cur === "object" ? (cur as Record<string, unknown>)[k] : undefined), en) !== undefined

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return sources(p)
    return /\.tsx?$/.test(f) && !/\.test\./.test(f) && !/types\.ts$/.test(f) ? [p] : []
  })
}

test("the desk dictionaries have the same keys in en, rw and ar", () => {
  const keys = (l: string) => flat(load(join(here, `desk.${l}.json`))).sort()
  assert.deepEqual(keys("rw"), keys("en"))
  assert.deepEqual(keys("ar"), keys("en"))
})

test("every literal t(\"…\") key exists in English", () => {
  const missing: string[] = []
  for (const file of sources(join(here, ".."))) {
    const src = readFileSync(file, "utf8")
    for (const m of src.matchAll(/\bt\("([a-zA-Z0-9_.]+)"/g)) if (!has(m[1]!)) missing.push(`${file.split("/components/")[1]}: ${m[1]}`)
    for (const m of src.matchAll(/key: "(desk\.[a-zA-Z0-9_.]+)"/g)) if (!has(m[1]!)) missing.push(`${file}: ${m[1]}`)
  }
  assert.deepEqual(missing, [])
})

test("the computed keys have every variant", () => {
  const variants: Record<string, string[]> = {
    "desk.settings.mode.": ["browser", "lan", "system", "off"],
    "desk.settings.modeHint.": ["browser", "lan", "system", "off"],
    "desk.inbox.connection.": ["open", "connecting", "close", "not_configured", "unreachable"],
    "enums.orderStatus.": ["NEW", "CONFIRMED", "PREPARING", "READY", "COMPLETED", "CANCELLED"],
    "enums.paymentMethod.": ["CASH", "MOMO"],
    "enums.paymentStatus.": ["PENDING", "PAID", "REFUNDED"],
    "enums.fulfillment.": ["PICKUP", "DELIVERY"],
    "cashier.actions.": ["CONFIRMED", "PREPARING", "READY", "COMPLETED"],
    "track.momoFailed.": ["FAILED"],
    "track.statusHint.": ["UNPAID"],
  }
  const missing = Object.entries(variants).flatMap(([prefix, names]) => names.filter((n) => !has(prefix + n)).map((n) => prefix + n))
  assert.deepEqual(missing, [])
})
