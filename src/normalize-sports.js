// Card Scout — "Normalize Sports" Code node
// Mode: Run Once for Each Item
// Input ($json): SportsCardsPro/PriceCharting /api/product response.
// Watch row:     via $('Keep Active').item.json
// Output: the SHARED shape Compute Deal consumes (prices in DOLLARS).
//
// SportsCardsPro prices are INTEGER PENNIES -> divide by 100.
//   loose-price        = raw / ungraded
//   manual-only-price  = PSA 10   (PriceCharting reuses video-game column names for grades)

const w = $('Keep Active').item.json;
const p = $json || {};

const cents = (v) =>
  (v === null || v === undefined || v === '' || Number.isNaN(Number(v)))
    ? null
    : Number(v) / 100;

return {
  category: 'sports',
  source: 'sportscardspro',
  card_name: w.card_name,
  set: w.set,
  card_number: w.card_number,
  target_price: w.target_price,
  graded_arb_multiple: w.graded_arb_multiple,
  raw_price: cents(p['loose-price']),
  psa10_price: cents(p['manual-only-price']),
  scp_id: p.id || w.scp_id || '',
};
