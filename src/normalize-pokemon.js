// Card Scout — "Normalize Pokemon" Code node
// Mode: Run Once for Each Item
// Input ($json): PokemonPriceTracker /api/v2/cards response.
// Watch row:     via $('Keep Active').item.json
// Output: the SHARED shape that Compute Deal consumes (prices in DOLLARS).
//
// ⚠️ Verify field paths + that PPT prices are in dollars (test-ppt-api.mjs).

const w = $('Keep Active').item.json;

const card = ($json && $json.data && $json.data[0]) ? $json.data[0] : ($json || {});
const rawPrice   = Number(card && card.prices ? card.prices.market : NaN);
const psa10Price = Number(card && card.ebay && card.ebay.psa10 ? card.ebay.psa10.avg : NaN);

return {
  category: 'pokemon',
  source: 'pokemonpricetracker',
  card_name: w.card_name,
  set: w.set,
  card_number: w.card_number,
  target_price: w.target_price,
  graded_arb_multiple: w.graded_arb_multiple,
  raw_price: Number.isFinite(rawPrice) ? rawPrice : null,
  psa10_price: Number.isFinite(psa10Price) ? psa10Price : null,
};
