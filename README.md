# Card Scout

A personal card-flip scout that runs in **n8n** — now covers **Pokémon *and* sports cards**.
Twice a day it reads your watchlist, checks live prices, flags cards that either **dropped
below your target** or are **raw and selling ≥4× cheaper than their graded PSA 10 value**,
has Claude draft a polite buyer-offer message, and logs each deal to a Google Sheet marked
`PENDING_APPROVAL`.

**It never buys and never sends messages.** It stops at a spreadsheet row you review. That
human gate is the safety feature — it keeps this from acting as a bannable marketplace bot.

Each watchlist row has a **`category`** (`pokemon` or `sports`). A router sends Pokémon rows
to the PokemonPriceTracker API and sports rows to SportsCardsPro, then both feed the same
deal logic — so the two rules, the AI offer, and the sheet are shared.

---

## What's here

| File | What it is |
|---|---|
| `card-scout.workflow.json` | The importable n8n workflow (15 nodes). **This is what you import.** |
| `watchlist-template.csv` | Starter watchlist (Pokémon + sports rows) → your `Watchlist` tab |
| `test-ppt-api.mjs` | Phase 0 probe for the **Pokémon** API (PokemonPriceTracker) |
| `test-scp-api.mjs` | Phase 0 probe for the **sports** API (SportsCardsPro) |
| `src/*.js` | The Code-node logic (normalize per source, pick id, compute deal, build row) |
| `src/build-workflow.mjs` | Rebuilds the workflow JSON after you edit the `src/` JS |
| `src/test-logic.mjs` | Offline unit tests — **22/22 pass** (`node src/test-logic.mjs`) |
| `examples/sample-deals-output.csv` | What a working run looks like |

---

## What you need (bring your own — tied to your accounts)

1. **n8n** — free trial or self-host. Always-on is best so the schedule actually fires.
2. **PokemonPriceTracker API key** — Pokémon prices. Free tier tests fine; ~$9.99/mo for daily use.
3. **SportsCardsPro (PriceCharting) token** — sports prices. **API access = the "Legendary" tier, $49/mo** (only tier with API). One account works on pricecharting.com + sportscardspro.com; make sure your sub includes the **sports** guide. Token is on the Subscriptions page → "API/Download".
4. **Anthropic API key** — the offer message. ~$0.0014 each (effectively free).
5. **A Google account** — the spreadsheet.

> Only doing Pokémon? Skip #3 and just don't put any `sports` rows in your watchlist — the
> sports branch never runs. Only doing sports? Skip #2 the same way.

---

## Setup (~20–25 min)

### 1. Phase 0 — verify your API keys + field paths (do this first)
```
PPT_API_KEY=your_ppt_key node test-ppt-api.mjs "Charizard Base Set 4"
SCP_TOKEN=your_scp_token  node test-scp-api.mjs "Michael Jordan 1986 Fleer 57"
```
- **Pokémon test** must print a `raw market price` and `graded PSA10 avg`.
- **Sports test** must print penny-scale integers for `loose-price` and `manual-only-price`
  (e.g. `17244 => $172.44`). If they're missing, your token is the demo token or your sub
  doesn't include sports.
- If any path is wrong, edit the matching normalize file in `src/` and run
  `node src/build-workflow.mjs` to rebuild. **This is the only place the unverified API shapes live.**

### 2. Create the Google Sheet
One spreadsheet, **two tabs**:

- **`Watchlist`** — header row exactly:
  `active, category, card_name, set, card_number, ppt_card_id, scp_id, variant, condition, target_price, graded_arb_multiple, currency, notes`
  Paste `watchlist-template.csv` and edit. Set `category` to `pokemon` or `sports` per row.
  Keep `card_number` and `scp_id` formatted as **plain text**.
- **`Deals`** — header row exactly:
  `detected_at, category, card, deal_type, raw_price, psa10_price, ratio, target_price, discount_pct, source, source_url, offer_message, status, dedupe_key`
  (leave rows empty — the workflow appends them).

Copy the spreadsheet **ID** (in its URL between `/d/` and `/edit`).

### 3. Import the workflow
n8n → **Workflows → Import from File →** `card-scout.workflow.json`.

### 4. Create 4 credentials (the JSON carries no secrets — you plug in your own)
- **PokemonPriceTracker API** → *Header Auth*: name `Authorization`, value `Bearer YOUR_PPT_KEY` → on **Get Pokemon Price**.
- **SportsCardsPro API** → *Query Auth*: name `t`, value `YOUR_40CHAR_TOKEN` → on **Search Sports Card** and **Get Sports Price** (both).
- **Anthropic API** → *Header Auth*: name `x-api-key`, value `YOUR_ANTHROPIC_KEY` → on **Draft Offer (Claude)**. (The `anthropic-version` header is already on the node.)
- **Google Sheets account** → *Google Sheets OAuth2* ("Sign in with Google") → on **Read Watchlist** and **Log to Deals Sheet**.

### 5. Point the sheet nodes at your spreadsheet
Open **Read Watchlist** and **Log to Deals Sheet**, set the document to your sheet and confirm
the tab names (`Watchlist` / `Deals`). Resource-locator fields often need re-picking after import — normal.

