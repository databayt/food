/**
 * Build a Nano Banana pack for a restaurant's photo-less menu items.
 *
 *   pnpm photos:pack <restaurant> [--only slug,slug] [--all] [--db <other-restaurant>]
 *
 * Reads scripts/menu-photos/<restaurant>.json (the brief) and the restaurant's
 * DB (read-only), then writes ~/media/food/<restaurant>/pack/ in the media-pack
 * contract (~/kun/scripts/lib/media-pack.mjs). Run it with `gemini-web.mjs <pack>`.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

import { assertRestaurant, expandHome, loadDb, packDir } from "./lib/env";

const here = __dirname;
const root = join(here, "..", "..");

type Brief = {
  restaurant: string;
  source?: string;
  items: Record<string, { visual: string; crop?: [number, number, number, number] }>;
};

export const FOLLOW_UPS = [
  "Keep everything the same but make the background pure white (#FFFFFF) with no shadow gradient, and make sure the dish is fully inside the frame, centred, filling about 80% of it.",
  "Keep the dish the same but remove any text, letters, numbers or logos anywhere (packaging must be plain), and match the reference images' camera angle and soft studio light.",
];

export function fillTemplate(template: string, name: string, visual: string) {
  return template.trim().replaceAll("{name}", name).replaceAll("{visual}", visual);
}

const humanName = (slug: string) => slug.replace(/-/g, " ");

async function main() {
  const args = process.argv.slice(2);
  const oi = args.findIndex((a) => a === "--only" || a.startsWith("--only="));
  let onlyArg: string | undefined;
  if (oi >= 0) {
    onlyArg = args[oi].includes("=") ? args[oi].slice(7) : args[oi + 1];
    args.splice(oi, args[oi].includes("=") ? 1 : 2);
  }
  const di = args.indexOf("--db"); // read items from another restaurant's DB (testing with example.json)
  const dbRestaurant = di >= 0 ? assertRestaurant(args.splice(di, 2)[1]) : undefined;
  const restaurant = assertRestaurant(args.find((a) => !a.startsWith("--")));
  const all = args.includes("--all");
  const dry = args.includes("--dry-run");
  const only = onlyArg ? onlyArg.split(",").map((s) => s.trim()).filter(Boolean) : null;

  const briefPath = join(here, `${restaurant}.json`);
  if (!existsSync(briefPath)) throw new Error(`no brief at ${briefPath}`);
  const brief: Brief = JSON.parse(readFileSync(briefPath, "utf8"));
  const template = readFileSync(join(here, "style.md"), "utf8");

  // Which slugs need a photo: the DB decides (no imageUrl), unless --all.
  const db = await loadDb(dbRestaurant ?? restaurant);
  const rows = await db.menuItem.findMany({
    where: { isArchived: false, ...(all ? {} : { imageUrl: null }) },
    select: { slug: true, imageUrl: true },
    orderBy: [{ sortOrder: "asc" }, { slug: "asc" }],
  });
  await db.$disconnect();
  const dbSlugs = new Set(rows.map((r) => r.slug));
  const unbriefed = rows.filter((r) => !brief.items[r.slug]).map((r) => r.slug);
  let slugs = rows.map((r) => r.slug).filter((s) => brief.items[s]);
  if (only) {
    const missing = only.filter((s) => !dbSlugs.has(s));
    if (missing.length) console.warn(`not in ${all ? "the menu" : "the photo-less items"}: ${missing.join(", ")}`);
    slugs = slugs.filter((s) => only.includes(s));
  }
  if (unbriefed.length) console.warn(`no brief entry for: ${unbriefed.join(", ")}`);
  if (!slugs.length) throw new Error("nothing to render");

  const dir = packDir(restaurant);
  mkdirSync(join(dir, "out"), { recursive: true });

  // House-style references: the two Charles masters, flattened on white.
  for (const [i, f] of ["classic-beef-burger", "chicken-and-fries"].entries()) {
    await sharp(join(root, "public", "items", `${f}.webp`))
      .flatten({ background: "#ffffff" })
      .resize(1024, 1024, { fit: "contain", background: "#ffffff" })
      .png()
      .toFile(join(dir, `ref-style-${i + 1}.png`));
  }

  const jobs: unknown[] = [];
  const index: Record<string, string> = {};
  let text = "";
  for (const [n, slug] of slugs.entries()) {
    const { visual, crop } = brief.items[slug];
    const id = String(n + 1).padStart(2, "0");
    const attach = ["ref-style-1.png", "ref-style-2.png"];
    if (crop) {
      if (!brief.source) throw new Error(`${slug} has a crop but the brief has no source`);
      const [x, y, w, h] = crop;
      const src = expandHome(brief.source);
      await sharp(src)
        .extract({ left: x, top: y, width: w, height: h })
        .resize(512, 512, { fit: "inside", kernel: "lanczos3" })
        .png()
        .toFile(join(dir, `ref-${slug}.png`));
      attach.push(`ref-${slug}.png`);
    }
    const prompt = fillTemplate(template, humanName(slug), visual);
    jobs.push({ id, title: slug, attach, prompt, ratio: "1:1", save: `out/${slug}.png` });
    index[id] = slug;
    text += `# ${id} ${slug}\nattach: ${attach.join(", ")}\n${prompt}\n\n`;
  }

  writeFileSync(join(dir, "pack.json"), JSON.stringify({ title: `${restaurant} menu photos`, followUps: FOLLOW_UPS, jobs }, null, 2));
  writeFileSync(join(dir, "index.json"), JSON.stringify(index, null, 2));
  writeFileSync(join(dir, "prompt.txt"), text);
  console.log(`pack: ${dir}`);
  for (const [id, slug] of Object.entries(index)) console.log(`  ${id}  ${slug}`);
  if (dry) console.log("(dry run: files written locally; nothing remote was touched)");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
