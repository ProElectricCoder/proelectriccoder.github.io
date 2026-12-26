// How long people play the games, stored in the existing ReviewsDO.
// POST { game, player, secs, visit }  -> sent by the game while someone plays (any site may send: the itch.io build is on another domain)
// GET  /api/playtime?game=tiny-ecosystem -> admin only: totals and each player's time (same sign-in as the reviews admin)
//
// "player" is a random UUID kept in the browser. Only its SHA-256 hash is stored. No name, email or address is saved with it.

import { adminConfigured, hooks, isAdmin, cookieToken } from "../_lib/admin.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Reviewer",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

const GAMES = ["tiny-ecosystem"];
const PLACES = ["itch", "website"];
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function isAdminRequest(request, env) {
  if (!adminConfigured(env)) return false;
  const bearer = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (bearer.split(".").length === 3) return isAdmin(await hooks.verify(bearer), env);
  const t = cookieToken(request);
  return !!t && request.headers.get("X-Reviewer") === "1" && isAdmin(await hooks.verify(t), env);
}

export async function onRequest({ request, env }) {
  if (request.method === "OPTIONS") return reply(null, 204);
  if (!env.REVIEWS_DO) return reply({ error: "Storage is not configured." }, 503);
  const stub = env.REVIEWS_DO.get(env.REVIEWS_DO.idFromName("reviews"));

  if (request.method === "GET") {
    if (!(await isAdminRequest(request, env))) return reply({ error: "Admin only." }, 403);
    const game = new URL(request.url).searchParams.get("game") || "";
    if (!GAMES.includes(game)) return reply({ error: "Unknown game." }, 400);
    const result = await stub.fetch("https://do/playtime?game=" + game);
    return reply(await result.json(), result.status);
  }
  if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  // sendBeacon sends text/plain, so the body is read as text and parsed here
  const text = await request.text();
  if (text.length > 512) return reply({ error: "Request too large." }, 413);
  let body;
  try { body = JSON.parse(text); }
  catch { return reply({ error: "Send JSON." }, 400); }
  if (!body || !GAMES.includes(body.game) || !PLACES.includes(body.place) || !UUID_V4.test(body.player)) return reply({ error: "Bad report." }, 400);

  const voter = await sha256("playtime-voter|" + (request.headers.get("CF-Connecting-IP") || "unknown"));
  const result = await stub.fetch("https://do/playtime", {
    method: "POST",
    headers: { "x-voter": voter },
    body: JSON.stringify({ game: body.game, place: body.place, player: await sha256("player|" + body.player.toLowerCase()), secs: body.secs, visit: body.visit === true }),
  });
  return reply(await result.json(), result.status);
}
