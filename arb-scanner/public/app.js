"use strict";

// --- tiny helpers --------------------------------------------------------
const $ = (id) => document.getElementById(id);
const money = (n) => "$" + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moneyShort = (n) => "$" + Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 });

/** Build a DOM element safely (text only, no HTML injection). */
function el(tag, opts = {}, children = []) {
  const node = document.createElement(tag);
  if (opts.class) node.className = opts.class;
  if (opts.text != null) node.textContent = opts.text;
  for (const [k, v] of Object.entries(opts.attrs || {})) node.setAttribute(k, v);
  for (const c of children) if (c) node.appendChild(c);
  return node;
}

// Decimal <-> American odds. American is the display/entry format across the app.
const Odds = {
  toAmerican(d) { if (!(d > 1)) return null; return d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)); },
  fmt(d) { const a = this.toAmerican(d); return a == null ? "—" : (a > 0 ? "+" + a : "" + a); },
  fromAmerican(a) { a = Number(a); if (!a) return NaN; return a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a); },
};
window.Odds = Odds;

// --- sports dropdowns (populated from the Odds API's in-season list) --------
const SPORTS_FALLBACK = [
  { key: "americanfootball_nfl", title: "NFL", group: "American Football" },
  { key: "basketball_nba", title: "NBA", group: "Basketball" },
  { key: "baseball_mlb", title: "MLB", group: "Baseball" },
  { key: "icehockey_nhl", title: "NHL", group: "Ice Hockey" },
  { key: "soccer_epl", title: "EPL", group: "Soccer" },
  { key: "mma_mixed_martial_arts", title: "MMA / UFC", group: "Combat" },
];

/** Fill a <select> with "Upcoming (all)" + grouped sports, keeping its value. */
function fillSports(sel, sports) {
  if (!sel) return;
  const prev = sel.value;
  const groups = {};
  for (const s of sports) (groups[s.group || "Other"] ||= []).push(s);
  const nodes = [el("option", { text: "Upcoming (all)", attrs: { value: "upcoming" } })];
  for (const [g, items] of Object.entries(groups)) {
    const og = el("optgroup", { attrs: { label: g } });
    for (const s of items) og.appendChild(el("option", { text: s.title, attrs: { value: s.key } }));
    nodes.push(og);
  }
  sel.replaceChildren(...nodes);
  if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
}

async function loadSports() {
  let sports = SPORTS_FALLBACK;
  try {
    const data = await (await fetch("/api/sports")).json();
    if (data && Array.isArray(data.sports) && data.sports.length) sports = data.sports;
  } catch { /* use fallback */ }
  for (const id of ["sport", "cfSport", "pFindSport"]) fillSports($(id), sports);
}

// --- state ---------------------------------------------------------------
let mode = "demo";
let timer = null;

// --- mode toggle ---------------------------------------------------------
$("modeToggle").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-mode]");
  if (!btn) return;
  mode = btn.dataset.mode;
  for (const b of $("modeToggle").children) b.classList.toggle("active", b === btn);
  scan();
});

$("scanBtn").addEventListener("click", scan);

$("autoRefresh").addEventListener("change", setupAutoRefresh);
$("interval").addEventListener("change", setupAutoRefresh);

function setupAutoRefresh() {
  if (timer) { clearInterval(timer); timer = null; }
  if ($("autoRefresh").checked) {
    const secs = Number($("interval").value) || 60;
    timer = setInterval(scan, secs * 1000);
  }
}

// --- scan ----------------------------------------------------------------
async function scan() {
  const params = new URLSearchParams({
    demo: mode === "demo" ? "1" : "0",
    sport: $("sport").value,
    stake: $("stake").value || "1000",
    minMargin: $("minMargin").value || "0",
    books: $("books").value,
    includeOdds: $("showOdds").checked ? "1" : "0",
  });

  $("scanBtn").disabled = true;
  setStatus([el("span", { class: "spinner" }), el("span", { text: " Scanning…" })], false);

  const t0 = Date.now();
  try {
    const res = await fetch("/api/scan?" + params.toString());
    const data = await res.json();
    // Demo scans answer instantly and often with identical results; hold the
    // spinner briefly so the click visibly did something.
    await new Promise((r) => setTimeout(r, Math.max(0, 400 - (Date.now() - t0))));
    if (!data.ok) { renderError(data.error, data.quota); return; }
    render(data);
  } catch (err) {
    renderError("Could not reach the server. Is `npm run web` still running? (" + err.message + ")");
  } finally {
    $("scanBtn").disabled = false;
  }
}

