---
name: menu-photos
description: Automated menu item photo loop for a food restaurant — brief, Nano Banana pack, render, eye check, cut-out, S3 upload, auto-publish. Use when menu items need photos. Triggers on - menu photos, item photos, photos for <restaurant>, nano banana menu, صور المنيو.
---

# Menu photos — brief → pack → render → check → publish

Mac-local only: it drives the signed-in vault Chrome (:9222) through `~/kun/scripts/gemini-web.mjs`,
reads Keychain secrets (`cf-food-<restaurant>-*`, `cf-food-*` for charles) and runs rembg from
`~/.cache/food-rembg`. The plan caps Nano Banana at about 9 images per ~75 minutes, so 45 items
take several windows. Finished jobs are skipped on a re-run, so it resumes cleanly.

## Steps

1. **Brief.** Write or extend `scripts/menu-photos/<restaurant>.json`:
   `{ "restaurant", "source": "~/media/food/<r>/source/menu.png", "items": { "<slug>": { "visual": "...", "crop": [x,y,w,h] } } }`.
   `visual` = what is on the plate: piece count, chips, which box/bucket/drink. `crop` is pixels in `source`.
2. **Pack.** `pnpm photos:pack <r> [--only slug,slug] [--all]` — items with no `imageUrl` (read-only DB read)
   become jobs in `~/media/food/<r>/pack/` (`pack.json`, `ref-*.png`, `index.json`, `prompt.txt`).
3. **Render, in the background.** `node ~/kun/scripts/gemini-web.mjs ~/media/food/<r>/pack`
   (add `--dry-run` first to see every attachment is present). Exit codes: **0** done · **1** a job failed ·
   **2** plan limit or vault problem — read "Resets <time>" from the output and `ScheduleWakeup` until then.
   Never loop on exit 2.
4. **Check each new `out/<slug>.png` by eye.** Pass only if: it matches the brief (piece count, chips, the right
   drink) · house angle and soft light (like `ref-style-*`) · pure white background, nothing cut off ·
   **zoom in on any box, can or bottle for lettering** — any text or logo is a fail.
5. **Fail → fix.** `node ~/kun/scripts/gemini-web.mjs <pack> --fix NN --note "<what to change>"`, at most 2 per item.
   Still failing → skip it and report it.
6. **Pass → publish.** `pnpm photos:finish <r> <slug...>` (or `--all-done`): rembg cut-out (white-key fallback),
   500 px WebP with alpha, S3 `<prefix>/items/<slug>.webp` (`tcc/menu`, `charles-burgers/menu`), then
   `MenuItem.imageUrl` with `?v=<hash>`. It never overwrites a photo staff uploaded. `--dry-run` uploads and writes nothing.
   The customer menu cache revalidates every 300 s, so photos show within 5 minutes with no redeploy.
7. **Report.** When all are done: `pnpm photos:board <r>` (`~/media/food/<r>/pack/board.png`, 6 columns) and
   `SendUserFile` the board, plus the list of skipped items.

## Notes

- Restaurant names are the wrangler env names (`charles`, `tcc`); one DB per restaurant.
- Admin uploads use `S3_PREFIX` (wrangler var) — a new restaurant needs it in `wrangler.jsonc` and a redeploy.
- Do not deploy or touch prod data other than via `photos:finish`.
