// Phase 0 — PokemonPriceTracker API probe.
// Confirms your key works AND locks the real JSON field paths the workflow relies on.
// The Compute Deal node reads:  data[0].prices.market  and  data[0].ebay.psa10.avg
// If this script shows different paths, edit src/compute-deal.js to match, then rebuild.
//
// Usage:
//   PPT_API_KEY=your_key node test-ppt-api.mjs "Charizard Base Set 4/102"
//   PPT_API_KEY=your_key node test-ppt-api.mjs            (defaults to a Charizard search)

const KEY = process.env.PPT_API_KEY;
if (!KEY) {
  console.error('Set PPT_API_KEY first:  PPT_API_KEY=xxx node test-ppt-api.mjs "card name"');
  process.exit(1);
}

const search = process.argv.slice(2).join(' ') || 'Charizard Base Set 4';
const url = new URL('https://www.pokemonpricetracker.com/api/v2/cards');
url.searchParams.set('search', search);
url.searchParams.set('includeEbay', 'true');
url.searchParams.set('limit', '1');

console.log('GET', url.toString());

const res = await fetch(url, { headers: { Authorization: `Bearer ${KEY}` } });

console.log('status', res.status);
console.log('credits consumed:', res.headers.get('x-api-calls-consumed') ?? '(header absent)');
console.log('daily remaining:', res.headers.get('x-ratelimit-daily-remaining') ?? '(header absent)');

const body = await res.json().catch(() => null);
if (!res.ok) {
  console.error('Request failed. Body:', JSON.stringify(body, null, 2));
  process.exit(1);
}

const card = body?.data?.[0] ?? body;
console.log('\n--- raw JSON (first card) ---');
console.log(JSON.stringify(card, null, 2));

console.log('\n--- what the workflow will read ---');
console.log('raw market price  data[0].prices.market   =', card?.prices?.market);
console.log('graded PSA10 avg  data[0].ebay.psa10.avg   =', card?.ebay?.psa10?.avg);

const raw = Number(card?.prices?.market);
const psa10 = Number(card?.ebay?.psa10?.avg);
if (Number.isFinite(raw) && Number.isFinite(psa10) && raw > 0) {
  console.log('computed ratio (psa10/raw)              =', (psa10 / raw).toFixed(2));
} else {
  console.log('\n⚠️  One or both fields were missing/non-numeric.');
  console.log('    Look at the raw JSON above, find the real paths, and update src/compute-deal.js.');
}