function setStatus(children, isError) {
  const s = $("status");
  s.className = "status" + (isError ? " error" : "");
  s.replaceChildren(...children);
}

function renderError(msg, quota) {
  setStatus([el("span", { text: "⚠︎ " + msg })], true);
  const title = quota ? "Out of monthly API credits" : "Couldn’t scan";
  const kids = [el("div", { class: "big", text: title }), el("div", { text: msg })];
  if (quota) {
    const btn = el("button", { class: "co-prefill", text: "Switch to Demo mode", attrs: { type: "button" } });
    btn.addEventListener("click", () => {
      mode = "demo";
      for (const b of $("modeToggle").children) b.classList.toggle("active", b.dataset.mode === "demo");
      scan();
    });
    kids.push(el("div", { attrs: { style: "margin-top:10px" } }, [btn]));
  }
  $("results").replaceChildren(el("div", { class: "empty" }, kids));
}

// --- render --------------------------------------------------------------
function render(data) {
  // Status line with book chips.
  const time = new Date(data.generatedAt).toLocaleTimeString();
  const modeLabel = data.mode === "demo" ? "SAMPLE DATA (built-in example games, not real odds)" : "LIVE";
  let head = `${modeLabel} · ${data.count} ${data.count === 1 ? "opportunity" : "opportunities"} · ${data.gamesScanned} games · ${time}`;
  if (data.cached) head += " · cached";
  if (data.quotaRemaining != null) head += ` · API quota left: ${data.quotaRemaining}`;
  const bits = [el("span", { text: head + "  " })];
  if (data.books) {
    bits.push(el("span", { text: data.booksLabel + ": " }));
    for (const b of data.books) bits.push(el("span", { class: "chip", text: b }));
  } else {
    bits.push(el("span", { class: "chip", text: "ALL BOOKS — not Ontario-filtered" }));
  }
  setStatus(bits, false);

  const results = $("results");
  if (data.count === 0) {
    results.replaceChildren(
      el("div", { class: "empty" }, [
        el("div", { class: "big", text: "No arbitrage right now" }),
        el("div", { text: "That’s normal — true arbs are rare and short-lived. Try Live mode, more sports, or a lower min edge." }),
      ])
    );
  } else {
    results.replaceChildren(...data.opportunities.map((o) => card(o)));
  }
  renderOddsBoard(data.events);
}

// --- odds board (raw prices pulled in the scan) ---------------------------
function renderOddsBoard(events) {
  const board = $("oddsBoard");
  if (!$("showOdds").checked || !events || events.length === 0) {
    board.hidden = true;
    return;
  }
  board.hidden = false;
  $("oddsGames").replaceChildren(...events.map(oddsGame));
}

const MARKET_NAMES = { h2h: "Moneyline", spreads: "Spread", totals: "Total" };

function oddsGame(ev) {
  // Best price per outcome (market + name + line) across books, for highlighting.
  const bestOf = new Map();
  for (const b of ev.books) {
    for (const o of b.outcomes) {
      const k = `${b.marketKey}|${o.name}|${o.point ?? ""}`;
      if (!bestOf.has(k) || o.price > bestOf.get(k)) bestOf.set(k, o.price);
    }
  }

  const rows = ev.books.map((b) => {
    const cells = [
      el("td", { class: "book", text: b.bookmaker }),
      el("td", { text: MARKET_NAMES[b.marketKey] || b.marketKey }),
    ];
    const prices = el("td", { class: "prices" });
    b.outcomes.forEach((o, i) => {
      if (i > 0) prices.appendChild(document.createTextNode("  ·  "));
      const pt = o.point != null ? ` ${o.point > 0 && b.marketKey === "spreads" ? "+" : ""}${o.point}` : "";
      prices.appendChild(document.createTextNode(`${o.name}${pt} `));
      const k = `${b.marketKey}|${o.name}|${o.point ?? ""}`;
      const isBest = o.price === bestOf.get(k);
      prices.appendChild(el(isBest ? "b" : "span", { class: isBest ? "best" : "", text: Odds.fmt(o.price) }));
    });
    cells.push(prices);
    return el("tr", {}, cells);
  });

  const started = new Date(ev.commenceTime) <= new Date();
  return el("details", { class: "odds-game" }, [
    el("summary", {}, [
      el("strong", { text: `${ev.sportTitle}: ${ev.awayTeam} @ ${ev.homeTeam}` }),
      el("span", { class: "meta", text: `  ${started ? "· STARTED (excluded from arb math)" : "· starts " + new Date(ev.commenceTime).toLocaleString()} · ${ev.books.length} book-markets` }),
    ]),
    el("table", { class: "bets" }, [
      el("thead", {}, [el("tr", {}, [el("th", { text: "Book" }), el("th", { text: "Market" }), el("th", { text: "Prices (American)" })])]),
      el("tbody", {}, rows),
    ]),
  ]);
}

