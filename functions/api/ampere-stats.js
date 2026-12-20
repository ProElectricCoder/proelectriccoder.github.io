// Ampere download and installation statistics, stored in the existing ReviewsDO.
// GET  /api/ampere-stats -> public aggregate counts only
// POST { type: "download", eventId, method, version } -> website download action
// POST { type: "install", installId, version }          -> extension installation heartbeat
// POST { type: "error", kind, stage, version, to?, message, file?, installId? } -> Ampere reports a failed update or install (see Updates page)
// POST { type: "uninstall", reason, text?, email?, version?, days? } -> the page Chrome opens after Ampere is removed
// POST { type: "removed" } -> the removal page was opened (counted once per visitor per day)
// GET  /api/ampere-stats?detail=1 -> admin: active users, versions, retention, lost and removed installs
// GET  /api/ampere-stats?errors=1 / DELETE ?errors=1[&id=] -> the admin reads / clears those reports (same sign-in as the reviews admin)
//
// installId is a random UUID persisted in chrome.storage.local. Only its SHA-256
// hash is stored in the Durable Object. It identifies one extension installation
// profile, not a person; clearing extension data or reinstalling can create a new ID.

import { clientInfo } from "../_lib/client-info.js";
import { adminConfigured, hooks, isAdmin, cookieToken } from "../_lib/admin.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Reviewer",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const reply = (body, status = 200, extra = {}) => new Response(
  body === null ? null : (typeof body === "string" ? body : JSON.stringify(body)),
  { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", ...extra } }
);

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VERSION = /^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i;

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Same admin check as /api/reviews: a Firebase ID token as Bearer, or the sign-in cookie with the X-Reviewer header
async function isAdminRequest(request, env) {
  if (!adminConfigured(env)) return false;
  const bearer = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (bearer.split(".").length === 3) return isAdmin(await hooks.verify(bearer), env);
  const t = cookieToken(request);
  return !!t && request.headers.get("X-Reviewer") === "1" && isAdmin(await hooks.verify(t), env);
}

export async function onRequest({ request, env }) {
  if (request.method === "OPTIONS") return reply(null, 204);
  if (!env.REVIEWS_DO) return reply({ error: "Statistics storage is not configured." }, 503);

  const stub = env.REVIEWS_DO.get(env.REVIEWS_DO.idFromName("reviews"));

  const q = new URL(request.url).searchParams;
  const admin = q.get("errors") === "1" ? "errors" : q.get("feedback") === "1" ? "feedback" : q.get("detail") === "1" ? "detail" : "";
  if (admin === "detail" && request.method !== "GET") return reply({ error: "Method not allowed." }, 405);
  if (admin && (request.method === "GET" || request.method === "DELETE")) {
    if (!(await isAdminRequest(request, env))) return reply({ error: "Admin only." }, 403);
    const id = q.get("id") || "";
    const result = await stub.fetch("https://do/ampere/" + admin + (request.method === "DELETE" && id ? "?id=" + encodeURIComponent(id) : ""), { method: request.method });
    return reply(await result.json(), result.status);
  }

  if (request.method === "GET") {
    const result = await stub.fetch("https://do/ampere/stats");
    return reply(await result.json(), result.status, { "Cache-Control": "public, max-age=300" });
  }

  if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  // The download page is same-origin; extension service workers use a chrome-extension:// origin.
  // Browsers without an Origin header are also accepted because extension requests are permission-gated.
  const origin = request.headers.get("Origin");
  const ownOrigin = new URL(request.url).origin;
  if (origin && origin !== ownOrigin && !origin.startsWith("chrome-extension://")) {
    return reply({ error: "Origin not allowed." }, 403);
  }

  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 4096) return reply({ error: "Request too large." }, 413);

  let body;
  try { body = await request.json(); }
  catch { return reply({ error: "Send JSON." }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ error: "Send JSON." }, 400);

  // The removal page counts itself once when it opens (the answers below are optional, so most people never send one)
  if (body.type === "removed") {
    const voter = await sha256("ampere-voter|" + (request.headers.get("CF-Connecting-IP") || "unknown"));
    const result = await stub.fetch("https://do/ampere/removed", { method: "POST", headers: { "x-voter": voter } });
    return reply(await result.json(), result.status);
  }

  // The removal page is opened by Chrome, so it is on our own origin and may not know the version
  if (body.type === "uninstall") {
    const voter = await sha256("ampere-voter|" + (request.headers.get("CF-Connecting-IP") || "unknown"));
    const result = await stub.fetch("https://do/ampere/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-voter": voter },
      body: JSON.stringify({ reason: body.reason, text: body.text, email: body.email, version: body.version, days: body.days }),
    });
    return reply(await result.json(), result.status);
  }

  const version = typeof body.version === "string" ? body.version : "";
  if (version.length > 32 || !VERSION.test(version)) return reply({ error: "Invalid version." }, 400);

  if (body.type === "download") {
    const eventId = typeof body.eventId === "string" ? body.eventId : "";
    const method = body.method;
    if (!UUID_V4.test(eventId)) return reply({ error: "Invalid event ID." }, 400);
    if (method !== "zip" && method !== "folder") return reply({ error: "Invalid download method." }, 400);

    const result = await stub.fetch("https://do/ampere/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId, method, version }),
    });
    return reply(await result.json(), result.status);
  }

  if (body.type === "error") {
    // The same hashed address limit as installs keeps one source from flooding the list (the Durable Object enforces it)
    const installId = typeof body.installId === "string" && UUID_V4.test(body.installId) ? body.installId : "";
    const installHash = installId ? await sha256("ampere-install|" + installId) : "";
    const voter = await sha256("ampere-voter|" + (request.headers.get("CF-Connecting-IP") || "unknown"));
    const result = await stub.fetch("https://do/ampere/error", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-voter": voter },
      body: JSON.stringify({ kind: body.kind, stage: body.stage, version, to: typeof body.to === "string" ? body.to : "", message: body.message, file: body.file, installHash }),
    });
    return reply(await result.json(), result.status);
  }

  if (body.type === "install") {
    const installId = typeof body.installId === "string" ? body.installId : "";
    if (!UUID_V4.test(installId)) return reply({ error: "Invalid installation ID." }, 400);

    const installHash = await sha256("ampere-install|" + installId);
    const voter = await sha256("ampere-voter|" + (request.headers.get("CF-Connecting-IP") || "unknown"));   // only a hash of the address, used to limit new IDs per day
    const result = await stub.fetch("https://do/ampere/install", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-voter": voter },
      body: JSON.stringify({ installHash, version, ...clientInfo(request.headers.get("User-Agent")) }),
    });
    return reply(await result.json(), result.status);
  }

  return reply({ error: "Unknown event type." }, 400);
}
