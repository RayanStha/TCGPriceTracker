// Card Scout — "Compute Deal" Code node
// Mode: Run Once for Each Item
// Input ($json): the NORMALIZED shape emitted by Normalize Pokemon / Normalize Sports:
//   { category, source, card_name, set, card_number, target_price,
//     graded_arb_multiple, raw_price, psa10_price }  (prices already in DOLLARS)
//
// Source-agnostic: it never touches an API response, so adding a new marketplace = add a
// new normalize node, nothing here changes.

const d = $json;

// null/''/undefined must become NaN, NOT 0 — Number(null) === 0 would read a missing
// price as $0 and falsely fire the dip rule.
const num = (v) => (v === null || v === undefined || v === '') ? NaN : Number(v);

const rawPrice   = num(d.raw_price);
const psa10Price = num(d.psa10_price);
const target     = num(d.target_price);
const multiple   = num(d.graded_arb_multiple) > 0 ? num(d.graded_arb_multiple) : 4;

// Rule A — price dip below target
const belowTarget =
  Number.isFinite(rawPrice) && Number.isFinite(target) && rawPrice <= target;

// Rule B — raw -> graded (PSA 10) arbitrage
const ratioRaw =
  Number.isFinite(rawPrice) && rawPrice > 0 && Number.isFinite(psa10Price)
    ? psa10Price / rawPrice
    : null;
const gradedArb = ratioRaw !== null && ratioRaw >= multiple;

const isDeal = belowTarget || gradedArb;

let dealType = 'NONE';
if (belowTarget && gradedArb) dealType = 'DIP+ARB';
else if (belowTarget) dealType = 'PRICE_DIP';
else if (gradedArb) dealType = 'GRADING_ARB';

const cardLabel = [d.card_name, d.set, d.card_number].filter(Boolean).join(' ');

const discountPct =
  belowTarget && Number.isFinite(target) && target > 0
    ? Math.round((1 - rawPrice / target) * 100)
    : '';

const detectedAt = new Date().toISOString();
const detectedDate = detectedAt.slice(0, 10);

const sourceUrl =
  'https://www.ebay.com/sch/i.html?_nkw=' + encodeURIComponent(cardLabel);

// Dedupe key: same card + same day + same deal type => one row (append-or-update)
const dedupeKey = [cardLabel, detectedDate, dealType].join('|');

return {
  is_deal: isDeal,
  deal_type: dealType,
  category: d.category || '',
  source: d.source || '',
  card_label: cardLabel,
  raw_price: Number.isFinite(rawPrice) ? Number(rawPrice.toFixed(2)) : '',
  psa10_price: Number.isFinite(psa10Price) ? Number(psa10Price.toFixed(2)) : '',
  ratio: ratioRaw !== null ? Number(ratioRaw.toFixed(2)) : '',
  target_price: Number.isFinite(target) ? target : '',
  discount_pct: discountPct,
  source_url: sourceUrl,
  detected_at: detectedAt,
  dedupe_key: dedupeKey,
};
