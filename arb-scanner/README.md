# Arb Scanner

A standalone command-line tool that scans live sportsbook odds and finds
**arbitrage opportunities** — bets where you stake *both* sides of a game across
different books and lock in a profit no matter who wins.

It is a self-contained project (its own `package.json`, no dependency on
anything else in this repo).

> 👉 **Picking up this project?** Read **[HANDOFF.md](./HANDOFF.md)** first — it
> covers current state, how to verify, key decisions/caveats, and next steps.

## What this actually is

This is **arbitrage betting** (a.k.a. "arbing" / "sure betting"), not an exploit
or a hack of any app. The edge is pure math:

- Every sportsbook bakes a margin ("the vig") into its odds, so on a single book
  the two sides of a game add up to *more* than 100% implied probability — the
  house edge.
- Different books price the same game differently. Occasionally the **best**
  price on side A at one book and the **best** price on side B at another book
  add up to *less* than 100%.
- When that happens, you split your stake between the two books so that **every
  outcome pays back more than your total stake**.

```
S = Σ (1 / bestDecimalOdds_i)      # sum of implied probabilities
arbitrage exists  ⇔  S < 1
return on stake   =  (1 / S) − 1
stake on side i   =  totalStake × (1 / oddsᵢ) / S
```

## Read this before you bet

- **Legal, but not welcomed.** Arbitrage is legal in regulated markets, but
  sportsbooks dislike it. They routinely **limit stakes or close accounts** of
  customers they flag as arbers. That's a terms-of-service consequence, not a
  legal one.
- **Margins are thin and fleeting.** Real arbs are typically **0.5%–4%** and
  last seconds to minutes before lines move. The tool reports the edge so you
  can judge whether it's worth it.
- **You need capital in multiple books.** You must already have funded accounts
  at each book to place both legs in time.
- **Verify before you stake.** Always re-check the live price in each app — odds
  shift between the API snapshot and your bet.
- This tool does not place bets and is **not financial advice**. Check the laws
  in your jurisdiction.

## Quick start (no API key needed)

```bash
cd arb-scanner
npm install
npm run demo
```

The demo runs on bundled sample data and prints two example arbs with exact
stake splits.

## Web dashboard

A simple, readable webpage that shows opportunities as cards (edge %, the exact
bets to place, guaranteed profit, plain-English summary).

**Easiest (macOS):** double-click **`start-mac.command`** in the `arb-scanner`
folder. It installs dependencies on first run, starts the server, and opens the
dashboard in your browser. Close it with Control+C (or just close the window).
Tip: right-click → Open the first time, and you can drag it to your Dock for a
one-click shortcut.

**Or from the terminal:**

```bash
npm run web        # then open http://localhost:3000 in your browser
```

- Starts in **Demo** mode so you can see it instantly with no key. Flip the
  toggle to **Live** once you've added an `ODDS_API_KEY` (see below).
- Controls for sport, stake, minimum edge, and Ontario-only vs all books.
- Optional **auto-refresh** (30s–5m) so the list updates itself.
- **Show pulled odds** reveals every price the scan saw, game by game and book
  by book, with the best price per outcome highlighted — the raw data behind
  the arb math, handy for eyeballing near-misses.
- **Cash-out helper**: if a book offers to cash out one leg mid-game, enter the
  offer and it computes exactly what taking it locks in vs holding. The honest
  math: an offer only *guarantees* more than holding when it exceeds your
  smaller leg payout — cash-out prices include the book's margin, so that's
  rare. Below that number it's a gamble, and the helper says so. Each arb card
  has a button that prefills the helper with its legs. (Cash-out offers exist
  only inside each betting app; no data feed carries them.)
- Change the port with `PORT=8080 npm run web`.

**Open it on your phone (same Wi-Fi):** the server binds to your whole network
and prints a phone URL on startup, e.g.:

```
On this computer →  http://localhost:3000
On your phone (same Wi-Fi) →  http://192.168.1.42:3000
```

Type that second URL into your phone's browser (the computer must stay running,
and both devices on the same Wi-Fi). The page is mobile-responsive. If it won't
load, your computer's firewall is likely blocking the port — allow it, or see
"From anywhere" below.

**From anywhere (off your Wi-Fi):** see **[DEPLOY.md](./DEPLOY.md)** for
copy-paste steps — an instant Cloudflared tunnel (`npm run tunnel`), always-on
hosting on Fly.io/Render, or Docker on your own server.

> 🔒 When hosting publicly, set `DASHBOARD_PASSWORD` to lock the dashboard behind
> a login, and put `ODDS_API_KEY` in the host's secrets. See DEPLOY.md.

It calls the same engine as the CLI via a small JSON API (`GET /api/scan`), so
the numbers match exactly.

