# Ampere background gallery

Put pictures here (`.jpg`, `.jpeg`, `.png`, `.webp`, `.avif`; about 1920 px wide and under 500 KB each keeps the new tab fast), then run:

    node tools/build-backgrounds.js

and commit. Ampere shows them under Settings → Background → Picture → "Ampere gallery". The name shown comes from the file name (`city-night.jpg` becomes "City Night"). With no pictures, the gallery is hidden.

## Who made it

Pictures are credited to the site owner unless `credits.json` (in this folder) says otherwise:

    { "city-night.jpg": "some-github-user", "beach.jpg": { "name": "Sam", "avatar": "https://example.com/sam.png" } }

An author is a GitHub username, or an object with `name` and `avatar` (a picture address) for people without a GitHub profile.

# Lots of pictures: the gallery worker

For more than a few pictures, use the gallery worker (`workers/gallery`). The pictures are not kept in this public repository: they stay on your computer and are uploaded to Cloudflare as static assets (free, no payment card, nothing that can bill you). The worker only answers Ampere and the site, so the pictures are not browsable or scrapable. Ampere shows them in the same gallery, with small previews and a "Show more" button.

Setup and adding pictures: see `workers/gallery/README.md`. Quick version: `node tools/backgrounds-gallery.js "<your folder>"`, then `cd workers/gallery && npx wrangler deploy`.

Only add pictures you may include in an app: public domain / CC0, your own, or ones whose licence allows it. Put the licence and source in `credits.json`.