// --- cash-out helper -------------------------------------------------------
function cashoutCompute() {
  const sA = Number($("coStakeA").value) || 0;
  const dA = Odds.fromAmerican($("coOddsA").value);
  const sB = Number($("coStakeB").value) || 0;
  const dB = Odds.fromAmerican($("coOddsB").value);
  const offer = Number($("coOffer").value) || 0;
  const which = $("coWhich").value;
  const out = $("coVerdict");

  if (sA <= 0 || sB <= 0 || !(dA > 1) || !(dB > 1)) {
    out.replaceChildren(el("p", { class: "meta", text: "Enter both legs (stake and decimal odds) to see the math." }));
    return;
  }

  const T = sA + sB;
  const payA = sA * dA;
  const payB = sB * dB;
  const holdProfit = Math.min(payA, payB) - T;

  const lines = [
    el("p", {}, [
      el("span", { text: "Hold both legs to the end: " }),
      el("b", { text: money(holdProfit) + (holdProfit >= 0 ? " profit" : " LOSS") }),
      el("span", { text: ` guaranteed (payouts ${money(payA)} / ${money(payB)} on ${money(T)} staked).` }),
    ]),
  ];

  if (offer > 0) {
    // Cash out the chosen leg at `offer`, other leg rides.
    const ridePay = which === "A" ? payB : payA;
    const cashedPay = which === "A" ? payA : payB;
    const ifRideWins = offer + ridePay - T;
    const ifRideLoses = offer - T; // the cashed leg's outcome happens; you gave its payout up
    const worst = Math.min(ifRideWins, ifRideLoses);
    const breakEven = Math.min(payA, payB);

    lines.push(
      el("p", {}, [
        el("span", { text: `Take ${money(offer)} for leg ${which} now: ` }),
        el("b", { text: `${money(ifRideLoses)}` }),
        el("span", { text: ` if leg ${which}'s side ends up winning (you gave up its ${money(cashedPay)} payout), ` }),
        el("b", { text: `${money(ifRideWins)}` }),
        el("span", { text: ` if the other side wins. Worst case ${money(worst)} vs ${money(holdProfit)} holding.` }),
      ]),
      worst > holdProfit
        ? el("p", { class: "co-good", text: `✓ Take it — this offer guarantees more than holding, no matter the result.` })
        : el("p", { class: "co-bad" }, [
            el("span", {
              text:
                `✗ Not a sure upgrade: this is a gamble that pays off only if the other side wins. ` +
                `The offer must exceed ${money(breakEven)} (your smaller payout) to beat holding in every outcome` +
                (offer <= T ? `, and it must exceed ${money(T)} (your total stake) just to rule out an overall loss` : "") +
                `. Cash-out prices include the book's margin, so offers that good are rare.`,
            }),
          ]),
    );
  } else {
    lines.push(
      el("p", { class: "meta", text: "Enter the app's cash-out offer to compare taking it vs holding. Rule of thumb: an offer only beats holding if it exceeds your smaller leg payout." }),
    );
  }
  out.replaceChildren(...lines);
}

for (const id of ["coStakeA", "coOddsA", "coStakeB", "coOddsB", "coOffer", "coWhich"]) {
  $(id).addEventListener("input", cashoutCompute);
}
$("showOdds").addEventListener("change", scan);
cashoutCompute();