> The sport dropdowns are populated from the Odds API's **in-season sport list**
> (a free call that doesn't cost credits), so they show what's actually available
> right now — grouped by category. Without a key they show a built-in fallback
> list (NFL, NCAAF, CFL, NBA, WNBA, NCAAB, MLB, NHL, several soccer leagues,
> MMA/UFC, boxing, AFL, NRL, …).

## Live scanning

1. Get a free API key (500 requests/month) at <https://the-odds-api.com>.
   The Odds API is a legal aggregator that serves live odds from ~40 US books —
   the right way to get data without scraping the apps.
2. Configure your key:
   ```bash
   cp .env.example .env
   # edit .env and set ODDS_API_KEY
   ```
3. Scan:
   ```bash
   npm run scan -- --list                 # see available sports
   npm run scan -- --sport basketball_nba
   npm run scan -- --sport upcoming --stake 2000 --min-margin 1
   ```

> **Credit cost / "out of credits":** The Odds API charges **markets × regions**
> per request. The default Ontario set spans 4 regions (us/us2/uk/eu) × 3 markets
> ≈ **12 credits per scan**, so the free 500/month is ~40 scans. If you hit "out
> of credits", the key is fine — the monthly quota is just used up (it resets on
> the 1st, or upgrade your plan). To use fewer credits, pick **Ontario — N.
> American (cheaper)** in the Books dropdown (`--books ontario-na`, ~2 regions)
> and/or fewer markets. The status line shows your remaining credits after each
> live scan.

## Options

| Flag | Default | Meaning |
|------|---------|---------|
| `--sport <key>` | `upcoming` | Sport key, e.g. `basketball_nba`, `americanfootball_nfl`. `upcoming` = next games across sports |
| `--regions <r>` | `us` | Comma list: `us,us2,uk,eu,au` |
| `--markets <m>` | `h2h,spreads,totals` | Which markets to scan |
| `--books <set>` | `ontario` | `ontario` = all Ontario-licensed books; `ontario-na` = Ontario North-American books only (cheaper — fewer Odds API regions); `all` = every book in `--regions`; or a custom comma list of Odds API keys |
| `--stake <amount>` | `1000` | Total stake split across the legs of each arb |
| `--min-margin <pct>` | `0.5` | Minimum return % to report |
| `--increment <amount>` | `1` | Round real stakes to this increment |
| `--include-live` | off | Also scan games that already started (risky: in-play lines move/suspend too fast to place two legs) |
| `--max-staleness <min>` | `15` | Ignore any price the book hasn't refreshed in this many minutes (`0` = off) |
| `--demo` | — | Use offline sample data |
| `--list` | — | List sports the API has odds for |
| `--watch` | — | Re-scan on a loop and push alerts for new arbs |
| `--interval <seconds>` | `180` | Seconds between scans (watch mode) |
| `--cooldown <minutes>` | `30` | Don't re-alert the same arb within this window |
| `--max-cycles <n>` | `0` | Stop after n scans (`0` = run forever) |
| `--dry-run` | — | Print alerts to the console instead of (only) sending |

## Ontario-licensed books only (default)

By default the scanner **only considers sportsbooks licensed for Ontario
players** and ignores everything else — including offshore books (Bovada,
BetOnline, Pinnacle, …) that are **not legal in Ontario**. So every bet it
suggests is one you can actually place at a regulated Ontario book.

The current default allowlist (`src/bookmakers.ts`), each verified (2026-07-02)
against the iGO registry, The Odds API's published bookmaker keys, **and a live
scan confirming the book actually returns odds**:

> **FanDuel, DraftKings, BetMGM, BetRivers, Bally Bet, theScore Bet,
> LeoVegas, BetVictor, 888sport, Betway, Pinnacle**

The filter is applied twice for safety: the live request asks The Odds API for
*only* these books, and the results are re-filtered locally before any math runs.

> ⚠️ **bet365, Bet99, Sports Interaction & Betinia aren't in the feed.** A live
> check (2027-01-01, `npm run books`) across all regions found no Odds API key
> for them, so arbs with a leg at those books are invisible to the scanner — but
> you can still use them in the **Promo calculator** by typing their odds.
> **Caesars IS live** again (key `williamhill_us`) and is scanned normally.

**Keeping the list correct:**

- The authoritative list of who's licensed is iGaming Ontario's official
  registry: <https://igamingontario.ca/en/player/regulated-igaming-market>.
- To add a book, confirm it's on that registry **and** confirm its *exact*
  Odds API bookmaker key — run **`npm run books`** (lists every book your key
  returns). A wrong key fails silently (e.g. Caesars' key is `williamhill_us`;
  a key named `caesars` does not exist).

> ⚠️ **Price caveat:** The Odds API has no dedicated Ontario region. For these
> brands it serves their **US/UK/EU** price feed. The brand is Ontario-licensed,
> but the exact line can differ from that operator's Ontario (`.ca`) app, so
> treat the numbers as a close approximation and **always confirm the live odds
> in the app before you stake**.

