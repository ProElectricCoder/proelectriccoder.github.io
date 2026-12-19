# Ampere gallery worker

Serves Ampere's big background gallery. No R2, no payment card: the pictures are Workers static assets, which are free to store and download. The pictures are **not** in this repository (it is public). They live in `workers/gallery/assets` on your computer, which is git-ignored, and `wrangler deploy` uploads them straight to Cloudflare.

## What it protects

The worker answers only browsers fetching from the Ampere extension or the ProElectricCoder site. Typing an address into a tab, curl/wget, scrapers and other websites' scripts get "Not found", and the list is not browsable. A person using Ampere itself can still see (and save) a picture, as with any app that shows pictures. Only add pictures you are allowed to give away anyway (public domain / CC0 or your own).

If the free daily limit (100,000 requests) is reached, the worker returns errors until the next day. It cannot bill you without a card.

## Adding pictures

1. `npm install --no-save sharp` once.
2. Put your pictures (and an optional `credits.json`, see `Projects/Ampere/Backgrounds/README.md`) in a folder on your computer.
3. `node tools/backgrounds-gallery.js "C:\path\to\folder"` makes `workers/gallery/assets` (`f/`, `t/`, `index.json`).
4. `cd workers/gallery && npx wrangler deploy` (run `npx wrangler login` once first).
5. The first time, copy the address wrangler prints (`https://ampere-gallery.<your-name>.workers.dev`) into `GALLERY_ORIGIN` in `Projects/Ampere/NewTabJS.js`.

Pictures are never deleted from the repository's history because they are never in it. To remove one, delete it from your folder, re-run step 3 into an empty `assets` folder, and deploy again.
