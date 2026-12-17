# Ampere download counter

This is the SQLite-backed Durable Object used by the Pages Function at
`/api/ampere-download`. It stores aggregate download events only.

Each event stores:
- a random, one-time event ID (only to make retries idempotent);
- the selected method (`zip` or `folder`);
- the Ampere version;
- the timestamp.

It does **not** store an IP address, cookie, account, or persistent visitor ID. It therefore counts download actions, not unique people or confirmed Chrome activations.

## Deploy once

From this folder:

```sh
npx wrangler deploy
```

## Bind it to the Cloudflare Pages project

In **Cloudflare → Workers & Pages → your Pages project → Settings → Functions → Bindings**, add:

- Binding type: **Durable Object namespace**
- Variable name: `AMPERE_DOWNLOADS`
- Durable Object namespace: `proelectriccoder-ampere-downloads`
- Class: `AmpereDownloadsDO`

Then add a **secret** in the Pages project's Variables and Secrets:

- Name: `AMPERE_STATS_KEY`
- Value: a long random value (for example, generate one with `openssl rand -hex 32`).

Redeploy the Pages project after adding the binding and secret.

## Read the totals

Use the secret as a bearer token:

```sh
curl -H "Authorization: Bearer YOUR_AMPERE_STATS_KEY" \
  "https://proelectriccoder.pages.dev/api/ampere-download"
```

The response contains `total`, `zip`, `folder`, and daily totals for the last 30 days. Do not put the secret in the website's JavaScript.