function card(o) {
  // Header: matchup + market + edge badge
  const head = el("div", { class: "card-head" }, [
    el("div", {}, [
      el("p", { class: "matchup", text: `${o.sportTitle}: ${o.matchup}` }),
      el("p", { class: "meta", text: `${o.marketLabel} · starts ${new Date(o.commenceTime).toLocaleString()}` }),
    ]),
    el("div", { class: "edge" }, [
      el("div", { class: "pct", text: o.marginPct.toFixed(2) + "%" }),
      el("div", { class: "lbl", text: "edge" }),
    ]),
  ]);

  // Profit highlight
  const profit = el("div", { class: "profit" }, [
    el("span", { text: "Guaranteed profit " }),
    el("b", { text: money(o.worstCaseProfit) }),
    el("span", { text: ` on ${money(o.totalStake)} staked — you win this no matter the result.` }),
  ]);

  // Bets table
  const thead = el("tr", {}, [
    el("th", { text: "Bet" }),
    el("th", { text: "On" }),
    el("th", { text: "At book" }),
    el("th", { text: "Odds" }),
    el("th", { text: "Returns" }),
  ]);
  const rows = o.legs.map((l) =>
    el("tr", {}, [
      el("td", { class: "stake", text: money(l.roundedStake) }),
      el("td", { text: l.outcomeName + (l.point != null ? " " + l.point : "") }),
      el("td", { class: "book", text: l.bookmaker }),
      el("td", { class: "odds", text: Odds.fmt(l.decimal) }),
      el("td", { class: "ret", text: money(l.payout) }),
    ])
  );
  const table = el("table", { class: "bets" }, [el("thead", {}, [thead]), el("tbody", {}, rows)]);

  // Plain-English summary
  const plain = el("p", { class: "plain" }, plainSummary(o));

  // Safety warnings (stale price, too-good-to-be-true edge, …)
  const warns = (o.warnings || []).map((w) => el("p", { class: "warn", text: "⚠ " + w }));

  const extras = [];
  if (o.legs.length === 2) {
    const btn = el("button", { class: "co-prefill", text: "Plan a cash-out with these legs ↓", attrs: { type: "button" } });
    btn.addEventListener("click", () => {
      $("coStakeA").value = o.legs[0].roundedStake;
      $("coOddsA").value = Odds.toAmerican(o.legs[0].decimal);
      $("coStakeB").value = o.legs[1].roundedStake;
      $("coOddsB").value = Odds.toAmerican(o.legs[1].decimal);
      $("coOffer").value = 0;
      cashoutCompute();
      document.querySelector(".cashout").scrollIntoView({ behavior: "smooth" });
    });
    extras.push(btn);
  }

  return el("div", { class: "card" }, [head, profit, table, plain, ...warns, ...extras]);
}

function plainSummary(o) {
  const parts = [document.createTextNode("In plain terms: ")];
  o.legs.forEach((l, i) => {
    parts.push(el("strong", { text: `bet ${moneyShort(l.roundedStake)} on ${l.outcomeName} at ${l.bookmaker}` }));
    if (i < o.legs.length - 1) parts.push(document.createTextNode(o.legs.length > 2 ? ", " : " and "));
  });
  parts.push(document.createTextNode(`. Either way you collect about ${moneyShort(o.legs[0].payout)} back.`));
  return parts;
}

// --- manual arb calculator -------------------------------------------------
let cfMode = "demo";

$("calcMode").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-cmode]");
  if (!btn) return;
  for (const b of $("calcMode").children) b.classList.toggle("active", b === btn);
  $("calcBoth").hidden = btn.dataset.cmode !== "both";
  $("calcFind").hidden = btn.dataset.cmode !== "find";
});

$("cfMode").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-fmode]");
  if (!btn) return;
  cfMode = btn.dataset.fmode;
  for (const b of $("cfMode").children) b.classList.toggle("active", b === btn);
});

