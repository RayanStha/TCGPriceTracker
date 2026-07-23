// Card Scout — workflow builder (Pokemon + Sports)
// Assembles card-scout.workflow.json from parts so embedded JS is never hand-escaped.
// Run:  node src/build-workflow.mjs   ->  ../card-scout.workflow.json
//
// Flow:
//   Schedule -> Read Watchlist -> Keep Active -> Route by Category (Switch)
//     ├─ pokemon -> Get Pokemon Price (PPT)  -> Normalize Pokemon ─┐
//     └─ sports  -> Search Sports Card (SCP) -> Pick Sports ID     │
//                   -> Get Sports Price (SCP) -> Normalize Sports ─┤
//                                                                   ▼
//                                                        Compute Deal (shared)
//                                                   -> Is Deal? -> Draft Offer (Claude)
//                                                   -> Build Deal Row -> Log to Deals Sheet

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const read = (f) => readFileSync(join(__dirname, f), 'utf8');

const computeDealCode = read('compute-deal.js');
const buildDealRowCode = read('build-deal-row.js');
const normPokemonCode = read('normalize-pokemon.js');
const normSportsCode = read('normalize-sports.js');
const pickSportsIdCode = read('pick-sports-id.js');

// Placeholder credential + document references. On import, n8n prompts you to
// (re)select your own credentials and Google Sheet — these names are just labels.
const CRED = {
  ppt:    { id: 'REPLACE_PPT_CRED',    name: 'PokemonPriceTracker API' }, // Header Auth: Authorization = Bearer <key>
  scp:    { id: 'REPLACE_SCP_CRED',    name: 'SportsCardsPro API' },       // Query Auth:  t = <40-char token>
  claude: { id: 'REPLACE_CLAUDE_CRED', name: 'Anthropic API' },           // Header Auth: x-api-key = <key>
  gsheet: { id: 'REPLACE_GSHEET_CRED', name: 'Google Sheets account' },   // OAuth2
};
const SHEET_ID = 'REPLACE_WITH_YOUR_GOOGLE_SHEET_ID';

// The Claude request body as an n8n expression that emits valid JSON via JSON.stringify.
const claudeJsonBody =
  "={{ JSON.stringify({" +
  " model: 'claude-haiku-4-5'," +
  " max_tokens: 300," +
  " system: 'You write short, polite, friendly buyer-offer messages to card sellers on eBay or TCGPlayer. 2 to 4 sentences. Courteous, no pressure, plain text, no emojis.'," +
  " messages: [ { role: 'user', content:" +
  " 'Draft a polite buyer offer for this ' + ($json.category || 'trading') + ' card. Card: ' + $json.card_label +" +
  " '. Current raw market price: $' + $json.raw_price +" +
  " '. My target offer: $' + $json.target_price +" +
  " '. Deal type: ' + $json.deal_type +" +
  " '. Keep it under 60 words, plain text only.' } ]" +
  " }) }}";

const conditionOpts = { caseSensitive: false, typeValidation: 'loose', version: 2 };
const httpErr = { retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, onError: 'continueRegularOutput' };
const batch = (ms) => ({ batching: { batch: { batchSize: 1, batchInterval: ms } } });
const catExpr = "={{ ($json.category || 'pokemon').toString().trim().toLowerCase() }}";

