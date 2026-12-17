// Aggregate download statistics for Ampere. The Pages Function is the only intended caller.
import { DurableObject } from "cloudflare:workers";

const METHODS = new Set(["zip", "folder"]);
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VERSION = /^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i;
const DAY = 24 * 60 * 60 * 1000;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export class AmpereDownloadsDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS downloads (
      event_id TEXT PRIMARY KEY,
      method TEXT NOT NULL CHECK (method IN ('zip', 'folder')),
      version TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS downloads_created_at_idx ON downloads (created_at)");
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/record") {
      let body;
      try { body = await request.json(); }
      catch { return json({ error: "Bad JSON." }, 400); }

      const eventId = typeof body?.eventId === "string" ? body.eventId : "";
      const method = body?.method;
      const version = typeof body?.version === "string" ? body.version : "";

      if (!UUID_V4.test(eventId) || !METHODS.has(method) || version.length > 32 || !VERSION.test(version)) {
        return json({ error: "Invalid event." }, 400);
      }

      // A retry with the same event ID cannot inflate the counter.
      this.sql.exec(
        "INSERT OR IGNORE INTO downloads (event_id, method, version, created_at) VALUES (?, ?, ?, ?)",
        eventId, method, version, Date.now()
      );
      return json({ ok: true, stats: this.getStats() });
    }

    if (request.method === "GET" && url.pathname === "/stats") {
      return json(this.getStats());
    }

    return json({ error: "Not found." }, 404);
  }

  getStats() {
    const totals = this.sql.exec(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN method = 'zip' THEN 1 ELSE 0 END) AS zip,
        SUM(CASE WHEN method = 'folder' THEN 1 ELSE 0 END) AS folder
      FROM downloads
    `).one();

    const days = this.sql.exec(`
      SELECT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS date, COUNT(*) AS count
      FROM downloads
      WHERE created_at >= ?
      GROUP BY date
      ORDER BY date ASC
    `, Date.now() - 30 * DAY).toArray();

    return {
      total: Number(totals.total) || 0,
      zip: Number(totals.zip) || 0,
      folder: Number(totals.folder) || 0,
      last30Days: days.map((row) => ({ date: row.date, count: Number(row.count) || 0 })),
    };
  }
}
