# Reviews (Cloudflare Durable Object)

Visitors give a product 1 to 5 stars, an email address and an optional few words. No sign-in, and no email is sent
(the address is only kept so you can contact the reviewer; it is never shown publicly).

How it fits together

- `index.js` here is a small Worker that holds the **ReviewsDO** Durable Object (SQLite storage). It is deployed once.
- `functions/api/reviews.js` (in the site) is the public address, `/api/reviews`. `functions/api/ampere-stats.js` also uses the same object for Ampere's installation and download counts.
- The Ampere page (`Projects/Ampere/index.html`) has the form and the list.

One-time setup

1. Deploy the Durable Object:  `cd workers/reviews && npx wrangler deploy`
2. In Cloudflare: Workers & Pages → your Pages project → Settings → Functions → Bindings:
   - Durable Object binding: variable name `REVIEWS_DO`, namespace `proelectriccoder-reviews` → `ReviewsDO`
   - (optional, to read emails) a secret `REVIEWS_ADMIN_KEY` with any long random value
3. Redeploy the site (push to `main`).

Reading and moderating reviews (only you)

1. In the Pages project (Settings, Variables and Secrets) add a plain variable `REVIEWS_ADMIN_EMAIL` with the email of your ChatRooms
   account (several can be separated by commas). Or `REVIEWS_ADMIN_UID` with your Firebase user id. These are not secrets. Redeploy.
2. Sign in to ChatRooms with that account in your browser, then open **/Projects/Reviewer/**.
   The page checks your ChatRooms sign-in by itself and opens. Anyone else gets the `/401.html` page (not signed in) or the `/403.html` page (signed in as someone else), with that real status.
3. You see every review with its email, and can hide one from the public (it also stops counting in the stars), show it again, or delete it.
   You can also mark a review **Bug** or **Fixed**; the label shows next to it in public (press the same button again to clear it). Changing a label needs the
   store redeployed once (`cd workers/reviews && npx wrangler deploy`); until then the buttons answer with an error and nothing else changes.
   If the reviewer edits their words, the label and your reply are cleared, since it was about the old words.
   On the Reviewer page, **Alert me on this device** turns on a push notification for each new review (needs the push setup described in `Projects/Chat/PUSH.md`).
   The **Reply** button writes a public answer (up to 500 characters) that shows under the review on the project page. An empty reply removes it. After pulling this change run `npx wrangler deploy` again: the store adds the new `reply` columns by itself on first start.
   A reviewer can tick "Keep my words private": their stars still count but their words are not shown publicly (you still see them).

How it is protected: the server checks your Firebase sign-in token on every request (signature, project, expiry) and that the verified
email or id is the admin's. The session cookie is HttpOnly and SameSite=Strict, and the admin API also needs a custom header, so other sites cannot use it.

After changing `workers/reviews/index.js`, run `npx wrangler deploy` again in this folder.

Optional, from a terminal: a `REVIEWS_ADMIN_KEY` secret still works as `Authorization: Bearer <key>`, or a Firebase ID token the same way.

    curl -H "Authorization: Bearer $KEY" "https://proelectriccoder.pages.dev/api/reviews?product=ampere&admin=1"

Remove a review:

    curl -X DELETE -H "Authorization: Bearer $KEY" "https://proelectriccoder.pages.dev/api/reviews?id=12"


## Ampere installation and download counts

Ampere's public page also uses this same `REVIEWS_DO` Durable Object; no second namespace or binding is needed.
The Pages Function `functions/api/ampere-stats.js` talks to the existing object ID named `reviews`.
It stores aggregate download events and hashed per-installation IDs in separate SQLite tables, without changing
the reviews tables or routes.

After updating `workers/reviews/index.js`, redeploy the existing Worker once:

```sh
cd workers/reviews
npx wrangler deploy
```

The Pages project already uses the `REVIEWS_DO` binding, so no additional Durable Object binding or secret is required.
The public `GET /api/ampere-stats` route returns only aggregate installation and download totals.

### How users are counted
- `users` (the number shown on the Ampere page) is installs that checked in on **at least two different days** (UTC) and were seen in the last 30 days. `pending` is new IDs that have not come back yet. `installations`, `activeLast30Days` and `newLast30Days` are kept for older pages.
- An ID that never comes back within 7 days is deleted, and so is any ID silent for 180 days.
- One visitor (a hash of the address, never stored with the ID) may start at most 5 new IDs a day. Extra ones are ignored without an error.
- The first deploy of this version upgrades the table by itself: an install seen on two days becomes a user, one seen once is pending. The shown number will drop compared with the old "total installations", because it no longer counts dead, one-off or duplicate installs.
- Tests: `node --no-warnings workers/reviews/tests/ampere-stats.test.mjs`.

## Status history

The same object also records how the site's services are doing, for the `/Status/` page. An alarm runs every 5 minutes (any request to the object sets it up, so it starts by itself after a deploy) and asks the live site about the website, the chat connection, push, reviews, Ampere stats, the Ampere update list and link previews. It keeps every single result for 3 days (to find outages) and one summary per service and day for 35 days. `GET /api/status-history` (a Pages Function) returns the latest answer, 24 hour, 7 day and 30 day uptime, 30 daily summaries and the recent outages (two or more failed checks in a row). Slow and "needs attention" answers count as up. The two connection tests (STUN and TURN) cannot be run from a server and have no history. Set a `STATUS_BASE` variable to check another address (the default is `https://proelectriccoder.pages.dev`). The first checks appear within a minute of the deploy.

Cost: about 2,000 rows written a day, far under the free limits (100,000 rows written a day, and 100,000 Durable Object requests a day), and about 2,000 requests a day to the site itself.

## Getaway points and leaderboard

The same object also holds the Getaway leaderboard (`getaway.js`, its own `gw_*` tables), behind `functions/api/getaway.js` at `/api/getaway`.
No new binding or secret is needed, but the Worker has to be redeployed once: `cd workers/reviews && npx wrangler deploy`. Until then games play normally and no points are kept.

- Bot games: the server picks the shuffle seed, and the store replays your moves (Normal or Hard bots) before giving points.
- Online games: points are given when more than half of the signed-in seats report the same finishing order.
- Limits: daily caps on scored games. The board shows names and scores only.
- To hide a name: `DELETE /api/getaway?id=...`, signed in as the reviews admin.
