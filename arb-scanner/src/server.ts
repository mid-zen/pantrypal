/**
 * Web dashboard server.
 *
 *   npm run web        # then open http://localhost:3000
 *
 * Serves the static dashboard in ../public and a small JSON API that runs the
 * same arbitrage engine the CLI uses. No framework — just node:http.
 */
import http from "node:http";
import os from "node:os";
import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, extname, normalize } from "node:path";
import { loadEnv } from "./config.js";
import { fetchOdds, listSports, quotaRemaining, OddsApiError } from "./oddsApi.js";
import { findArbitrage } from "./arbitrage.js";
import { SAMPLE_EVENTS } from "./sampleData.js";
import { ONTARIO_BOOKMAKERS, ONTARIO_BRAND_NAMES, ONTARIO_BRANDS_NO_FEED, filterEventsToBooks, resolveBooks } from "./bookmakers.js";
import { calcPromo, type PromoCalcInput } from "./promos.js";
import { findBestPromoBets } from "./promoFinder.js";
import { americanToDecimal } from "./odds.js";
import { computeTwoLeg, type TwoLegMode } from "./arbCalc.js";
import { findHedges } from "./arbFinder.js";
import { addPromo, deletePromo, listPromos, updatePromo } from "./promoStore.js";
import * as bankroll from "./bankrollStore.js";
import type { GameEvent } from "./types.js";

loadEnv();

const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(here, "..", "public");
const PORT = Number(process.env.PORT ?? 3000);

// --- Optional password protection --------------------------------------
// If DASHBOARD_PASSWORD is set, every request (except /healthz) requires HTTP
// Basic auth. Strongly recommended when exposing the dashboard to the internet.
const AUTH_USER = process.env.DASHBOARD_USER || "admin";
const AUTH_PASS = process.env.DASHBOARD_PASSWORD || "";
const AUTH_ENABLED = AUTH_PASS.length > 0;

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function isAuthorized(req: http.IncomingMessage): boolean {
  if (!AUTH_ENABLED) return true;
  const header = req.headers.authorization ?? "";
  if (!header.startsWith("Basic ")) return false;
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const sep = decoded.indexOf(":");
  if (sep === -1) return false;
  const user = decoded.slice(0, sep);
  const pass = decoded.slice(sep + 1);
  // Evaluate both to avoid short-circuit timing leaks.
  const okUser = safeEqual(user, AUTH_USER);
  const okPass = safeEqual(pass, AUTH_PASS);
  return okUser && okPass;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const s = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(s);
}

/** Read and JSON-parse a request body, capped at 64 KiB. */
function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 64 * 1024) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error("Invalid JSON body."));
      }
    });
    req.on("error", reject);
  });
}

async function serveStatic(res: http.ServerResponse, urlPath: string): Promise<void> {
  const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const filePath = normalize(join(PUBLIC_DIR, rel));
  // Prevent path traversal outside the public dir.
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + "/")) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const data = await readFile(filePath);
    res.writeHead(200, { "content-type": MIME[extname(filePath)] ?? "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404).end("Not found");
  }
}

