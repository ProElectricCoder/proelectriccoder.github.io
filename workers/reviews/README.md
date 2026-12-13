# Reviews (Cloudflare Durable Object)

Visitors give a product 1 to 5 stars, an email address and an optional few words. No sign-in, and no email is sent
(the address is only kept so you can contact the reviewer; it is never shown publicly).

How it fits together

- `index.js` here is a small Worker that holds the **ReviewsDO** Durable Object (SQLite storage). It is deployed once.
- `functions/api/reviews.js` (in the site) is the public address, `/api/reviews`. It checks the request, then talks to the Durable Object.
- The Ampere page (`Projects/Ampere/index.html`) has the form and the list.

One-time setup

1. Deploy the Durable Object:  `cd workers/reviews && npx wrangler deploy`
2. In Cloudflare: Workers & Pages → your Pages project → Settings → Functions → Bindings:
   - Durable Object binding: variable name `REVIEWS_DO`, namespace `proelectriccoder-reviews` → `ReviewsDO`
   - (optional, to read emails) a secret `REVIEWS_ADMIN_KEY` with any long random value
3. Redeploy the site (push to `main`).

Reading and moderating reviews (only you)

Open **/Projects/Reviewer/** on the site (there is a "Reviewer" link in the homepage footer), paste your `REVIEWS_ADMIN_KEY` and press Open.
You see every review with the email address, and can hide one from the public (it also stops counting in the stars), show it again, or delete it.
A reviewer can tick "Keep my words private": their stars still count but their words are not shown publicly (you still see them).
After changing `workers/reviews/index.js`, run `npx wrangler deploy` again in this folder.

The same thing from a terminal

    curl -H "Authorization: Bearer $KEY" "https://proelectriccoder.pages.dev/api/reviews?product=ampere&admin=1"

If it answers with an error, the message says why: "not set on this deployment" (add the secret to the Pages project, Production, and redeploy),
"No key was sent" (the header was empty, often an unset `$KEY` in the shell), or "that key does not match" (a different or mistyped value).

Remove a review:

    curl -X DELETE -H "Authorization: Bearer $KEY" "https://proelectriccoder.pages.dev/api/reviews?id=12"

Notes

- Emails are not verified (that would need sending mail). The limits that keep this tidy: one review per email and product
  (sending again replaces it), at most 5 per connection per day, a hidden field that bots fill in, and a size cap.
- Add another product by using another id (lowercase letters, digits, dashes) in the form; nothing else changes.
