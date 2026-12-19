# Ampere background gallery

Put pictures here (`.jpg`, `.jpeg`, `.png`, `.webp`, `.avif`; about 1920 px wide and under 500 KB each keeps the new tab fast), then run:

    node tools/build-backgrounds.js

and commit. Ampere shows them under Settings → Background → Picture → "Ampere gallery". The name shown comes from the file name (`city-night.jpg` becomes "City Night"). With no pictures, the gallery is hidden.

## Who made it

Pictures are credited to the site owner unless `credits.json` (in this folder) says otherwise:

    { "city-night.jpg": "some-github-user", "beach.jpg": { "name": "Sam", "avatar": "https://example.com/sam.png" } }

An author is a GitHub username, or an object with `name` and `avatar` (a picture address) for people without a GitHub profile.

# Lots of pictures: the static gallery

For more than a few pictures, use the gallery in `Projects/Ampere/Gallery`. It is plain static files served by Cloudflare Pages: no R2 bucket, no payment card, and nothing that can bill you if someone downloads it a million times. Ampere shows them in the same gallery, with small previews and a "Show more" button.

## Adding pictures

1. Put the pictures in any folder on your computer (keep your originals there; the folder is your master copy).
2. Optional `credits.json` in that folder:

       { "orion.jpg": { "name": "Orion over the lake", "author": "NASA", "license": "Public domain", "source": "https://images.nasa.gov/…" } }

   `author` is a name, `"@username"` for a GitHub user, or `{ "name": "Sam", "avatar": "https://…" }`. Pictures without an entry are credited to the site owner.
3. Once: `npm install --no-save sharp`. Then run:

       node tools/backgrounds-gallery.js "C:\path\to\folder"

   It makes a 2560 px WebP and a 480 px preview of each picture into `Projects/Ampere/Gallery` (`f/`, `t/`, `index.json`). Run it again whenever you add pictures; it never redoes what is already there.
4. Commit and push `Projects/Ampere/Gallery`.

To remove a picture, delete its two files (`f/…` and `t/…`) and its line in `index.json`, or delete it from your folder, delete `Projects/Ampere/Gallery` and run the tool again.

Limits: Pages allows 20,000 files per deployment and 25 MiB per file (each picture is two files, about 300 KB plus a 20 KB preview). Git keeps every version of every file forever, so don't commit pictures you will replace often.

Only add pictures you may include in an app: public domain / CC0, your own, or ones whose licence allows it. Put the licence and source in `credits.json`.
