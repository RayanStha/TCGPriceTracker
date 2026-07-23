// Card Scout — "Build Deal Row" Code node
// Mode: Run Once for Each Item
// Input ($json): Anthropic /v1/messages response (or an error item if Claude failed).
// Deal fields:   via $('Compute Deal').item.json
//
// Assembles the row appended to the "Deals" tab. If Claude failed/returned nothing,
// falls back to a templated offer (the message is only a draft the human reviews).

const d = $('Compute Deal').item.json;

let offer = '';
try {
  if ($json && $json.content && $json.content[0] && $json.content[0].text) {
    offer = String($json.content[0].text).trim();
  }
} catch (e) {
  offer = '';
}

if (!offer) {
  offer =
    "Hi! I'm interested in your " + d.card_label +
    '. Would you consider $' + d.target_price +
    '? Happy to pay right away. Thanks for considering!';
}

return {
  detected_at: d.detected_at,
  category: d.category,
  card: d.card_label,
  deal_type: d.deal_type,
  raw_price: d.raw_price,
  psa10_price: d.psa10_price,
  ratio: d.ratio,
  target_price: d.target_price,
  discount_pct: d.discount_pct,
  source: d.source,
  source_url: d.source_url,
  offer_message: offer,
  status: 'PENDING_APPROVAL',
  dedupe_key: d.dedupe_key,
};
