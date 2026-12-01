/**
 * Background removal + the house trim/centre/WebP step for menu item photos.
 *
 * `finishCutout` is the step process-item-photos.ts has always done on an
 * already-cut-out PNG: trim to the subject, centre on a transparent 500 px
 * square, WebP with alpha, metadata stripped. `cutout` runs background removal
 * first (rembg, else a white key), then that same step.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";

const run = promisify(execFile);

export const ITEM_SIZE = 500;
export const REMBG_BIN = join(homedir(), ".cache", "food-rembg", "bin", "rembg");

export type CutoutOptions = {
  size?: number;
  /** "auto" (default): rembg, falling back to the white key. */
  method?: "auto" | "rembg" | "white-key";
};

/** Trim to subject, centre on a transparent square, WebP with alpha. Input already has alpha. */
export async function finishCutout(input: Buffer | string, size = ITEM_SIZE): Promise<Buffer> {
  const trimmed = await sharp(input).ensureAlpha().trim({ threshold: 1 }).toBuffer();
  return sharp(trimmed)
    .resize(size, size, {
      fit: "contain",
      withoutEnlargement: false,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .webp({ quality: 82, alphaQuality: 90, effort: 6 })
    .toBuffer();
}

/** rembg CLI (u2net). Throws when the venv is missing or the run fails. */
export async function removeBackgroundRembg(input: Buffer | string): Promise<Buffer> {
  if (!existsSync(REMBG_BIN)) throw new Error(`rembg not installed at ${REMBG_BIN}`);
  const dir = mkdtempSync(join(tmpdir(), "food-rembg-"));
  try {
    const src = join(dir, "in.png");
    const dst = join(dir, "out.png");
    // rembg reads PNG/JPEG; hand it a flattened-on-white PNG so alpha inputs behave.
    await sharp(input).flatten({ background: "#ffffff" }).png().toFile(src);
    await run(REMBG_BIN, ["i", "-m", "u2net", src, dst], { timeout: 180_000 });
    return readFileSync(dst);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Fallback key: near-white, low-saturation pixels become transparent, with a
 * feathered edge (alpha ramps over a soft band instead of a hard cut).
 */
export async function removeBackgroundWhiteKey(input: Buffer | string): Promise<Buffer> {
  const { data, info } = await sharp(input)
    .flatten({ background: "#ffffff" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const HARD = 250; // min channel at or above this → fully transparent
  const SOFT = 225; // min channel below this → fully opaque; ramp in between
  const SAT = 24; // max-min spread above this is colour, never background
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const lo = Math.min(r, g, b);
    const spread = Math.max(r, g, b) - lo;
    if (spread > SAT || lo <= SOFT) continue;
    const whiteness = lo >= HARD ? 1 : (lo - SOFT) / (HARD - SOFT);
    const fade = 1 - spread / SAT;
    data[i + 3] = Math.round(255 * (1 - whiteness * fade));
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png()
    .toBuffer();
}

export async function cutout(input: Buffer | string, opts: CutoutOptions = {}): Promise<Buffer> {
  const method = opts.method ?? "auto";
  let cut: Buffer;
  if (method === "white-key") {
    cut = await removeBackgroundWhiteKey(input);
  } else {
    try {
      cut = await removeBackgroundRembg(input);
    } catch (err) {
      if (method === "rembg") throw err;
      console.warn(`rembg unavailable (${(err as Error).message.split("\n")[0]}) — using the white key`);
      cut = await removeBackgroundWhiteKey(input);
    }
  }
  return finishCutout(cut, opts.size ?? ITEM_SIZE);
}

// Used by tests/CLI: tsx scripts/menu-photos/lib/cutout.ts in.jpg out.webp
if (process.argv[1]?.endsWith("cutout.ts") && process.argv[2] && process.argv[3]) {
  cutout(process.argv[2]).then((buf) => {
    writeFileSync(process.argv[3], buf);
    console.log(`${process.argv[3]}  ${(buf.length / 1024).toFixed(0)} KB`);
  });
}
