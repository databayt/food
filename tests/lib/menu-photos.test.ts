// @vitest-environment node
import sharp from "sharp"
import { describe, expect, it } from "vitest"

import { cutout } from "../../scripts/menu-photos/lib/cutout"
import { isReplaceable } from "../../scripts/menu-photos/finish"

describe("menu photo cutout", () => {
  it("keys white away, trims and centres a 500 px WebP with alpha", async () => {
    const dish = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#c0392b" } }).png().toBuffer()
    const input = await sharp({ create: { width: 600, height: 600, channels: 3, background: "#ffffff" } })
      .composite([{ input: dish, left: 100, top: 300 }])
      .png()
      .toBuffer()
    const out = await cutout(input, { method: "white-key" })
    const meta = await sharp(out).metadata()
    expect([meta.format, meta.width, meta.height, meta.hasAlpha]).toEqual(["webp", 500, 500, true])
    const { data } = await sharp(out).raw().toBuffer({ resolveWithObject: true })
    expect(data[3]).toBe(0) // corner is transparent
    const mid = (250 * 500 + 250) * 4
    expect(data[mid + 3]).toBe(255) // subject is opaque
  })
})

describe("never overwrite a staff photo", () => {
  const cdn = "cdn.databayt.org"
  it("replaces empty, bundled and our own URLs only", () => {
    expect(isReplaceable(null, cdn, "tcc/menu")).toBe(true)
    expect(isReplaceable("/items/a.webp", cdn, "tcc/menu")).toBe(true)
    expect(isReplaceable(`https://${cdn}/tcc/menu/items/a.webp?v=1`, cdn, "tcc/menu")).toBe(true)
    expect(isReplaceable(`https://${cdn}/tcc/menu/uuid.webp`, cdn, "tcc/menu")).toBe(false)
    expect(isReplaceable("https://example.com/x.jpg", cdn, "tcc/menu")).toBe(false)
  })
})