> 💰 **Quota note:** the allowlist spans four Odds API regions (us, us2, uk,
> eu), and each live request costs roughly *regions × markets* credits — about
> 12 credits per scan with all three markets. The free tier (500/month) supports
> ~40 full scans; trim `--markets` or self-host with a paid key if you scan a lot.
> The web dashboard caches live responses (`CACHE_TTL_SEC`, default 60s) so
> auto-refresh and multiple viewers share one request.

Override the filter when you need to:

```bash
npm run scan -- --sport basketball_nba                 # Ontario books (default)
npm run scan -- --sport basketball_nba --books bet365,fanduel,betmgm
npm run scan -- --sport basketball_nba --books all --regions us   # NOT Ontario-filtered
```

## Watch mode & notifications

Watch mode re-scans on an interval and only alerts you about **new**
opportunities — a per-arb cooldown stops a long-lived arb from pinging you every
cycle.

```bash
# Live, alert when a new arb appears (channels auto-enabled from env vars):
npm run scan -- --sport basketball_nba --watch --interval 120

# Try the whole pipeline with no key and no real sends:
npm run demo -- --watch --dry-run
```

Channels are turned on simply by setting their env vars in `.env`. Enable either
or both:

| Channel | Env vars | How to get them |
|---------|----------|-----------------|
| **Discord** | `DISCORD_WEBHOOK_URL` | Server Settings → Integrations → Webhooks → New Webhook → Copy URL |
| **Telegram** | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Create a bot with [@BotFather](https://t.me/botfather); message your bot, then read your chat id from `https://api.telegram.org/bot<TOKEN>/getUpdates` |

If no channel is configured (or you pass `--dry-run`), alerts print to the
console so nothing is silently dropped.

> ⚠️ **Quota:** each live scan spends Odds API requests (free tier = 500/month,
> and cost scales with the number of regions × markets). A 120s interval running
> all day will blow through the free tier — widen `--interval` or watch a single
> sport/region to conserve quota.

## Promos & sign-up bonuses (matched betting)

The **Promo & sign-up bonus calculator** turns a bonus into locked-in value by
hedging the opposite outcome at a second Ontario book (2-outcome markets — the
Ontario way, since there's no exchange to lay on).

**The whole flow is:** pick the **promo type**, the **app the promo is at**, a
sport, Demo/Live, and enter the amount — then hit **Calculate**. It scans the
odds feed and returns the games/markets that **maximize your locked-in profit**,
ranked best first. Each result tells you the exact bet to place inside the promo
app and **how much to wager on the opposite side at the best other book**. No odds
typing. Odds are shown in **American** format; stakes are to the **nearest cent**.

| Promo | What you enter |
|-------|----------------|
| **Free / bonus bet (SNR)** | free-bet amount |
| **Risk-free / insurance** | stake, refund amount, refund form (cash vs free bet) |
| **Profit boost** | stake, boost % |
| **Qualifying bet** | stake |

The math is one hedge solver: `hedgeStake = (returnIfYourSideWins − refundValue) / hedgeOdds`,
and the finder tries both sides of every 2-outcome market to pick the best.

> Apps with a live feed (FanDuel, DraftKings, BetMGM, BetRivers, Caesars, Hard
> Rock Bet, + UK/EU books) are scanned automatically. **bet365, Bet99, Sports
> Interaction & Betinia** have no live feed — pick one and just hit Calculate:
> the app **estimates** the best plays using the market's price as a stand-in and
> shows a profit **range** (your real result depends on that app's actual odds).
> Know the exact odds? Type them into "Your odds" (and optionally "Hedge odds")
> for a precise, single answer.

**Tracker:** save any result, mark it *planned → placed → settled*,
and see running totals (locked-in profit, planned profit, cash at risk). Saved
promos live in a JSON file (`data/promos.json`, git-ignored).

> ⚠️ **Persistence:** the tracker file is on local disk. On ephemeral hosting
> (Render/Fly without a volume) it's wiped on restart — set `PROMO_DATA_DIR` to
> a mounted volume to keep history. Locally it just works.

> Not every promo yields a *guaranteed* profit — free bets and boosts do; a
> qualifying bet is a small planned cost; risk-free value depends on the refund
> retention you actually achieve. The tool labels each honestly.

## Manual arb calculator

The **Scanner** tab has a **Manual arb calculator** for doing the math yourself
(American odds):

- **I have both odds:** enter both sides' odds and either a total budget or a
  fixed stake on one side — it returns the exact **stake split**, each side's
  payout, the guaranteed profit (or the locked loss if it isn't an arb), and the
  edge %.
- **Find the other half:** enter just your side's odds + a total stake, pick a
  sport and Demo/Live — it scans the feed for the **best price on the opposite
  outcome** at another Ontario book and gives you the split, ranked by profit.

## Bankroll tracker

The **Bankroll** tab tracks how much money is in each sportsbook app and your
profit/loss — overall and per app.

- **Add an app** with its current (starting) balance.
- **Open (pending) bets:** add a bet with its **stake** and **potential return**.
  The stake shows as **tied up** (reserved from your available balance) with the
  potential winnings, until you mark it **Won** (adds the profit), **Lost**
  (removes the stake), or **Void** (frees the stake back). So an app holding $100
  entirely in a bet reads *Available $0 · tied up $100 · could return $190*.
- Log **Deposit / Withdraw / Bet won / Bet lost / Bonus**, or **Set balance**
  (type what the app shows and it reconciles with an adjustment).
- **Balance** = starting + deposits − withdrawals + wins − losses + bonuses.
- **P/L** = wins − losses + bonuses (deposits/withdrawals are capital, not profit).
- A **KPI row** shows total available, money in open bets, potential return, and
  net P/L at a glance.
- **Reset** wipes an app to $0 (fresh start, with a confirm) for when you've
  emptied it; **✕** deletes an app entirely.

**Promo → bankroll:** marking a promo **settled** in the Promotions tracker opens
an editable "post to bankroll" confirmation — prefilled with an entry per book
(you edit which app, amount, and win/loss to match what actually happened), with
a live net vs. the locked profit. Confirm posts the entries (auto-creating any
untracked app) and marks the promo settled.

Data lives in `data/bankroll.json` (git-ignored). Same persistence caveat as the
promo tracker — set `PROMO_DATA_DIR` to a mounted volume on ephemeral hosts.

## How it works (code map)

| File | Responsibility |
|------|----------------|
| `src/odds.ts` | American ↔ decimal conversion, implied probability |
| `src/arbitrage.ts` | Best-price selection per outcome, arb detection, stake allocation |
| `src/oddsApi.ts` | The Odds API client + normalization |
| `src/bookmakers.ts` | Ontario-licensed book allowlist + filter |
| `src/sampleData.ts` | Offline demo fixtures |
| `src/format.ts` | Terminal output |
| `src/notify.ts` | Pluggable alert notifiers (Discord, Telegram, console) |
| `src/watch.ts` | Watch loop with new-arb dedup + cooldown |
| `src/server.ts` | Web dashboard server + `/api/scan`, `/api/promo*` JSON APIs |
| `src/promos.ts` | Matched-betting math (hedge solver + per-promo calculators) |
| `src/promoFinder.ts` | Scans live odds for the best bets to use a promo on |
| `src/arbCalc.ts` | Two-leg stake-split / hedge math (manual calculator) |
| `src/arbFinder.ts` | Scans the feed for the best "other half" of a bet |
| `src/promoStore.ts` | JSON-file store for the promo tracker |
| `src/bankroll.ts` | Bankroll math (per-app balance + P/L, totals) |
| `src/bankrollStore.ts` | JSON-file store for apps/transactions |
| `public/` | Dashboard frontend — Scanner / Promotions / Bankroll tabs (no build step) |
| `src/index.ts` | CLI entry / argument parsing |

Markets handled:

- **Moneyline (`h2h`)** — 2-way and 3-way. Soccer *requires* the Draw leg: a
  two-leg soccer "arb" loses both bets on a draw, so it's never reported.
- **Totals** — Over/Under matched at the exact same line.
- **Spreads** — the two teams matched on mirrored lines by **signed** value
  (home at L with away at −L). Matching by absolute value would sometimes pair
  both teams on the same side of the spread when books disagree on the
  favorite — two bets that can both lose.

Built-in safety checks (all on by default):

- **Started games are skipped** — in-play lines move and suspend too fast to
  reliably place two legs (`--include-live` to override).
- **Stale prices are dropped** — a quote the book hasn't refreshed in 15+
  minutes is the classic fake-arb trap (`--max-staleness` to tune).
- **Rounding can't fake a profit** — if rounding stakes to your increment makes
  the worst-case outcome a loss, the opportunity is discarded, not shown.
- **Warnings on anything fishy** — edges over 10% (almost always a stale or
  wrong price), both legs at one book, or a price several minutes old all get
  an explicit warning in the CLI, dashboard, and alerts.

## Tests

```bash
npm test
```

Covers odds conversions, arb detection, payout equalization, the no-arb case,
and the margin filter.

## Roadmap ideas

- **Middling** detection (different lines on totals/spreads that can both win).
- Account for **stake limits** per book in the allocation.
- More alert channels (Slack, email/SMTP) — the notifier layer is pluggable.
- Persist found arbs to disk/DB for history and edge tracking over time.
- Add player-prop markets and more regions.