$("caCalc").addEventListener("click", async () => {
  const body = {
    oddsA: Number($("caOddsA").value),
    oddsB: Number($("caOddsB").value),
    mode: $("caMode").value,
    amount: Number($("caAmount").value),
  };
  try {
    const data = await (await fetch("/api/arb/calc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    if (!data.ok) { $("caResult").replaceChildren(el("div", { class: "co-bad", text: "✗ " + data.error })); return; }
    renderCalcResult(data.result, body);
  } catch (err) {
    $("caResult").replaceChildren(el("div", { class: "co-bad", text: "Could not reach the server. " + err.message }));
  }
});

function renderCalcResult(r, inp) {
  const pos = r.profit >= 0;
  const oA = Odds.fmt(Odds.fromAmerican(inp.oddsA));
  const oB = Odds.fmt(Odds.fromAmerican(inp.oddsB));
  const table = el("table", { class: "bets" }, [
    el("thead", {}, [el("tr", {}, [el("th", { text: "Bet" }), el("th", { text: "Side" }), el("th", { text: "Odds" }), el("th", { text: "Returns" })])]),
    el("tbody", {}, [
      el("tr", {}, [el("td", { class: "stake", text: money(r.stakeA) }), el("td", { text: "Side A" }), el("td", { class: "odds", text: oA }), el("td", { text: money(r.payoutA) })]),
      el("tr", {}, [el("td", { class: "stake", text: money(r.stakeB) }), el("td", { text: "Side B" }), el("td", { class: "odds", text: oB }), el("td", { text: money(r.payoutB) })]),
    ]),
  ]);
  const verdict = el("div", { class: pos ? "co-good" : "co-bad" }, [
    el("b", { text: pos ? `Profit ${money(r.profit)} guaranteed either way` : `Locks a ${money(-r.profit)} loss either way` }),
    el("span", { text: `  ·  total staked ${money(r.totalStake)}  ·  edge ${r.edgePct.toFixed(2)}%${pos ? "" : " (not an arb — this just locks a known result)"}` }),
  ]);
  $("caResult").replaceChildren(table, verdict);
}

$("cfFind").addEventListener("click", async () => {
  const out = $("cfResult");
  $("cfFind").disabled = true;
  out.replaceChildren(el("p", { class: "meta", text: "Scanning for the best other half…" }));
  try {
    const data = await (await fetch("/api/arb/find", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ yourOdds: Number($("cfOdds").value), totalStake: Number($("cfStake").value), demo: cfMode === "demo", sport: $("cfSport").value, topN: 12 }),
    })).json();
    if (!data.ok) { out.replaceChildren(el("div", { class: "co-bad", text: "✗ " + data.error })); return; }
    renderFindResult(data, Odds.fmt(Odds.fromAmerican(Number($("cfOdds").value))));
  } catch (err) {
    out.replaceChildren(el("div", { class: "co-bad", text: "Could not reach the server. " + err.message }));
  } finally {
    $("cfFind").disabled = false;
  }
});

function renderFindResult(data, yourOddsStr) {
  const out = $("cfResult");
  if (!data.count) {
    out.replaceChildren(el("div", { class: "empty" }, [el("div", { class: "big", text: "No matches" }), el("div", { text: `No ${data.mode} games to hedge against right now. Try another sport or Live mode.` })]));
    return;
  }
  const header = el("p", { class: "meta", text: `Best hedges for your ${yourOddsStr} bet (${data.mode}), most profit first:` });
  const cards = data.results.map((r) => {
    const pos = r.result.profit >= 0;
    const badge = el("div", { class: "edge" }, [el("div", { class: "pct", text: moneyShort(r.result.profit) }), el("div", { class: "lbl", text: "profit" })]);
    const head = el("div", { class: "card-head" }, [
      el("div", {}, [el("p", { class: "matchup", text: `${r.sportTitle}: ${r.matchup}` }), el("p", { class: "meta", text: `${r.marketLabel} · starts ${new Date(r.commenceTime).toLocaleString()}` })]),
      badge,
    ]);
    const table = el("table", { class: "bets" }, [
      el("thead", {}, [el("tr", {}, [el("th", { text: "Bet" }), el("th", { text: "On" }), el("th", { text: "At book" }), el("th", { text: "Odds" })])]),
      el("tbody", {}, [
        el("tr", {}, [el("td", { class: "stake", text: money(r.result.stakeA) }), el("td", { text: r.yourSide + " (your bet)" }), el("td", { class: "book", text: "your book" }), el("td", { class: "odds", text: yourOddsStr })]),
        el("tr", {}, [el("td", { class: "stake", text: money(r.result.stakeB) }), el("td", { text: r.hedgeSide }), el("td", { class: "book", text: r.hedgeBook }), el("td", { class: "odds", text: Odds.fmt(r.hedgeOdds) })]),
      ]),
    ]);
    const plain = el("p", { class: "plain" }, [
      el("strong", { text: `Bet ${money(r.result.stakeA)} on ${r.yourSide} at your book (${yourOddsStr}), ` }),
      document.createTextNode("then hedge "),
      el("strong", { text: `${money(r.result.stakeB)} on ${r.hedgeSide} at ${r.hedgeBook} (${Odds.fmt(r.hedgeOdds)})` }),
      document.createTextNode(pos ? `. Locks ${money(r.result.profit)} either way.` : `. Best available still locks a ${money(-r.result.profit)} loss.`),
    ]);
    return el("div", { class: "card promo-card" }, [head, table, plain]);
  });
  out.replaceChildren(header, ...cards);
}

// --- go ------------------------------------------------------------------
loadSports();
scan();