const nodes = [
  {
    id: 'schedule', name: 'Schedule Trigger', type: 'n8n-nodes-base.scheduleTrigger',
    typeVersion: 1.2, position: [0, 400],
    parameters: { rule: { interval: [{ field: 'cronExpression', expression: '0 8,20 * * *' }] } },
  },
  {
    id: 'readWatchlist', name: 'Read Watchlist', type: 'n8n-nodes-base.googleSheets',
    typeVersion: 4.5, position: [220, 400],
    parameters: {
      operation: 'read',
      documentId: { __rl: true, value: SHEET_ID, mode: 'id' },
      sheetName: { __rl: true, value: 'Watchlist', mode: 'name' },
      options: {},
    },
    credentials: { googleSheetsOAuth2Api: CRED.gsheet },
  },
  {
    id: 'keepActive', name: 'Keep Active', type: 'n8n-nodes-base.filter',
    typeVersion: 2.2, position: [440, 400],
    parameters: {
      conditions: {
        options: conditionOpts, combinator: 'and',
        conditions: [{
          id: 'active-true',
          leftValue: '={{ String($json.active).trim().toUpperCase() }}',
          rightValue: 'TRUE', operator: { type: 'string', operation: 'equals' },
        }],
      },
    },
  },
  {
    id: 'routeCategory', name: 'Route by Category', type: 'n8n-nodes-base.switch',
    typeVersion: 3.2, position: [660, 400],
    parameters: {
      mode: 'rules',
      rules: {
        values: [
          {
            conditions: {
              options: conditionOpts, combinator: 'and',
              conditions: [{ id: 'is-pokemon', leftValue: catExpr, rightValue: 'pokemon', operator: { type: 'string', operation: 'equals' } }],
            },
            renameOutput: true, outputKey: 'pokemon',
          },
          {
            conditions: {
              options: conditionOpts, combinator: 'and',
              conditions: [{ id: 'is-sports', leftValue: catExpr, rightValue: 'sports', operator: { type: 'string', operation: 'equals' } }],
            },
            renameOutput: true, outputKey: 'sports',
          },
        ],
      },
      options: { fallbackOutput: 'none' },
    },
  },

  // ---- Pokemon branch (output 0) ----
  {
    id: 'getPokemonPrice', name: 'Get Pokemon Price', type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2, position: [900, 240],
    parameters: {
      method: 'GET', url: 'https://www.pokemonpricetracker.com/api/v2/cards',
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendQuery: true,
      queryParameters: { parameters: [
        { name: 'search', value: "={{ [$json.card_name, $json.set, $json.card_number].filter(Boolean).join(' ') }}" },
        { name: 'includeEbay', value: 'true' },
        { name: 'limit', value: '1' },
      ] },
      options: batch(1200),
    },
    credentials: { httpHeaderAuth: CRED.ppt }, ...httpErr,
  },
  {
    id: 'normalizePokemon', name: 'Normalize Pokemon', type: 'n8n-nodes-base.code',
    typeVersion: 2, position: [1120, 240],
    parameters: { mode: 'runOnceForEachItem', jsCode: normPokemonCode },
  },

  // ---- Sports branch (output 1): search -> pick id -> product -> normalize ----
  {
    id: 'searchSports', name: 'Search Sports Card', type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2, position: [900, 560],
    parameters: {
      method: 'GET', url: 'https://www.sportscardspro.com/api/products',
      authentication: 'genericCredentialType', genericAuthType: 'httpQueryAuth',
      sendQuery: true,
      queryParameters: { parameters: [
        { name: 'q', value: "={{ [$json.card_name, $json.set, $json.card_number].filter(Boolean).join(' ') }}" },
      ] },
      options: batch(1500),
    },
    credentials: { httpQueryAuth: CRED.scp }, ...httpErr,
  },
  {
    id: 'pickSportsId', name: 'Pick Sports ID', type: 'n8n-nodes-base.code',
    typeVersion: 2, position: [1120, 560],
    parameters: { mode: 'runOnceForEachItem', jsCode: pickSportsIdCode },
  },
  {
    id: 'getSportsPrice', name: 'Get Sports Price', type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2, position: [1340, 560],
    parameters: {
      method: 'GET', url: 'https://www.pricecharting.com/api/product',
      authentication: 'genericCredentialType', genericAuthType: 'httpQueryAuth',
      sendQuery: true,
      queryParameters: { parameters: [{ name: 'id', value: '={{ $json.id }}' }] },
      options: batch(1500),
    },
    credentials: { httpQueryAuth: CRED.scp }, ...httpErr,
  },
  {
    id: 'normalizeSports', name: 'Normalize Sports', type: 'n8n-nodes-base.code',
    typeVersion: 2, position: [1560, 560],
    parameters: { mode: 'runOnceForEachItem', jsCode: normSportsCode },
  },

  // ---- Shared tail ----
  {
    id: 'computeDeal', name: 'Compute Deal', type: 'n8n-nodes-base.code',
    typeVersion: 2, position: [1800, 400],
    parameters: { mode: 'runOnceForEachItem', jsCode: computeDealCode },
  },
  {
    id: 'isDeal', name: 'Is Deal?', type: 'n8n-nodes-base.if',
    typeVersion: 2.2, position: [2020, 400],
    parameters: {
      conditions: {
        options: { caseSensitive: true, typeValidation: 'loose', version: 2 }, combinator: 'and',
        conditions: [{ id: 'is-deal-true', leftValue: '={{ $json.is_deal }}', rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
      },
    },
  },
  {
    id: 'draftOffer', name: 'Draft Offer (Claude)', type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2, position: [2240, 320],
    parameters: {
      method: 'POST', url: 'https://api.anthropic.com/v1/messages',
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true,
      headerParameters: { parameters: [{ name: 'anthropic-version', value: '2023-06-01' }] },
      sendBody: true, specifyBody: 'json', jsonBody: claudeJsonBody,
      options: {},
    },
    credentials: { httpHeaderAuth: CRED.claude }, ...httpErr,
  },
  {
    id: 'buildRow', name: 'Build Deal Row', type: 'n8n-nodes-base.code',
    typeVersion: 2, position: [2460, 320],
    parameters: { mode: 'runOnceForEachItem', jsCode: buildDealRowCode },
  },
  {
    id: 'logDeal', name: 'Log to Deals Sheet', type: 'n8n-nodes-base.googleSheets',
    typeVersion: 4.5, position: [2680, 320],
    parameters: {
      operation: 'appendOrUpdate',
      documentId: { __rl: true, value: SHEET_ID, mode: 'id' },
      sheetName: { __rl: true, value: 'Deals', mode: 'name' },
      columns: { mappingMode: 'autoMapInputData', matchingColumns: ['dedupe_key'], value: {}, schema: [] },
      options: {},
    },
    credentials: { googleSheetsOAuth2Api: CRED.gsheet },
  },
];

// main-output connections keyed by SOURCE NODE NAME
const connections = {
  'Schedule Trigger': { main: [[{ node: 'Read Watchlist', type: 'main', index: 0 }]] },
  'Read Watchlist':   { main: [[{ node: 'Keep Active', type: 'main', index: 0 }]] },
  'Keep Active':      { main: [[{ node: 'Route by Category', type: 'main', index: 0 }]] },
  // Switch: output 0 = pokemon, output 1 = sports
  'Route by Category': { main: [
    [{ node: 'Get Pokemon Price', type: 'main', index: 0 }],
    [{ node: 'Search Sports Card', type: 'main', index: 0 }],
  ] },
  // pokemon branch
  'Get Pokemon Price': { main: [[{ node: 'Normalize Pokemon', type: 'main', index: 0 }]] },
  'Normalize Pokemon': { main: [[{ node: 'Compute Deal', type: 'main', index: 0 }]] },
  // sports branch
  'Search Sports Card': { main: [[{ node: 'Pick Sports ID', type: 'main', index: 0 }]] },
  'Pick Sports ID':     { main: [[{ node: 'Get Sports Price', type: 'main', index: 0 }]] },
  'Get Sports Price':   { main: [[{ node: 'Normalize Sports', type: 'main', index: 0 }]] },
  'Normalize Sports':   { main: [[{ node: 'Compute Deal', type: 'main', index: 0 }]] },
  // shared tail
  'Compute Deal': { main: [[{ node: 'Is Deal?', type: 'main', index: 0 }]] },
  'Is Deal?':     { main: [[{ node: 'Draft Offer (Claude)', type: 'main', index: 0 }], []] },
  'Draft Offer (Claude)': { main: [[{ node: 'Build Deal Row', type: 'main', index: 0 }]] },
  'Build Deal Row': { main: [[{ node: 'Log to Deals Sheet', type: 'main', index: 0 }]] },
};

const workflow = {
  name: 'Card Scout',
  nodes, connections,
  active: false,
  settings: { executionOrder: 'v1' },
  meta: { templateCredsSetupCompleted: false },
  tags: [],
};

// --- validation: every connection endpoint must be a real node name ---
const names = new Set(nodes.map((n) => n.name));
const errors = [];
for (const [src, outs] of Object.entries(connections)) {
  if (!names.has(src)) errors.push(`connection source not a node: ${src}`);
  for (const group of outs.main) for (const c of group)
    if (!names.has(c.node)) errors.push(`connection target not a node: ${c.node}`);
}
if (new Set(nodes.map((n) => n.id)).size !== nodes.length) errors.push('duplicate node id');
if (new Set(nodes.map((n) => n.name)).size !== nodes.length) errors.push('duplicate node name');
// every non-trigger node must be reachable as some connection target
const targets = new Set();
for (const outs of Object.values(connections)) for (const g of outs.main) for (const c of g) targets.add(c.node);
for (const n of nodes) if (n.type !== 'n8n-nodes-base.scheduleTrigger' && !targets.has(n.name))
  errors.push(`node not wired as any target: ${n.name}`);
if (errors.length) { console.error('VALIDATION FAILED:\n' + errors.join('\n')); process.exit(1); }

const out = join(root, 'card-scout.workflow.json');
writeFileSync(out, JSON.stringify(workflow, null, 2) + '\n');
console.log(`OK  ${nodes.length} nodes, ${Object.keys(connections).length} sources wired -> ${out}`);
