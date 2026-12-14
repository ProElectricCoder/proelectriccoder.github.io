# Ampere background gallery

Put pictures here (`.jpg`, `.jpeg`, `.png`, `.webp`, `.avif`; about 1920 px wide and under 500 KB each keeps the new tab fast), then run:

    node tools/build-backgrounds.js

and commit. Ampere shows them under Settings → Background → Picture → "Ampere gallery". The name shown comes from the file name (`city-night.jpg` becomes "City Night"). With no pictures, the gallery is hidden.

## Who made it

Pictures are credited to the site owner unless `credits.json` (in this folder) says otherwise:

    { "city-night.jpg": "some-github-user", "beach.jpg": { "name": "Sam", "avatar": "https://example.com/sam.png" } }

An author is a GitHub username, or an object with `name` and `avatar` (a picture address) for people without a GitHub profile.

# Lots of pictures: the private cloud gallery

For more than a few pictures, keep them out of the repository in a private Cloudflare R2 bucket. Ampere reads them through `/api/bg/` (see `functions/api/bg/[[path]].js`) and shows them in the same gallery, with small previews and a "Show more" button.

## One-time setup

1. Cloudflare dashboard → **R2 Object Storage** → **Create bucket**, name `ampere-backgrounds`. Leave public access off.
2. **Workers & Pages** → this Pages project → **Settings** → **Bindings** → **Add** → **R2 bucket**. Variable name `BACKGROUNDS`, bucket `ampere-backgrounds`. Add it for Production (and Preview if you use it), then redeploy.
3. On your computer: `npm install --no-save sharp`, and `npx wrangler login` once.

## Adding pictures

1. Put the pictures in any folder on your computer (keep your originals there; the folder is your master copy).
2. Optional `credits.json` in that folder:

       { "orion.jpg": { "name": "Orion over the lake", "author": "NASA", "license": "Public domain", "source": "https://images.nasa.gov/…" } }

   `author` is a name, `"@username"` for a GitHub user, or `{ "name": "Sam", "avatar": "https://…" }`. Pictures without an entry are credited to the site owner.
3. Run:

       node tools/backgrounds-cloud.js "C:\path\to\folder" --out backgrounds-out --upload

   It makes a 2560 px WebP and a 480 px preview of each picture, uploads only the new ones, and uploads `index.json` last. Run it again whenever you add pictures; it never re-uploads what is already there.
4. Without `--upload` it only prepares `backgrounds-out`. You can then drag the `f`, `t` folders and `index.json` into the bucket in the Cloudflare dashboard instead.

To remove a picture, delete it from your folder, run the tool again, and delete its two files (`f/…` and `t/…`) from the bucket in the dashboard.

Only add pictures you may include in an app: public domain / CC0, your own, or ones whose licence allows it. Put the licence and source in `credits.json`.
