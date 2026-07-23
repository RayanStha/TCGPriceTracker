// Offline unit tests for all Code-node logic (no n8n needed).
// Wraps each node's .js in a function that injects mock $() and $json.
// Run:  node src/test-logic.mjs

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const load = (f) => new Function('$', '$json', readFileSync(join(__dirname, f), 'utf8'));

const normPokemon = load('normalize-pokemon.js');
const normSports = load('normalize-sports.js');
const pickId = load('pick-sports-id.js');
const compute = load('compute-deal.js');
const buildRow = load('build-deal-row.js');

// mock $('NodeName').item.json
const mock$ = (map) => (nodeName) => ({ item: { json: map[nodeName] } });

let pass = 0, fail = 0;
const check = (label, cond) => {
  if (cond) { pass++; console.log('  ok   ' + label); }
  else { fail++; console.log('  FAIL ' + label); }
};

// ---------- Normalize Pokemon ----------
console.log('normalize-pokemon (dollars passthrough):');
const pptResp = (market, psa10) => ({ data: [{ prices: { market }, ebay: psa10 == null ? {} : { psa10: { avg: psa10 } } }] });
let w = { card_name: 'Charizard ex', set: 'Obsidian Flames', card_number: '223/197', target_price: 300, graded_arb_multiple: 4 };
let np = normPokemon(mock$({ 'Keep Active': w }), pptResp(288, 720));
check('pokemon raw/psa10 kept as dollars', np.raw_price === 288 && np.psa10_price === 720);
check('pokemon category + carries watch fields', np.category === 'pokemon' && np.target_price === 300);
np = normPokemon(mock$({ 'Keep Active': w }), {});
check('pokemon missing data -> nulls, no throw', np.raw_price === null && np.psa10_price === null);

// ---------- Normalize Sports (pennies -> dollars) ----------
console.log('normalize-sports (pennies / 100):');
w = { card_name: 'Michael Jordan', set: '1986 Fleer', card_number: '57', target_price: 200, graded_arb_multiple: 4, scp_id: '' };
const scpProduct = { id: '72584', 'loose-price': 17244, 'manual-only-price': 500000 };
let ns = normSports(mock$({ 'Keep Active': w }), scpProduct);
check('sports loose-price 17244 -> $172.44', ns.raw_price === 172.44);
check('sports manual-only-price 500000 -> $5000', ns.psa10_price === 5000);
check('sports category + scp_id captured', ns.category === 'sports' && ns.scp_id === '72584');
ns = normSports(mock$({ 'Keep Active': w }), { id: '1', 'loose-price': null });
check('sports null price -> null, no throw', ns.raw_price === null);

// ---------- Pick Sports ID ----------
console.log('pick-sports-id:');
const search = { products: [{ id: '72584', 'product-name': 'Michael Jordan #57' }, { id: '999', 'product-name': 'variant' }] };
let pid = pickId(mock$({ 'Keep Active': { scp_id: '' } }), search);
check('no cache -> first search id', pid.id === '72584');
pid = pickId(mock$({ 'Keep Active': { scp_id: '12345' } }), search);
check('cached scp_id wins over search', pid.id === '12345');
pid = pickId(mock$({ 'Keep Active': { scp_id: '' } }), { products: [] });
check('empty search -> empty id, no throw', pid.id === '');

// ---------- Compute Deal (on normalized shape) ----------
console.log('compute-deal (source-agnostic):');
const norm = (o) => ({ category: 'pokemon', source: 'x', card_name: 'C', set: 'S', card_number: '1', graded_arb_multiple: 4, ...o });

let r = compute(mock$({}), norm({ raw_price: 80, psa10_price: 250, target_price: 85 }));
check('dip fires (raw<=target)', r.is_deal === true && r.deal_type.includes('DIP') && r.discount_pct === 6);

r = compute(mock$({}), norm({ raw_price: 100, psa10_price: 500, target_price: 40 }));
check('arb fires (ratio>=4)', r.is_deal === true && r.deal_type === 'GRADING_ARB' && r.ratio === 5);

r = compute(mock$({}), norm({ raw_price: 100, psa10_price: 500, target_price: 120 }));
check('both -> DIP+ARB', r.deal_type === 'DIP+ARB');

r = compute(mock$({}), norm({ raw_price: 50, psa10_price: 120, target_price: 20 }));
check('no deal -> NONE', r.is_deal === false && r.deal_type === 'NONE');

r = compute(mock$({}), norm({ raw_price: 100, psa10_price: 300, target_price: 10, graded_arb_multiple: 5 }));
check('per-row multiple respected (3<5)', r.is_deal === false);

// target 100 < raw 172.44 so no dip -> isolates the arbitrage rule
r = compute(mock$({}), norm({ category: 'sports', source: 'sportscardspro', raw_price: 172.44, psa10_price: 5000, target_price: 100 }));
check('sports arb-only works + carries category', r.is_deal === true && r.category === 'sports' && r.deal_type === 'GRADING_ARB');

r = compute(mock$({}), norm({ raw_price: null, psa10_price: null, target_price: 50 }));
check('missing prices -> no deal, no throw', r.is_deal === false && r.raw_price === '');

r = compute(mock$({}), norm({ raw_price: 90, psa10_price: null, target_price: 100 }));
check('dip works with no graded data', r.is_deal === true && r.ratio === '');
check('dedupe_key = card|date|type', /\|\d{4}-\d{2}-\d{2}\|/.test(r.dedupe_key));

// ---------- Build Deal Row ----------
console.log('build-deal-row:');
const deal = compute(mock$({}), norm({ category: 'sports', source: 'sportscardspro', raw_price: 172.44, psa10_price: 5000, target_price: 200 }));
let row = buildRow(mock$({ 'Compute Deal': deal }), { content: [{ text: 'Hi, would you take $200 for the Jordan rookie?' }] });
check('uses Claude text + carries category/source', row.offer_message.includes('$200') && row.category === 'sports' && row.source === 'sportscardspro');
row = buildRow(mock$({ 'Compute Deal': deal }), {});
check('falls back to templated offer', row.offer_message.startsWith("Hi! I'm interested") && row.status === 'PENDING_APPROVAL');
check('row carries dedupe_key through', row.dedupe_key === deal.dedupe_key);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
