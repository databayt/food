/**
 * Finish rendered menu photos: cut out, upload to S3, set MenuItem.imageUrl.
 *
 *   pnpm photos:finish <restaurant> <slug...|--all-done> [--dry-run]
 *
 * Input:  ~/media/food/<restaurant>/pack/out/<slug>.png   (from gemini-web.mjs)
 * Output: S3 <prefix>/items/<slug>.webp, DB imageUrl, ~/media/food/<restaurant>/pack/web/<slug>.webp
 *
 * imageUrl is only set when it is null, a bundled "/items/…" path, or already
 * one of our own generated URLs — a photo staff uploaded in the admin is never
 * overwritten. The customer menu is cached (unstable_cache, tag "menu",
 * revalidate: 300) and the app has no authenticated revalidation route, so a
 * new photo shows on the site within 5 minutes with no redeploy.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AwsClient } from "aws4fetch";

import { cutout } from "./lib/cutout";
import { S3_PREFIX, assertRestaurant, keychain, loadDb, packDir } from "./lib/env";

const CACHE_CONTROL = "public, max-age=31536000, immutable";

/** May a generated photo replace this imageUrl? */
export function isReplaceable(current: string | null, cdn: string, prefix: string): boolean {
  if (!current) return true;
  if (current.startsWith("/items/")) return true;
  return current.startsWith(`https://${cdn}/${prefix}/items/`);
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const allDone = args.includes("--all-done");
  const rest = args.filter((a) => !a.startsWith("--"));
  const restaurant = assertRestaurant(rest.shift());
  const dir = packDir(restaurant);
  const outDir = join(dir, "out");
  const webDir = join(dir, "web");

  const slugs = allDone
    ? readdirSync(outDir).filter((f) => f.endsWith(".png")).map((f) => f.slice(0, -4)).sort()
    : rest;
  if (!slugs.length) throw new Error("give slugs or --all-done");

  const prefix = S3_PREFIX(restaurant);
  const cdn = keychain(restaurant, "NEXT_PUBLIC_CDN_DOMAIN") ?? (dry ? "<cdn>" : undefined);
  const bucket = keychain(restaurant, "AWS_S3_BUCKET");
  const region = keychain(restaurant, "AWS_REGION") || "us-east-1";
  const accessKeyId = keychain(restaurant, "AWS_ACCESS_KEY_ID");
  const secretAccessKey = keychain(restaurant, "AWS_SECRET_ACCESS_KEY");
  if (!dry && (!cdn || !bucket || !accessKeyId || !secretAccessKey)) throw new Error(`incomplete AWS_* / CDN entries in the Keychain for ${restaurant}`);
  const aws = new AwsClient({ accessKeyId: accessKeyId ?? "dry", secretAccessKey: secretAccessKey ?? "dry", region, service: "s3", retries: 2 });

  const db = dry ? null : await loadDb(restaurant);
  mkdirSync(webDir, { recursive: true });

  let done = 0;
  const problems: string[] = [];
  for (const slug of slugs) {
    const src = join(outDir, `${slug}.png`);
    if (!existsSync(src)) {
      problems.push(`${slug}: no ${src}`);
      continue;
    }
    const webp = await cutout(src);
    writeFileSync(join(webDir, `${slug}.webp`), webp);
    const hash = createHash("sha256").update(webp).digest("hex").slice(0, 8);
    const key = `${prefix}/items/${slug}.webp`;
    const url = `https://${cdn}/${key}?v=${hash}`;

    if (dry) {
      console.log(`[dry-run] ${slug}: ${(webp.length / 1024).toFixed(0)} KB → ${url}`);
      done++;
      continue;
    }

    const item = await db!.menuItem.findUnique({ where: { slug }, select: { imageUrl: true } });
    if (!item) {
      problems.push(`${slug}: no such item in the ${restaurant} database`);
      continue;
    }
    if (!isReplaceable(item.imageUrl, cdn!, prefix)) {
      problems.push(`${slug}: staff photo in place (${item.imageUrl}) — left alone`);
      continue;
    }
    const put = await fetch(`https://${bucket}.s3.${region}.amazonaws.com/${key}`, {
      method: "PUT",
      headers: (await aws.sign(`https://${bucket}.s3.${region}.amazonaws.com/${key}`, {
        method: "PUT",
        body: new Uint8Array(webp),
        headers: { "Content-Type": "image/webp", "Cache-Control": CACHE_CONTROL },
      })).headers,
      body: new Uint8Array(webp),
    });
    if (!put.ok) {
      problems.push(`${slug}: S3 PUT ${put.status}`);
      continue;
    }
    await db!.menuItem.update({ where: { slug }, data: { imageUrl: url } });
    console.log(`${slug}: live → ${url}`);
    done++;
  }
  await db?.$disconnect();
  console.log(`${done}/${slugs.length} ${dry ? "checked" : "published"}${dry ? "" : " (the menu cache picks it up within 5 minutes)"}`);
  for (const p of problems) console.warn(`  ! ${p}`);
  if (problems.length) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("finish.ts")) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
