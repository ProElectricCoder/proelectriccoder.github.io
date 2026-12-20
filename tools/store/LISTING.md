# Publishing Ampere to the extension stores

Build the packages: `node tools/build-store.js` (or `edge`, `firefox`, `opera`, `chrome`). Packages land in `store-out/` (git-ignored). Make screenshots and tiles: `node tools/store/make-assets.js` (needs Playwright; writes `store-out/assets/`).

What a store build is: the normal extension plus `store.json`, without the website bridges, the downloadable add-ons and the ChatRooms background engine. It never updates itself and never downloads code (all three stores require this). The sideloaded copy from the website is unchanged and keeps its own updater.

## Before you submit (any store)

- [ ] Deploy the site so the privacy page is live: `https://proelectriccoder.pages.dev/Projects/Ampere/Privacy/` (it ships with the repo).
- [ ] Pick a support contact. The stores want a support email or website; the privacy page deliberately has no email on it. Use the Ampere page (`https://proelectriccoder.pages.dev/Projects/Ampere/`) as the support website, or add an address you are happy to publish.
- [ ] Load `store-out/<store>/` unpacked in that browser and click through new tab, popup and settings once.
- [ ] Do not submit a build you changed by hand; rebuild instead, so the version in the manifest matches the repository.

## Text to paste

**Name:** Ampere

**Short description (132 characters or fewer, same as the manifest):**
A fast, customizable new tab page: search with suggestions, shortcuts, clock, weather, news and animated backgrounds. No account, no tracking.

**Full description:**

> Ampere replaces your new tab page with something fast and yours.
>
> - Search with suggestions from the engine you pick (Google, Bing, DuckDuckGo, Brave, Wikipedia, or your own)
> - Shortcuts you can add, reorder and style, with website icons
> - Clock and date, with 12/24-hour and seconds options
> - Weather for your city, with the temperature on the button and a 7-day forecast
> - News and world headlines, when you turn them on
> - Backgrounds: smooth gradients, the FireStorm strips, your own picture, or an animated layer
> - Light and dark themes, custom fonts, a settings backup you can export and import
> - No account. Your shortcuts and settings stay in your browser.
>
> Ampere counts installations with a random ID and nothing else about you. The full policy is at https://proelectriccoder.pages.dev/Projects/Ampere/Privacy/

(250 to 10,000 characters are required on Edge; this is about 900.)

**Single purpose (Edge, Chrome):** Replace the browser's new tab page with a customizable page (search, shortcuts, clock, weather, news and backgrounds).

**Categories:** Edge: Productivity (or Personalization if offered). Firefox: Tabs and Bookmarks / Appearance. Opera: Appearance. (The Opera page lists no new-tab category.)

**Search terms (Edge, at most 7 terms):** new tab, start page, homepage, gradient background, shortcuts, weather, speed dial

**Version:** the manifest version, such as `1.30.10` (Opera allows 1 to 4 dot-separated integers, no leading zeros).

**Privacy policy URL:** https://proelectriccoder.pages.dev/Projects/Ampere/Privacy/

**Remote code:** No. A store build contains all of its code and loads no code from the network. (It fetches data only: news headlines, weather, search suggestions, pictures.)

## Permission justifications

| Permission | Why |
| --- | --- |
| `storage` | Saves your shortcuts, settings and notes in your browser. |
| `alarms` | Refreshes the weather and the daily install check on a timer. |
| `notifications` | Shows reminders you set. **Heads-up:** in a store build the reminders come only from the downloadable add-ons, which the store build leaves out, so this permission is currently unused there. A reviewer may ask about it. Either remove it (the background script then needs `chrome.notifications` guarded) or bundle the add-ons into the store build. |
| `favicon` (Chromium) | Shows each shortcut's website icon from the browser's own icon cache. |
| `https://suggestqueries.google.com/*`, `https://api.bing.com/osjson.aspx*`, `https://duckduckgo.com/ac/*`, `https://search.brave.com/api/suggest*`, `https://en.wikipedia.org/w/api.php*` | Search suggestions, only from the engine you search with, and only when suggestions are on. |
| `https://proelectriccoder.pages.dev/*` | Ampere's own website: the daily install count, the news list, the picture gallery and the apps button's icons. |

The Firefox build leaves out `favicon` and `offscreen`.

## Data disclosures (Edge "Data usage", Firefox data collection)

- **Collected:** a random installation ID (sent hashed) with the Ampere version and the browser/system family, once a day (technical data). Search suggestions send what you type to the search engine you chose, only when on.
- **Not collected:** browsing history, page content, personal information, location (the weather city is typed by you), keystrokes outside the search bar, shortcuts, notes.
- **Not sold, not shared** with anyone, not used for advertising or creditworthiness.
- Firefox `data_collection_permissions` in the build: required `technicalAndInteraction`, optional `searchTerms`. Check these against Mozilla's current list when you submit, because the form checks them.

## Per store

**Microsoft Edge Add-ons** (Partner Center, free): upload `ampere-edge-<version>.zip`. Logo at least 128 px (300 x 300 recommended, 1:1), up to 6 screenshots at 1280 x 800 or 640 x 480, optional tiles 440 x 280 and 1400 x 560. Certification can take up to seven business days. Notes for certification: say the extension needs no account and has no hidden features.

**Firefox (addons.mozilla.org, free):** upload `ampere-firefox-<version>.zip` as "on this site". The code is not minified, so no source package is needed. Fields: name, URL slug, summary, description, up to 2 categories, support site, licence, privacy policy URL, notes for reviewers. The Firefox build has not been run in Firefox yet: test it first with `about:debugging` -> Load Temporary Add-on. Possible changes: background scripts, `strict_min_version` and the data collection keys.

**Opera add-ons (free):** upload `ampere-opera-<version>.zip` at addons.opera.com. Needs a name, a one-sentence summary, a description that does not repeat it, a category, a licence, an icon, and two screenshots of 612 x 408 (maximum 800 x 600) on a white background with other extensions off. Test on Windows and Mac. The acceptance criteria are behind Opera's developer login, so read them there before submitting: they were not checked.

**Chrome Web Store:** `ampere-chrome-<version>.zip` is the same package, ready if you ever change your mind (one-time developer fee, check Google's page for the amount).

## After publishing

The stores update copies themselves when you upload a new package. For each release: bump the version (as usual), run `node tools/build-store.js`, upload the new zips. A sideloaded copy keeps updating from the website as before.
