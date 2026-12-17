# ChatRooms push notifications

Messages reach you while the app is closed. The service worker lives in the Chat app (`App/sw.js`), so it works without Ampere.

## How it works
1. Turning on notifications subscribes this browser and saves the delivery address on the server (`/api/push/subscribe`).
2. When someone writes in a group, **their browser encrypts the message for you** (RFC 8291, `App/modules/webpush-crypto.js`) and the server only relays the sealed bytes (`/api/push/send`). The server never sees message text, only who sent a push to whom and when.
3. Your service worker decrypts nothing itself: the browser does it. The worker shows "message" (plus "N more unread messages") or "Incoming call from NAME", and stays silent if a ChatRooms window is open and focused.
4. Encrypted chats put "New encrypted message" in the push, never the text.

## Setup (one time)
1. `node tools/gen-vapid.js` prints a key pair.
2. In Cloudflare Pages, add the secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_JWK`, `VAPID_SUBJECT` (for example `mailto:you@example.com`).
3. Create a KV namespace and bind it to the Pages project as `PUSH_KV`.
4. Redeploy. Until this is done `/api/push/*` answers 503 and the app simply skips push.

## Limits
- There is no roster of room members on the server, so any signed-in user can ask to push another user. Rate limits (60/min per sender, 240/min per receiver) bound abuse.
- Only groups push for now. A 1:1 chat knows its peer only by a temporary id, not an account, so it needs the Chat ID exchange first.
- Every group member is pushed. A ChatRooms window that is open and focused ignores it, and so does anyone who has the Ampere add-on open on a focused tab: the add-on reports "viewing" to `/api/push/presence` (a flag that expires after 60 s), and the server then skips message pushes (calls still go through).
- Pushes carry about 4 KB at most (messages are cut at 200 characters). They need the browser to be running; iOS needs the app installed to the home screen.
- Tests: `node Projects/Chat/tests/push.mjs`.

## New-review alerts (Reviewer page)
The same push setup tells the site owner about new reviews, with no email service.
1. Open `/Projects/Reviewer/` signed in as the admin and press **Alert me on this device**. The browser asks for notification permission and the server saves this device (up to five devices, under `revalert:` in `PUSH_KV`).
2. When a review is sent, the server pushes `New review: <product> ★★★★☆` with a short excerpt of the words. A private review is included too, marked `(private)`, because the alert goes only to your own devices and you can read private reviews on the Reviewer page anyway. The email is never included. A changed review says **Updated review**.
3. Several reviews in a row replace each other in the notification list, at most 30 alerts an hour are sent, and a device that has unsubscribed is forgotten automatically.
4. If push is not set up yet the button says so. Tests: `node functions/tests/review-alerts.test.mjs`.

