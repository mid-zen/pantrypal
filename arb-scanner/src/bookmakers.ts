/**
 * Ontario bookmaker allowlist.
 *
 * The scanner will ONLY consider odds from books on this list, so it never
 * suggests a bet at a sportsbook that isn't legal/licensed for Ontario players.
 * Anything not listed here — including offshore books (Bovada, BetOnline,
 * MyBookie, etc.) which are NOT licensed in Ontario — is dropped.
 *
 * IMPORTANT — keep this in sync with reality:
 *   • Source of truth for who is licensed: iGaming Ontario's official registry
 *     https://igamingontario.ca/en/player/regulated-igaming-market
 *   • `key` must match The Odds API's bookmaker key exactly, or that book's
 *     prices won't be fetched. See https://the-odds-api.com (bookmaker list).
 *
 * NOTE ON PRICES: The Odds API has no dedicated Ontario region; for these brands
 * it serves their US/UK feed. The brand is Ontario-licensed, but the exact line
 * can differ from the operator's Ontario (.ca) app — always confirm in-app
 * before staking.
 *
 * To add a book: confirm it's on the iGO registry AND find its Odds API key,
 * then add a line below. To exclude one, delete its line.
 */

import type { GameEvent } from "./types.js";

export interface Bookmaker {
  /** The Odds API bookmaker key. */
  key: string;
  /** Display name. */
  title: string;
  /** The Odds API region this key lives in. Cost = markets × distinct regions. */
  region: "us" | "us2" | "uk" | "eu";
}

/**
 * Confirmed: Ontario-licensed brands that The Odds API also covers.
 * Verified 2026-07-02 against BOTH the iGO registry and The Odds API's
 * published bookmaker keys. The Odds API region each key lives in is noted —
 * quota cost per request scales with the number of distinct regions used.
 */
export const ONTARIO_BOOKMAKERS: Bookmaker[] = [
  // region: us
  { key: "fanduel", title: "FanDuel", region: "us" },
  { key: "draftkings", title: "DraftKings", region: "us" },
  { key: "betmgm", title: "BetMGM", region: "us" },
  { key: "betrivers", title: "BetRivers", region: "us" },
  { key: "williamhill_us", title: "Caesars", region: "us" }, // Caesars' real Odds API key; feed live again (verified 2027-01-01)
  // region: us2
  { key: "ballybet", title: "Bally Bet", region: "us2" },
  { key: "espnbet", title: "theScore Bet", region: "us2" }, // Penn's brand; The Odds API key kept its old espnbet name
  { key: "hardrockbet", title: "Hard Rock Bet", region: "us2" }, // iGO-licensed; live (verified 2027-01-01)
  // region: uk
  { key: "leovegas", title: "LeoVegas", region: "uk" },
  { key: "betvictor", title: "BetVictor", region: "uk" },
  { key: "sport888", title: "888sport", region: "uk" },
  { key: "betway", title: "Betway", region: "uk" },
  // region: eu
  { key: "pinnacle", title: "Pinnacle", region: "eu" }, // yes, Pinnacle is iGO-registered (pinnacle.ca) — not offshore for Ontario players
];

/**
 * The North-American subset (us + us2 regions). Using only these books keeps the
 * live-scan cost low: The Odds API charges markets × distinct-regions per request,
 * so scanning all four regions (adding uk/eu) costs 2× these. This is the default
 * live scope; the uk/eu books (Pinnacle, LeoVegas, …) are an opt-in "all regions".
 */
export const ONTARIO_NA_BOOKMAKERS: Bookmaker[] = ONTARIO_BOOKMAKERS.filter(
  (b) => b.region === "us" || b.region === "us2",
);