const num = (v: string | null, fallback: number): number => {
  if (v === null || v.trim() === "") return fallback; // missing param -> default
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

// --- Live-response cache -------------------------------------------------
// Every uncached live scan spends Odds API quota (free tier = 500/month), and
// auto-refresh or multiple open tabs would each burn a request. One fetch per
// distinct (sport, markets, regions, books) is shared for CACHE_TTL_SEC.
const CACHE_TTL_MS = Math.max(0, num(process.env.CACHE_TTL_SEC ?? null, 60)) * 1000;
const oddsCache = new Map<string, { expires: number; events: GameEvent[] }>();

async function cachedFetchOdds(args: Parameters<typeof fetchOdds>[0]): Promise<{ events: GameEvent[]; cached: boolean }> {
  const key = JSON.stringify([args.sport, args.markets, args.regions, args.bookmakers]);
  const hit = oddsCache.get(key);
  const now = Date.now();
  if (hit && hit.expires > now) return { events: hit.events, cached: true };
  const events = await fetchOdds(args);
  for (const [k, v] of oddsCache) if (v.expires <= now) oddsCache.delete(k);
  oddsCache.set(key, { expires: now + CACHE_TTL_MS, events });
  return { events, cached: false };
}

/**
 * Merge EXTRA_SCANNABLE_BOOKS (comma-separated Odds API keys) into an Ontario
 * selection, so you can opt a book into live scanning before it's a verified
 * default — e.g. EXTRA_SCANNABLE_BOOKS=williamhill_us to try Caesars. It only
 * shows if the feed actually returns data for that key.
 */
function applyExtraBooks(sel: ReturnType<typeof resolveBooks>): ReturnType<typeof resolveBooks> {
  const extra = (process.env.EXTRA_SCANNABLE_BOOKS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!extra.length || sel.allowedKeys === null) return sel;
  for (const k of extra) sel.allowedKeys.add(k);
  sel.requestBooks = sel.requestBooks ? [sel.requestBooks, ...extra].join(",") : extra.join(",");
  return sel;
}

/** Sports to offer when there's no key (or the live list can't be fetched). */
const FALLBACK_SPORTS = [
  { key: "americanfootball_nfl", title: "NFL", group: "American Football" },
  { key: "americanfootball_ncaaf", title: "NCAAF", group: "American Football" },
  { key: "americanfootball_cfl", title: "CFL", group: "American Football" },
  { key: "basketball_nba", title: "NBA", group: "Basketball" },
  { key: "basketball_wnba", title: "WNBA", group: "Basketball" },
  { key: "basketball_ncaab", title: "NCAAB", group: "Basketball" },
  { key: "baseball_mlb", title: "MLB", group: "Baseball" },
  { key: "icehockey_nhl", title: "NHL", group: "Ice Hockey" },
  { key: "soccer_epl", title: "EPL", group: "Soccer" },
  { key: "soccer_uefa_champs_league", title: "UEFA Champions League", group: "Soccer" },
  { key: "soccer_spain_la_liga", title: "La Liga", group: "Soccer" },
  { key: "soccer_italy_serie_a", title: "Serie A", group: "Soccer" },
  { key: "soccer_germany_bundesliga", title: "Bundesliga", group: "Soccer" },
  { key: "soccer_usa_mls", title: "MLS", group: "Soccer" },
  { key: "mma_mixed_martial_arts", title: "MMA / UFC", group: "Combat" },
  { key: "boxing_boxing", title: "Boxing", group: "Combat" },
  { key: "aussierules_afl", title: "AFL", group: "Other" },
  { key: "rugbyleague_nrl", title: "NRL", group: "Other" },
];

let sportsCache: { expires: number; sports: { key: string; title: string; group: string }[] } | null = null;

/** GET /api/sports — in-season sports from the Odds API (free call), else fallback. */
async function handleSports(res: http.ServerResponse): Promise<void> {
  const key = process.env.ODDS_API_KEY;
  if (!key || key === "your-odds-api-key-here") {
    sendJson(res, 200, { ok: true, live: false, sports: FALLBACK_SPORTS });
    return;
  }
  const now = Date.now();
  if (sportsCache && sportsCache.expires > now) {
    sendJson(res, 200, { ok: true, live: true, sports: sportsCache.sports });
    return;
  }
  try {
    const list = await listSports(key);
    const sports = list
      .filter((s) => s.active)
      .map((s) => ({ key: s.key, title: s.title, group: s.group }));
    sportsCache = { expires: now + 10 * 60_000, sports };
    sendJson(res, 200, { ok: true, live: true, sports });
  } catch {
    // Quota/network trouble shouldn't break the dropdowns — fall back.
    sendJson(res, 200, { ok: true, live: false, sports: FALLBACK_SPORTS });
  }
}

async function handleScan(url: URL, res: http.ServerResponse): Promise<void> {
  const q = url.searchParams;
  const demo = q.get("demo") === "1" || q.get("demo") === "true";
  const sport = q.get("sport") || "upcoming";
  const regions = q.get("regions") || "us";
  const markets = q.get("markets") || "h2h,spreads,totals";
  const stake = num(q.get("stake"), 1000);
  const minMargin = num(q.get("minMargin"), 0.5);
  const increment = num(q.get("increment"), 1);
  const includeLive = q.get("includeLive") === "1" || q.get("includeLive") === "true";
  const includeOdds = q.get("includeOdds") === "1" || q.get("includeOdds") === "true";
  const maxStalenessMin = num(q.get("maxStaleMin"), 15);

  if (stake <= 0) {
    sendJson(res, 400, { ok: false, error: "Stake must be a positive number." });
    return;
  }

  const sel = applyExtraBooks(resolveBooks(q.get("books") || "ontario"));
  const scanOpts = {
    totalStake: stake,
    minMarginPct: minMargin,
    stakeIncrement: increment > 0 ? increment : 1,
    includeLive,
    maxStalenessMin,
  };

  try {
    let events: GameEvent[];
    let cached = false;
    if (demo) {
      events = SAMPLE_EVENTS;
    } else {
      const apiKey = process.env.ODDS_API_KEY;
      if (!apiKey || apiKey === "your-odds-api-key-here") {
        sendJson(res, 200, {
          ok: false,
          needKey: true,
          error:
            "No ODDS_API_KEY configured on the server. Use Demo mode, or add a key " +
            "to arb-scanner/.env and restart `npm run web`.",
        });
        return;
      }
      ({ events, cached } = await cachedFetchOdds({
        apiKey,
        sport,
        regions,
        markets,
        bookmakers: sel.requestBooks,
      }));
    }

    const filtered = filterEventsToBooks(events, sel.allowedKeys);
    const opportunities = findArbitrage(filtered, scanOpts);

    sendJson(res, 200, {
      ok: true,
      mode: demo ? "demo" : "live",
      sport,
      stake,
      minMargin,
      books: sel.titles,
      booksLabel: sel.label,
      booksFiltered: sel.allowedKeys !== null,
      gamesScanned: filtered.length,
      count: opportunities.length,
      opportunities,
      // Raw pulled odds, so the user can see exactly what each book offered.
      events: includeOdds ? filtered : undefined,
      cached,
      quotaRemaining: demo ? null : quotaRemaining(),
      generatedAt: new Date().toISOString(),
    });
  } catch (e) {
    sendJson(res, 200, { ok: false, error: e instanceof Error ? e.message : String(e), quota: e instanceof OddsApiError && e.quota });
  }
}

/** POST /api/promo/calc — stateless: compute the hedge/bet plan for a promo. */
async function handlePromoCalc(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  try {
    const body = (await readJsonBody(req)) as { input?: PromoCalcInput };
    if (!body.input || typeof body.input !== "object") {
      sendJson(res, 400, { ok: false, error: "Missing promo input." });
      return;
    }
    const result = calcPromo(body.input);
    sendJson(res, 200, { ok: true, result });
  } catch (e) {
    // Validation errors are user-facing; return 400 with the message.
    sendJson(res, 400, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

/** /api/promos — CRUD for the saved-promo tracker. */
async function handlePromos(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
): Promise<void> {
  try {
    const method = req.method ?? "GET";
    if (method === "GET") {
      sendJson(res, 200, { ok: true, ...(await listPromos()) });
      return;
    }
    if (method === "POST") {
      const body = (await readJsonBody(req)) as { input?: PromoCalcInput; note?: string };
      if (!body.input) {
        sendJson(res, 400, { ok: false, error: "Missing promo input." });
        return;
      }
      const result = calcPromo(body.input); // re-validate + recompute before saving
      const saved = await addPromo({ input: body.input, result, note: body.note });
      sendJson(res, 200, { ok: true, promo: saved });
      return;
    }

    const id = url.searchParams.get("id");
    if (!id) {
      sendJson(res, 400, { ok: false, error: "Missing id." });
      return;
    }
    if (method === "PATCH") {
      const body = (await readJsonBody(req)) as { status?: "planned" | "placed" | "settled"; note?: string };
      const updated = await updatePromo(id, body);
      if (!updated) sendJson(res, 404, { ok: false, error: "Promo not found." });
      else sendJson(res, 200, { ok: true, promo: updated });
      return;
    }
    if (method === "DELETE") {
      const ok = await deletePromo(id);
      sendJson(res, ok ? 200 : 404, { ok });
      return;
    }
    sendJson(res, 405, { ok: false, error: `Method ${method} not allowed.` });
  } catch (e) {
    sendJson(res, 400, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

/** /api/bankroll — apps, transactions, and the promo-settle post endpoint. */
async function handleBankroll(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
): Promise<void> {
  try {
    const method = req.method ?? "GET";
    const path = url.pathname;
    const id = url.searchParams.get("id") ?? "";

    if (path === "/api/bankroll" && method === "GET") {
      sendJson(res, 200, { ok: true, ...(await bankroll.list()) });
      return;
    }
    if (path === "/api/bankroll/app" && method === "POST") {
      const b = (await readJsonBody(req)) as { name?: string; startingBalance?: number };
      const app = await bankroll.addApp(b.name ?? "", Number(b.startingBalance ?? 0));
      sendJson(res, 200, { ok: true, app });
      return;
    }
    if (path === "/api/bankroll/app" && method === "DELETE") {
      sendJson(res, 200, { ok: await bankroll.deleteApp(id) });
      return;
    }
    if (path === "/api/bankroll/reset" && method === "POST") {
      const app = await bankroll.resetApp(id);
      if (!app) sendJson(res, 404, { ok: false, error: "App not found." });
      else sendJson(res, 200, { ok: true, app });
      return;
    }
    if (path === "/api/bankroll/txn" && method === "POST") {
      const b = (await readJsonBody(req)) as { type?: string; amount?: number; note?: string };
      const app = await bankroll.addTxn(id, { type: b.type ?? "", amount: Number(b.amount), note: b.note });
      if (!app) sendJson(res, 404, { ok: false, error: "App not found." });
      else sendJson(res, 200, { ok: true });
      return;
    }
    if (path === "/api/bankroll/txn" && method === "DELETE") {
      const txn = url.searchParams.get("txn") ?? "";
      sendJson(res, 200, { ok: await bankroll.deleteTxn(id, txn) });
      return;
    }
    if (path === "/api/bankroll/openbet" && method === "POST") {
      const b = (await readJsonBody(req)) as { description?: string; stake?: number; potentialReturn?: number; odds?: number };
      const app = await bankroll.addOpenBet(id, { description: b.description, stake: Number(b.stake), potentialReturn: Number(b.potentialReturn), odds: b.odds });
      if (!app) sendJson(res, 404, { ok: false, error: "App not found." });
      else sendJson(res, 200, { ok: true });
      return;
    }
    if (path === "/api/bankroll/openbet/settle" && method === "POST") {
      const bet = url.searchParams.get("bet") ?? "";
      const b = (await readJsonBody(req)) as { outcome?: "win" | "loss" | "void" };
      const app = await bankroll.settleOpenBet(id, bet, b.outcome ?? "void");
      if (!app) sendJson(res, 404, { ok: false, error: "Bet not found." });
      else sendJson(res, 200, { ok: true });
      return;
    }
    if (path === "/api/bankroll/openbet" && method === "DELETE") {
      const bet = url.searchParams.get("bet") ?? "";
      sendJson(res, 200, { ok: await bankroll.deleteOpenBet(id, bet) });
      return;
    }
    if (path === "/api/bankroll/post" && method === "POST") {
      const b = (await readJsonBody(req)) as { entries?: { app: string; type: string; amount: number; note?: string }[] };
      const result = await bankroll.postEntries(b.entries ?? []);
      sendJson(res, 200, { ok: true, ...result });
      return;
    }
    sendJson(res, 405, { ok: false, error: `Unsupported ${method} ${path}` });
  } catch (e) {
    sendJson(res, 400, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

/** POST /api/arb/calc — two-leg stake split for odds you supply (American). */
async function handleArbCalc(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  try {
    const b = (await readJsonBody(req)) as { oddsA?: number; oddsB?: number; mode?: TwoLegMode; amount?: number };
    const result = computeTwoLeg({
      oddsA: americanToDecimal(Number(b.oddsA)),
      oddsB: americanToDecimal(Number(b.oddsB)),
      mode: (b.mode as TwoLegMode) || "total",
      amount: Number(b.amount),
      increment: 0.01,
    });
    sendJson(res, 200, { ok: true, result });
  } catch (e) {
    sendJson(res, 400, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

/** POST /api/arb/find — scan the feed for the best hedge for a side you hold. */
async function handleArbFind(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  try {
    const b = (await readJsonBody(req)) as { yourOdds?: number; totalStake?: number; demo?: boolean; sport?: string; topN?: number };
    const yourOdds = americanToDecimal(Number(b.yourOdds));
    const sport = b.sport || "upcoming";
    const sel = applyExtraBooks(resolveBooks("ontario"));
    let events: GameEvent[];
    if (b.demo) {
      events = SAMPLE_EVENTS;
    } else {
      const apiKey = process.env.ODDS_API_KEY;
      if (!apiKey || apiKey === "your-odds-api-key-here") {
        sendJson(res, 200, { ok: false, needKey: true, error: "No ODDS_API_KEY configured. Use Demo mode, or add a key and restart." });
        return;
      }
      ({ events } = await cachedFetchOdds({ apiKey, sport, regions: "us", markets: "h2h,totals,spreads", bookmakers: sel.requestBooks }));
    }
    const filtered = filterEventsToBooks(events, sel.allowedKeys);
    const results = findHedges(filtered, { yourOdds, totalStake: Number(b.totalStake), topN: b.topN ?? 15 });
    sendJson(res, 200, { ok: true, mode: b.demo ? "demo" : "live", count: results.length, results });
  } catch (e) {
    sendJson(res, 400, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

/** POST /api/promo/find — scan live/demo odds for the best bets to use a promo on. */
async function handlePromoFind(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  try {
    const body = (await readJsonBody(req)) as {
      promo?: PromoCalcInput;
      promoBookKey?: string;
      manualBackOdds?: number; // American; for promo apps not in the feed (Caesars, bet365, …)
      promoBookTitle?: string;
      demo?: boolean;
      sport?: string;
      markets?: string;
      topN?: number;
    };
    const manual = body.manualBackOdds !== undefined && body.manualBackOdds !== null;
    // No key, no manual odds, but a named no-feed app → estimate from the market.
    const estimate = !body.promoBookKey && !manual && !!body.promoBookTitle;
    if (!body.promo || (!body.promoBookKey && !manual && !estimate)) {
      sendJson(res, 400, { ok: false, error: "Missing promo or promo app." });
      return;
    }
    const sport = body.sport || "upcoming";
    const markets = body.markets || "h2h,totals,spreads";
    const sel = applyExtraBooks(resolveBooks("ontario"));

    let events: GameEvent[];
    if (body.demo) {
      events = SAMPLE_EVENTS;
    } else {
      const apiKey = process.env.ODDS_API_KEY;
      if (!apiKey || apiKey === "your-odds-api-key-here") {
        sendJson(res, 200, { ok: false, needKey: true, error: "No ODDS_API_KEY configured. Use Demo mode, or add a key and restart." });
        return;
      }
      ({ events } = await cachedFetchOdds({ apiKey, sport, regions: "us", markets, bookmakers: sel.requestBooks }));
    }
    const filtered = filterEventsToBooks(events, sel.allowedKeys);
    const results = findBestPromoBets(filtered, body.promo, {
      promoBookKey: body.promoBookKey ?? "",
      manualBackOdds: manual ? americanToDecimal(Number(body.manualBackOdds)) : undefined,
      promoBookTitle: body.promoBookTitle,
      estimate,
      topN: body.topN ?? 20,
      stakeIncrement: 0.01,
    });
    sendJson(res, 200, { ok: true, mode: body.demo ? "demo" : "live", estimated: estimate, count: results.length, results });
  } catch (e) {
    sendJson(res, 400, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);

  // Health check for host platforms — always open, no auth.
  if (url.pathname === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
    return;
  }

  // Password gate (when DASHBOARD_PASSWORD is set).
  if (!isAuthorized(req)) {
    res.writeHead(401, {
      "www-authenticate": 'Basic realm="Arb Scanner", charset="UTF-8"',
      "content-type": "text/plain",
    });
    res.end("Authentication required.");
    return;
  }

  if (url.pathname === "/api/scan") {
    void handleScan(url, res);
    return;
  }
  if (url.pathname === "/api/sports") {
    void handleSports(res);
    return;
  }
  if (url.pathname === "/api/meta") {
    const hasKey = Boolean(process.env.ODDS_API_KEY && process.env.ODDS_API_KEY !== "your-odds-api-key-here");
    sendJson(res, 200, { hasKey, ontario: ONTARIO_BOOKMAKERS, brands: ONTARIO_BRAND_NAMES, noFeedBrands: ONTARIO_BRANDS_NO_FEED });
    return;
  }
  if (url.pathname === "/api/promo/calc") {
    void handlePromoCalc(req, res);
    return;
  }
  if (url.pathname === "/api/promo/find") {
    void handlePromoFind(req, res);
    return;
  }
  if (url.pathname === "/api/arb/calc") {
    void handleArbCalc(req, res);
    return;
  }
  if (url.pathname === "/api/arb/find") {
    void handleArbFind(req, res);
    return;
  }
  if (url.pathname === "/api/promos") {
    void handlePromos(req, res, url);
    return;
  }
  if (url.pathname.startsWith("/api/bankroll")) {
    void handleBankroll(req, res, url);
    return;
  }
  void serveStatic(res, url.pathname);
});

/** Non-internal IPv4 addresses, so you can open the dashboard from your phone. */
function lanAddresses(): string[] {
  const out: string[] = [];
  for (const iface of Object.values(os.networkInterfaces())) {
    for (const net of iface ?? []) {
      if (net.family === "IPv4" && !net.internal) out.push(net.address);
    }
  }
  return out;
}

// Bind to 0.0.0.0 so other devices on the same Wi-Fi (e.g. your phone) can reach it.
server.listen(PORT, "0.0.0.0", () => {
  let msg = `\n  Arb dashboard running:\n    On this computer →  http://localhost:${PORT}\n`;
  const lan = lanAddresses();
  if (lan.length > 0) {
    msg += `    On your phone (same Wi-Fi) →  http://${lan[0]}:${PORT}\n`;
    for (const ip of lan.slice(1)) msg += `                                  http://${ip}:${PORT}\n`;
  }
  msg += AUTH_ENABLED
    ? `  Password protection: ON (user "${AUTH_USER}")\n`
    : `  Password protection: OFF — set DASHBOARD_PASSWORD before exposing publicly.\n`;
  msg += `  (press Ctrl+C to stop)\n\n`;
  process.stdout.write(msg);
});
