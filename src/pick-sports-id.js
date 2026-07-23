// Card Scout — "Pick Sports ID" Code node
// Mode: Run Once for Each Item
// Input ($json): SportsCardsPro /api/products search response ({ products: [...] }).
// Watch row:     via $('Keep Active').item.json
// Output: { id } for the product lookup that follows.
//
// A cached scp_id on the watchlist row WINS (pins the exact card / parallel and avoids
// mispricing the wrong variant). Otherwise take the first search match.
// Tip: after a good run, copy the scp_id from the Deals sheet back into the watchlist
// row so future runs price the exact card.

const w = $('Keep Active').item.json;

const cached = (w.scp_id && String(w.scp_id).trim()) ? String(w.scp_id).trim() : '';

let searchId = '';
let matched = '';
try {
  const list = ($json && $json.products) ? $json.products : [];
  if (list.length) {
    searchId = String(list[0].id || '');
    matched = String(list[0]['product-name'] || '');
  }
} catch (e) {
  searchId = '';
}

return {
  id: cached || searchId,
  matched_name: cached ? '(cached scp_id)' : matched,
};