### 6. Test run (manual)
Add a few cards (one Pokémon with a `target_price` above current market to force a hit; one
sports). Click **Execute Workflow**. Rows should land in `Deals` as `PENDING_APPROVAL`.
Compare to `examples/sample-deals-output.csv`.

### 7. Activate
Toggle **Active**. Runs 08:00 and 20:00 (server timezone). Edit the **Schedule Trigger** cron to change.

---

## How it works (node by node)

```
Schedule → Read Watchlist → Keep Active (active=TRUE) → Route by Category
   ├─ pokemon → Get Pokemon Price (PPT) → Normalize Pokemon ─┐
   └─ sports  → Search Sports Card (SCP) → Pick Sports ID     │
                 → Get Sports Price (SCP) → Normalize Sports ──┤
                                                                ▼
                                                       Compute Deal
                                    rule A: raw_price ≤ target_price
                                    rule B: psa10_price / raw_price ≥ multiple
                                                                ▼
                                                          Is Deal?
                                    ├─ yes → Draft Offer (Claude) → Build Deal Row → Log to Deals Sheet
                                    └─ no  → (stops)
```

- Both normalize nodes output the same `{raw_price, psa10_price, …}` shape (in **dollars**), so
  Compute Deal is source-agnostic. Adding another marketplace later = add one normalize node.
- **Sports uses two calls** (search → product) because SportsCardsPro needs an `id`. To pin the
  exact card/parallel and avoid mispricing a variant, copy the `scp_id` from a Deals row back
  into that watchlist row — `Pick Sports ID` then uses it directly.
- Rate limits are handled by per-node batching (Pokémon 1 req/1.2s, sports 1 req/1.5s). Sports is
  hard-capped at **1 req/sec** by the provider — for a long sports watchlist, spread runs out.

---

## Honest limits (read this)

- **The "≥4× / multiple" arbitrage rule is a rough first-pass screen, not a profit calculator.**
  It ignores gem-rate risk (raw→PSA10 is ~40–50% modern, far lower vintage), grading fees
  (~$25–35 + shipping), sale fees (~13%), and price drift over the grading wait. A card that
  grades PSA 9 often sells *below* what you paid raw. Real EV math needs population/gem-rate data
  neither API exposes at these tiers. Treat every flag as a lead, not a win. Raise
  `graded_arb_multiple` per row for risky/vintage cards.
- **Dip detection is stateless** — fires whenever current ≤ target, so one mispriced listing can
  trigger it. A true multi-day guard would persist daily snapshots (future enhancement).
- **Sports data is current-value only** — no history, no population, no raw sold comps via API.
- **Sports search can return the wrong parallel.** Blindly taking the first match risks mispricing;
  cache `scp_id` to pin the exact card.
- **Data sources:** Pokémon via PokemonPriceTracker, sports via SportsCardsPro. **Do not** bolt on
  an eBay/TCGPlayer scraper — ToS violation, IP/account bans.
- **Grading is never guaranteed. Every buy is your call.**

---

## Editing the logic
```
node src/test-logic.mjs        # 22 unit tests
node src/build-workflow.mjs    # regenerate card-scout.workflow.json
```
Then re-import (or paste the updated code into the Code nodes in n8n).
Key files: `src/compute-deal.js` (rules), `src/normalize-*.js` (per-source field mapping),
`src/pick-sports-id.js` (sports id resolution), `src/build-deal-row.js` (sheet row + offer fallback).

---
---

# Original Project Vision — TCGPriceTracker

> Card Scout (above) is the first working tool shipped under this broader TCGPriceTracker
> vision — a narrow, human-in-the-loop flip-scout, not the full forecasting platform. The
> original project description is preserved below.

## AI-Powered Trading Card Price Intelligence Platform
This project aims to build an AI-driven price intelligence and forecasting platform for trading card games (TCGs) that provides collectors, players, and investors with transparent historical pricing, market context, and short- to medium-term price predictions.

The platform aggregates historical transaction data across major marketplaces and analyzes price behavior using time-series modeling, anomaly detection, and market-event attribution. Users can search for any card—or scan it using existing image recognition tools—and instantly view interactive price charts showing how the card’s value has evolved over time, along with AI-generated explanations for major price movements.

Rather than presenting raw prices alone, the system contextualizes market fluctuations by identifying contributing factors such as meta relevance, reprints, grading premiums, tournament results, scarcity shifts, and broader market sentiment. When users hover over spikes or drops on the price graph, they see a short, human-readable explanation describing why the price changed at that point in time.

To ensure accuracy and robustness, the platform automatically detects and adjusts for outliers—such as mispriced listings, damaged cards sold as near-mint, or one-off speculative buys—so predictions reflect true market trends rather than noise.

The end result is a cross-TCG analytics layer that transforms fragmented pricing data into actionable insight, enabling better buying, selling, grading, and long-term collecting decisions across Pokémon, Magic: The Gathering, Yu-Gi-Oh!, sports cards, and future collectible markets.