/*
 * Ontario-licensed but NOT available on The Odds API (verified 2027-01-01 with a
 * live key across us/us2/uk/eu/au regions):
 *   • bet365 — not returned at all (even its old Australian feed is gone).
 *   • Sports Interaction, Bet99, Betinia — Canadian books; no Odds API key.
 *   • PointsBet Canada — only the Australian feed (pointsbetau) exists.
 *   • NorthStar Bets, Proline+, Rivalry, … — no key.
 * Caesars used to be here (its feed was dead on 2026-07-02) but is LIVE again
 * under key williamhill_us, so it moved up to ONTARIO_BOOKMAKERS.
 * Do NOT invent keys like "bet365" or "caesars": if the key doesn't exist the API
 * silently returns nothing. Re-check anytime with `npm run books`.
 *
 * These brands still matter for the PROMO CALCULATOR, where you enter odds by
 * hand and the book is only a label — so they live in ONTARIO_BRAND_NAMES below.
 */

/**
 * Ontario-licensed brands that The Odds API can't scan live (no usable key), so
 * they're absent from ONTARIO_BOOKMAKERS. They're still fully usable in the
 * promo calculator (manual odds entry). Names only — never use as Odds API keys.
 */
export const ONTARIO_BRANDS_NO_FEED: string[] = [
  "bet365",
  "Sports Interaction",
  "Bet99",
  "Betinia",
];

/**
 * All Ontario-licensed brand NAMES (scannable + manual-only), for the promo
 * calculator's book pickers and any display list. Superset of ONTARIO_BOOKMAKERS.
 */
export const ONTARIO_BRAND_NAMES: string[] = [
  ...ONTARIO_BOOKMAKERS.map((b) => b.title),
  ...ONTARIO_BRANDS_NO_FEED,
];

export const ONTARIO_BOOKMAKER_KEYS: string[] = ONTARIO_BOOKMAKERS.map((b) => b.key);

const ONTARIO_KEY_SET = new Set(ONTARIO_BOOKMAKER_KEYS);

export function isOntarioBook(key: string): boolean {
  return ONTARIO_KEY_SET.has(key);
}

/** Comma-separated keys, for The Odds API `bookmakers` query parameter. */
export function ontarioBookmakersParam(): string {
  return ONTARIO_BOOKMAKER_KEYS.join(",");
}

export interface BookSelection {
  /** Client-side filter set; null means "allow all books". */
  allowedKeys: Set<string> | null;
  /** Value for The Odds API `bookmakers` param; undefined means use regions. */
  requestBooks?: string;
  /** Display titles of the selected books, or null for "all". */
  titles: string[] | null;
  label: string;
}

/**
 * Turn a `--books` value ("ontario" | "all" | "key1,key2") into a concrete
 * selection used by both the CLI and the web server.
 */
export function resolveBooks(mode: string): BookSelection {
  const m = (mode || "ontario").trim().toLowerCase();
  if (m === "all") {
    return {
      allowedKeys: null,
      requestBooks: undefined,
      titles: null,
      label: "All books (NOT Ontario-filtered)",
    };
  }
  if (m === "ontario") {
    return {
      allowedKeys: new Set(ONTARIO_BOOKMAKER_KEYS),
      requestBooks: ontarioBookmakersParam(),
      titles: ONTARIO_BOOKMAKERS.map((b) => b.title),
      label: "Ontario-licensed books (all regions)",
    };
  }
  if (m === "ontario-na" || m === "ontario_na") {
    const na = ONTARIO_NA_BOOKMAKERS;
    return {
      allowedKeys: new Set(na.map((b) => b.key)),
      requestBooks: na.map((b) => b.key).join(","),
      titles: na.map((b) => b.title),
      label: "Ontario books (North America — cheaper)",
    };
  }
  const keys = m.split(",").map((s) => s.trim()).filter(Boolean);
  return {
    allowedKeys: new Set(keys),
    requestBooks: keys.join(","),
    titles: keys,
    label: "Custom book set",
  };
}

/**
 * Drop every book whose key isn't in `allowed` (a Set of Odds API keys).
 * Pass `null` to disable filtering (allow all books). This is the safety net
 * that guarantees no non-Ontario book ever reaches the arbitrage math.
 */
export function filterEventsToBooks(
  events: GameEvent[],
  allowed: Set<string> | null,
): GameEvent[] {
  if (allowed === null) return events;
  return events.map((e) => ({
    ...e,
    books: e.books.filter((b) => allowed.has(b.bookmakerKey)),
  }));
}
