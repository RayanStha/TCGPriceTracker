// Phase 0 — SportsCardsPro / PriceCharting API probe (sports cards).
// Confirms your Legendary token works AND that prices come back as integer pennies.
// The Normalize Sports node reads:  loose-price (raw), manual-only-price (PSA 10),
// both in PENNIES -> divided by 100.
//
// Usage:
//   SCP_TOKEN=your_40char_token node test-scp-api.mjs "Michael Jordan 1986 Fleer 57"
//
// NOTE: the public demo token returns metadata only (no prices). You need a real paid
// Legendary token, and your subscription must include the SPORTS guide.

const TOKEN = process.env.SCP_TOKEN;
if (!TOKEN) {
  console.error('Set SCP_TOKEN first:  SCP_TOKEN=xxx node test-scp-api.mjs "player set number"');
  process.exit(1);
}

const q = process.argv.slice(2).join(' ') || 'Michael Jordan 1986 Fleer 57';

// 1) search on sportscardspro.com (its index has sports cards)
const searchUrl = new URL('https://www.sportscardspro.com/api/products');
searchUrl.searchParams.set('t', TOKEN);
searchUrl.searchParams.set('q', q);
console.log('SEARCH', searchUrl.toString().replace(TOKEN, 'TOKEN'));

const sRes = await fetch(searchUrl);
const sBody = await sRes.json().catch(() => null);
console.log('search status', sRes.status);
const first = sBody?.products?.[0];
if (!first) {
  console.error('No products found. Body:', JSON.stringify(sBody, null, 2));
  process.exit(1);
}
console.log('top match:', first['product-name'], '|', first['console-name'], '| id', first.id);

// 2) product lookup (resolves on either host once you have the id)
const prodUrl = new URL('https://www.pricecharting.com/api/product');
prodUrl.searchParams.set('t', TOKEN);
prodUrl.searchParams.set('id', first.id);
console.log('\nPRODUCT', prodUrl.toString().replace(TOKEN, 'TOKEN'));

const pRes = await fetch(prodUrl);
const p = await pRes.json().catch(() => null);
console.log('product status', pRes.status);
console.log('\n--- raw JSON ---');
console.log(JSON.stringify(p, null, 2));

console.log('\n--- what Normalize Sports will read (pennies -> $) ---');
const cents = (v) => (v == null ? '(missing)' : '$' + (Number(v) / 100).toFixed(2));
console.log('raw / loose-price        =', p?.['loose-price'], '=>', cents(p?.['loose-price']));
console.log('PSA10 / manual-only-price =', p?.['manual-only-price'], '=>', cents(p?.['manual-only-price']));

if (p?.['loose-price'] == null && p?.['manual-only-price'] == null) {
  console.log('\n⚠️  No price fields returned. Either the demo token (metadata only) or your');
  console.log('    subscription does not include the sports guide. Confirm Legendary + sports.');
}
