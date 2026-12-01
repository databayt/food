/**
 * Contact sheet of finished menu photos.
 *
 *   pnpm photos:board <restaurant>   →  ~/media/food/<restaurant>/pack/board.png
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import sharp, { type OverlayOptions } from "sharp";

import { assertRestaurant, packDir } from "./lib/env";

const COLS = 6;
const CELL = 260;
const LABEL = 34;

async function main() {
  const restaurant = assertRestaurant(process.argv[2]);
  const webDir = join(packDir(restaurant), "web");
  const files = readdirSync(webDir).filter((f) => f.endsWith(".webp")).sort();
  if (!files.length) throw new Error(`no webp in ${webDir}`);
  const rows = Math.ceil(files.length / COLS);
  const parts: OverlayOptions[] = [];
  for (const [i, f] of files.entries()) {
    const left = (i % COLS) * CELL;
    const top = Math.floor(i / COLS) * (CELL + LABEL);
    const img = await sharp(join(webDir, f)).resize(CELL - 20, CELL - 20, { fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" }).png().toBuffer();
    parts.push({ input: img, left: left + 10, top: top + 10 });
    const slug = f.replace(/\.webp$/, "").replace(/&/g, "&amp;");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL}" height="${LABEL}"><text x="${CELL / 2}" y="22" font-family="Helvetica, Arial, sans-serif" font-size="14" text-anchor="middle" fill="#222">${slug}</text></svg>`;
    parts.push({ input: Buffer.from(svg), left, top: top + CELL });
  }
  const out = join(packDir(restaurant), "board.png");
  await sharp({ create: { width: COLS * CELL, height: rows * (CELL + LABEL), channels: 3, background: "#ffffff" } })
    .composite(parts)
    .png()
    .toFile(out);
  console.log(`${files.length} photos → ${out}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
