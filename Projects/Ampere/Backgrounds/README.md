# Ampere background gallery

Put pictures here (`.jpg`, `.jpeg`, `.png`, `.webp`, `.avif`; about 1920 px wide and under 500 KB each keeps the new tab fast), then run:

    node tools/build-backgrounds.js

and commit. Ampere shows them under Settings → Background → Picture → "Ampere gallery". The name shown comes from the file name (`city-night.jpg` becomes "City Night"). With no pictures, the gallery is hidden.

## Who made it

Pictures are credited to the site owner unless `credits.json` (in this folder) says otherwise:

    { "city-night.jpg": "some-github-user", "beach.jpg": { "name": "Sam", "avatar": "https://example.com/sam.png" } }

An author is a GitHub username, or an object with `name` and `avatar` (a picture address) for people without a GitHub profile.
