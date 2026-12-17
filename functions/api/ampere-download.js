// Anonymous Ampere download counter.
// POST /api/ampere-download { eventId, method: "zip" | "folder", version }
// GET  /api/ampere-download (Authorization: Bearer AMPERE_STATS_KEY) -> aggregate totals
//
// The database stores no IP address, cookie, or persistent visitor identifier.
// eventId is generated once per button action and exists only to deduplicate retries.

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function onRequest({ request, env }) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "Allow": "GET, POST, OPTIONS" } });
  }

  if (!env.AMPERE_DOWNLOADS) {
    return json({ error: "Download counter storage is not configured." }, 503);
  }

  const stub = env.AMPERE_DOWNLOADS.get(env.AMPERE_DOWNLOADS.idFromName("ampere-downloads"));

  if (request.method === "POST") {
    // Only accept calls made by the site itself; no cross-origin API is needed.
    const url = new URL(request.url);
    if (request.headers.get("Origin") !== url.origin) {
      return json({ error: "Origin not allowed." }, 403);
    }

    const length = Number(request.headers.get("Content-Length") || 0);
    if (length > 1024) return json({ error: "Request too large." }, 413);

    let body;
    try { body = await request.json(); }
    catch { return json({ error: "Send a JSON body." }, 400); }

    const eventId = typeof body?.eventId === "string" ? body.eventId : "";
    const method = body?.method;
    const version = typeof body?.version === "string" ? body.version : "";

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)) {
      return json({ error: "Invalid event ID." }, 400);
    }
    if (method !== "zip" && method !== "folder") {
      return json({ error: "Invalid download method." }, 400);
    }
    if (version.length > 32 || !/^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i.test(version)) {
      return json({ error: "Invalid version." }, 400);
    }

    const result = await stub.fetch("https://ampere-downloads/record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId, method, version }),
    });
    return new Response(await result.text(), {
      status: result.status,
      headers: JSON_HEADERS,
    });
  }

  if (request.method === "GET") {
    const expected = String(env.AMPERE_STATS_KEY || "");
    const supplied = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!expected) return json({ error: "Stats access is not configured." }, 503);
    if (!safeEqual(supplied, expected)) return json({ error: "Unauthorized." }, 401);

    const result = await stub.fetch("https://ampere-downloads/stats");
    return new Response(await result.text(), {
      status: result.status,
      headers: JSON_HEADERS,
    });
  }

  return json({ error: "Method not allowed." }, 405);
}
