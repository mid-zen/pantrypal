/**
 * Bookmaker diagnostic — lists every sportsbook The Odds API returns for your
 * key, so you can see which books you can actually pull odds for (and their exact
 * keys, to add to the Ontario allowlist or EXTRA_SCANNABLE_BOOKS).
 *
 *   npm run books                 # scans "upcoming" across all regions
 *   npm run books -- icehockey_nhl
 *   npm run books -- upcoming us,us2,uk,eu,au
 *
 * Cost: 1 market × N regions credits (default 5). Cheap.
 */
import { loadEnv } from "./config.js";

const BASE = "https://api.the-odds-api.com/v4";

/** Brands to check for, with the substrings that identify them in a key/title. */
const WANTED: { label: string; match: string[] }[] = [
  { label: "Caesars", match: ["caesars", "williamhill", "william hill"] },
  { label: "bet365", match: ["bet365"] },
  { label: "Sports Interaction", match: ["sportsinteraction", "sports interaction", "interaction"] },
  { label: "Bet99", match: ["bet99"] },
  { label: "Betinia", match: ["betinia"] },
];

async function main(): Promise<void> {
  loadEnv();
  const key = process.env.ODDS_API_KEY;
  if (!key || key === "your-odds-api-key-here") {
    console.error("Set ODDS_API_KEY in arb-scanner/.env first.");
    process.exit(1);
  }
  const sport = process.argv[2] || "upcoming";
  const regions = process.argv[3] || "us,us2,uk,eu,au";

  const url = new URL(`${BASE}/sports/${sport}/odds`);
  url.searchParams.set("apiKey", key);
  url.searchParams.set("regions", regions);
  url.searchParams.set("markets", "h2h");
  url.searchParams.set("oddsFormat", "decimal");

  const res = await fetch(url);
  const remaining = res.headers.get("x-requests-remaining");
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error(`\nOdds API ${res.status} ${res.statusText}: ${body.slice(0, 300)}\n`);
    process.exit(1);
  }
  const events = (await res.json()) as { bookmakers?: { key: string; title: string }[] }[];

  // Collect every distinct bookmaker seen.
  const books = new Map<string, { title: string; games: number }>();
  for (const e of events) {
    for (const b of e.bookmakers ?? []) {
      const cur = books.get(b.key) ?? { title: b.title, games: 0 };
      cur.games++;
      books.set(b.key, cur);
    }
  }
  const sorted = [...books.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  console.log(`\nSport="${sport}"  regions="${regions}"  —  ${events.length} games, ${sorted.length} books.  Credits left: ${remaining ?? "?"}\n`);
  console.log("ALL BOOKS RETURNED (key → title, games):");
  for (const [k, v] of sorted) console.log(`  ${k.padEnd(26)} ${v.title}  (${v.games})`);

  console.log("\nBOOKS YOU ASKED ABOUT:");
  for (const w of WANTED) {
    const hit = sorted.find(([k, v]) => {
      const hay = `${k} ${v.title}`.toLowerCase();
      return w.match.some((m) => hay.includes(m));
    });
    if (hit) console.log(`  ✓ ${w.label.padEnd(20)} FOUND  →  key "${hit[0]}"  (title: ${hit[1].title})`);
    else console.log(`  ✗ ${w.label.padEnd(20)} not returned for this sport/regions`);
  }
  console.log("\nTip: if a book shows for one sport but not another, re-run with that sport,");
  console.log("e.g.  npm run books -- icehockey_nhl\n");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
