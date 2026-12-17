# @loftyaicode/sdk

Official TypeScript SDK for [Lofty](https://lofty.ai) trading and property governance.

Monitor LP rewards, view order books, place/cancel limit orders, get price quotes, and execute swaps — all funded from your Lofty USDC wallet.

---

## Requirements

- Node.js 18+ **(server-side only)** — `LoftyClient` intentionally throws in browser contexts because your API key would be exposed to end users. Use it from a server and proxy to clients if needed.
- A Lofty account that has completed KYC
- An API key generated from your Lofty dashboard

---

## Installation

```bash
npm install @loftyaicode/sdk
```

---

## API Keys

API keys are managed in your Lofty account dashboard (**Settings → API Keys**). You must be KYC-verified to generate a key.

Keys look like `lofty_live_...` (production) or `lofty_test_...` (sandbox).

To enable order placement and cancellation, turn on **Trading** for the key. Read-only keys work for market data and account balance without trading enabled.

For property governance, a read-only key can discover elections. To submit any governance action, select **Enable governance** on a live key you created. Trading and governance have independent permissions. Governance starts off on all keys.
Anyone with a governance-enabled key can file, second and vote without another sign-in. They can also edit, resubmit or permanently withdraw your motions when eligible. Use a separate key for an automated client and disable governance or revoke the key to stop new submissions.

**Keep your API key secret.** Do not commit it to version control or expose it in client-side code.

---

## Quick Start

```typescript
import { LoftyClient } from '@loftyaicode/sdk';

const lofty = new LoftyClient({ apiKey: 'lofty_live_...' });

// View the order book for a property
const { orderbook } = await lofty.properties.getOrderBook('prop_123');
console.log('Best bid:', orderbook.bids[0]?.price);
console.log('Best ask:', orderbook.asks[0]?.price);

// Check your USD balance. `usdc` is the cash you can spend, also for an account that settles in USDL.
const { usdc } = await lofty.account.getBalance();
console.log(`Available: $${usdc.toFixed(2)}`);

// Place a limit buy order
const { orderId } = await lofty.orders.create({
  propertyId: 'prop_123',
  direction: 'buy',
  price: 52.00,   // USD per token
  quantity: 10,
});
console.log('Order placed:', orderId);

// Cancel it
await lofty.orders.cancel({ orderId, propertyId: 'prop_123' });
```

---

## Reference

### `new LoftyClient(options)`

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `apiKey` | `string` | required | Your Lofty API key |
| `baseUrl` | `string` | prod API | Override for staging/local |
| `timeout` | `number` | `30000` | Request timeout in ms |

---

### `lofty.properties`

#### `.list(params?)`

List all properties on the Lofty marketplace.

```typescript
const { result, page, pageSize, propertyManagers } = await lofty.properties.list({
  page: 1,
  pageSize: 50,
  propertyType: 'RESIDENTIAL',
});
// result.properties — trimmed public property objects (id, address, tokens,
//                     pricing, financials, market data). Properties statically
//                     assigned to a property manager carry a derived `managerId`.
// result.meta       — pagination info ({ count, next, ... })
// propertyManagers  — compact catalog of every registered property manager
//                     ({ id, slug, name }); the authoritative discovery source
//                     for manager IDs.
```

| Param | Type | Default |
|-------|------|---------|
| `page` | `number` | `1` |
| `pageSize` | `number` | `50` (max 200) |
| `location` | `string` | `'all'` |
| `propertyType` | `'RESIDENTIAL' \| 'COMMERCIAL' \| 'ALL'` | `'ALL'` |
| `minPry` | `number` | `0` |
| `minPan` | `number` | `0` |
| `managerId` | `string` | — (exact, case-sensitive registry manager ID; unknown IDs → HTTP 400) |

#### `.get(propertyId)`

Get details for a single property.

```typescript
const { property } = await lofty.properties.get('prop_123');
```

#### `.getOrderBook(propertyId)`

Get the current order book (bids and asks by price level).

```typescript
const { orderbook } = await lofty.properties.getOrderBook('prop_123');
// orderbook.bids — sorted best-to-worst (highest price first)
// orderbook.asks — sorted best-to-worst (lowest price first)
```

#### `.getTrades(propertyId, params?)`

Get the trade history and market summary.

```typescript
const { recentTrades, bestBid, bestAsk } = await lofty.properties.getTrades('prop_123');

// Only the trades of one market
const usdl = await lofty.properties.getTrades('prop_123', { settlementCurrency: 'LUSDC' });
```

`recentTrades` is the full history of the property. Each trade has `settlementCurrency`:
`'USDC'` for the market from before USDL (every older trade), `'LUSDC'` for USDL.
`totalInvestors` is counted from the full history. `bestBid`, `bestAsk` and the availability
numbers are those of your account's own order book.

---

### `lofty.propertyManagers`

Discover property managers, read their public profiles, and list the properties currently attributed to them on the public marketplace.

**How attribution works:** manager assignments come from a manually maintained **static registry**, intentionally — the API follows the deployed registry, not live operational data, so attribution can be intentionally stale. A manager's "current properties" are their registry assignments **intersected with inventory currently eligible for the public marketplace** (the same eligibility pipeline as `lofty.properties.list()`).

**Discovering manager IDs:** every `lofty.properties.list()` response includes a `propertyManagers` catalog (`{ id, slug, name }[]`) rebuilt from the deployed registry on every response — it is the **authoritative, always-current** discovery source. The snapshot table further below is a convenience copy; the runtime catalog wins on any disagreement. Unknown or newly added IDs passed to `managerId` are rejected server-side with HTTP 400, so a stale snapshot never produces silently wrong results.

Manager IDs and slugs are **exact and case-sensitive**. Display names are never identifiers.

#### `.get(managerId)`

Get a manager's public profile plus the **complete** set of their registry-assigned properties currently eligible for the public marketplace — one bounded call, never paginated or truncated.

```typescript
const { manager, stats, properties } = await lofty.propertyManagers.get('partner-eco-systems');
console.log(`${manager.name} (${manager.location}) — verified: ${manager.verified}`);
console.log(`${stats.propertiesManaged} public properties`); // always === properties.length
```

`manager` profile fields: `id`, `slug`, `name`, `role` (`'Property Manager'`), `verified`, `location`, `photoUrl`, `description`, plus optional `socialLinks` (`instagram`/`linkedin`/`github`/`website`) and `references` (`{ label, url }[]`).

#### `.getBySlug(slug)`

Same response as `.get()`, looked up by the profile slug instead of the manager ID.

```typescript
const { manager } = await lofty.propertyManagers.getBySlug('eco-systems-llc');
```

#### `.listProperties(managerId, params?)`

List one manager's currently public properties with ordinary paginated list semantics. Accepts the same filters as `lofty.properties.list()` (except `managerId`, which is the required positional argument and always wins).

```typescript
const { result } = await lofty.propertyManagers.listProperties('partner-eco-systems', {
  page: 1,
  pageSize: 50,
  location: 'Albany, NY',
  minPry: 5,
});
```

Use `.get()` when you want the profile and the exact complete portfolio; use `.listProperties()` when you want compact filtered pages.

#### Request and response examples

What to expect:

- All methods call the existing `GET /public/v1/properties` route over HTTPS. The request body is empty. Parameters travel in the query string.
- All responses are JSON.
- You pass one exact, case-sensitive manager ID or slug. You never pass `view=manager` yourself; the SDK adds it for `.get()` and `.getBySlug()`.
- The SDK throws a `LoftyError` for every non-2xx response. Check `err.statusCode` and `err.code` to react programmatically.

Success example — `lofty.propertyManagers.get('partner-eco-systems')` sends `GET /public/v1/properties?view=manager&managerId=partner-eco-systems` and returns:

```json
{
  "manager": {
    "id": "partner-eco-systems",
    "slug": "eco-systems-llc",
    "name": "ECO Systems LLC",
    "role": "Property Manager",
    "verified": true,
    "location": "Albany, NY",
    "photoUrl": "https://www.lofty.ai/static/img/partners/eco-systems.jpg",
    "description": "ECO Systems LLC is a property management company...",
    "socialLinks": {
      "website": "https://example.com"
    },
    "references": [
      {
        "label": "Public reference",
        "url": "https://example.com/reference"
      }
    ]
  },
  "stats": {
    "propertiesManaged": 37
  },
  "properties": [
    {
      "id": "01G0T3MEVDY5D3T5J319CZ343N",
      "managerId": "partner-eco-systems"
    }
  ]
}
```

Notes on the success shape:

- `properties` contains the complete current public intersection. It is never paginated or truncated.
- `stats.propertiesManaged` always equals `properties.length`.
- A known manager with no currently public properties returns HTTP 200 with the profile, `propertiesManaged: 0`, and `properties: []`. This is not an error.

Failure example — an unknown ID, `lofty.propertyManagers.get('partner-does-not-exist')`, returns HTTP 400 with this JSON body:

```json
{
  "error": {
    "code": "invalid_manager_id",
    "message": "Unknown property manager id: partner-does-not-exist",
    "field": "managerId"
  }
}
```

The SDK throws it as a `LoftyError`:

```typescript
import { LoftyError } from '@loftyaicode/sdk';

try {
  await lofty.propertyManagers.get('partner-does-not-exist');
} catch (err) {
  if (err instanceof LoftyError) {
    console.error(err.statusCode); // 400
    console.error(err.code);       // 'invalid_manager_id'
    console.error(err.field);      // 'managerId'
    console.error(err.message);    // human-readable explanation
  }
}
```

Error codes you can see on this surface:

| `code` | `statusCode` | Cause |
|---|---|---|
| `missing_field` | 400 | Blank ID or slug. The SDK throws this client-side; it sends no request. |
| `invalid_manager_id` | 400 | Blank, repeated, malformed, case-variant, slug-valued, or unknown `managerId`; also `managerId` and `managerSlug` together. |
| `invalid_manager_slug` | 400 | Blank, repeated, malformed, case-variant, or unknown `managerSlug`. |
| `missing_manager_identifier` | 400 | Manager view with no identifier. |
| `unsupported_parameter` | 400 | Extra parameters with `view=manager` (pagination, filters, or unknown keys). The SDK never sends these. |
| `manager_source_error` | 500 | The property source failed. Retry later. Do not treat it as an empty portfolio. |
| `manager_results_truncated` | 500 | Internal bound exceeded. Report it; it must not occur in normal operation. |
| `unauthorized` | 401 | Missing, revoked, or invalid API key. |
| `rate_limited` | 429 | Rate limit exceeded. Retry after `retryAfter` seconds. |

#### Property manager IDs

Snapshot of the static registry, **as of SDK v0.2.5 / marketplace registry v2.2.18**, sorted by name. The runtime `propertyManagers` catalog in every `lofty.properties.list()` response is the authoritative, always-current source and wins on any disagreement with this table. Unknown or newly added IDs are rejected server-side with HTTP 400.

| Manager | `managerId` | `slug` |
|---|---|---|
| 1048 Hilton Rd LLC | `partner-1048-hilton` | `1048-hilton-rd-llc` |
| Alfonso Aduna | `partner-alfonso-aduna` | `alfonso-aduna` |
| Arrio Granum | `partner-arrio-granum` | `arrio-granum` |
| Chris Mygatt | `partner-chris-mygatt` | `chris-mygatt` |
| Clay Westerlund | `partner-clay-westerlund` | `clay-westerlund` |
| Cole Rubin | `partner-cole-rubin` | `cole-rubin` |
| DAOvest LLC | `partner-chris-rugh` | `chris-rugh` |
| ECO Systems LLC | `partner-eco-systems` | `eco-systems-llc` |
| Elisabeth Nelson | `partner-elisabeth-nelson` | `elisabeth-nelson` |
| EquityTeam | `partner-equity-team` | `equity-team` |
| Eric LeMunyan | `partner-eric-lemunyan` | `eric-lemunyan` |
| Gary Tsang | `partner-gary-tsang` | `gary-tsang` |
| Georgy Marrero | `partner-georgy-marrero` | `georgy-marrero` |
| Hyde Flats LLC | `partner-hyde-flats` | `hyde-flats-llc` |
| InvestmentKD | `partner-investmentkd` | `investmentkd` |
| Jordan Bentley | `partner-jordan-bentley` | `jordan-bentley` |
| Joshua Duehring | `partner-joshua-duehring` | `joshua-duehring` |
| M1 Homes LLC | `partner-m1-homes` | `m1-homes-llc` |
| Mackaylee Beach | `partner-mackaylee-beach` | `mackaylee-beach` |
| Mark Reed | `partner-mark-reed` | `mark-reed` |
| Matthew Teifke | `partner-matthew-teifke` | `matthew-teifke` |
| Michael Alarcon II | `partner-alarcon` | `kristin-michael-alarcon` |
| PMI of New Mexico | `partner-pmi-new-mexico` | `pmi-of-new-mexico` |
| Ryan Goldfarb | `partner-goldfarb-errico` | `ryan-goldfarb-john-errico` |
| S&P Property Management, LLC | `partner-sp-property` | `sp-property-management` |
| Sameer Mohan | `partner-sameer-mohan` | `sameer-mohan` |
| Shubham Sethi | `partner-shubham-sethi` | `shubham-sethi` |
| Simple Vacation Rentals | `partner-simple-vacation-rentals` | `simple-vacation-rentals` |
| Taylor Hou | `partner-taylor-hou` | `taylor-hou` |
| Tony Thompson | `partner-tony-thompson` | `tony-thompson` |
| Travli Hospitality | `partner-travli-hospitality` | `travli-hospitality` |
| Tristan Huerta | `partner-tristan-huerta` | `tristan-huerta` |
| Whalec Property Management | `partner-whalec` | `whalec-property-management` |
| William Pulkinen | `partner-william-pulkinen` | `william-pulkinen` |

#### Registry maintenance (internal runbook)

The registry is a single hand-edited canonical source in the `frontend-microservices` repo (`services/marketplace-website/app/src/data/property-manager-registry.ts`). To change it:

1. Edit **only** the canonical file — never duplicate a registry.
2. Increment the marketplace workspace patch version (its deployment process requires it).
3. Never rename, recycle, or silently remove published IDs. Slug changes need a compatibility decision (they affect `getBySlug()` consumers).
4. Move property IDs between managers rather than duplicating them; a property ID may appear under at most one manager.
5. Stay within the 200-assignments-per-manager bound; exceeding it requires adding manager-property pagination first.
6. Run the registry integrity tests.
7. Deploy **both** the marketplace and `nft-public-api` — force the `nft-public-api` deployment on registry-only commits, because Turborepo changed-package detection does not model the cross-workspace source import. Clear (or wait out the 150-second TTL of) the manager-specific caches before post-deployment verification.
8. Refresh the "Property manager IDs" snapshot table above on the next SDK release after any registry change. A docs-only README refresh does **not** require an SDK version bump or republish — the runtime catalog is authoritative, so a lagging table is an accepted convenience cost.

**Release ordering:** the backend (`nft-public-api`) must be deployed and smoke-tested **before** publishing an SDK version that uses these features — an old backend ignores the new query controls and would return unrelated unfiltered properties.

---

### `lofty.orders`

All order methods require **trading enabled** on your API key.

Orders are funded from your Lofty USDC wallet. Ensure you have sufficient balance before placing buy orders.

You can have open limit orders on **multiple properties** at the same time. LP farming on a property needs a two-sided quote (bid and ask). HTTP 409 `order_in_progress` means another create is still in flight for this account, not that you already have a resting order.

#### `.create(params, idempotencyKey?)`

Place a limit order. Returns the `orderId`.

```typescript
const { orderId } = await lofty.orders.create({
  propertyId: 'prop_123',
  direction: 'buy',     // 'buy' or 'sell'
  price: 52.00,         // USD per token
  quantity: 10,
  expireAt: Date.now() + 30 * 24 * 60 * 60 * 1000, // optional, defaults to 30 days
  useGift: 25,          // optional: apply $25 gift balance to a buy
  useRent: 10,          // optional: apply $10 rental-income balance to a buy
});
```

| Param | Type | Required | Description |
|-------|------|----------|-------------|
| `propertyId` | `string` | yes | Lofty property ID |
| `direction` | `'buy' \| 'sell'` | yes | Order side |
| `price` | `number` | for limit | Price per token in USD (min $0.01). Optional on trigger orders (normalized server-side) |
| `maxSlippageBps` | `number` | for market | Explicit integer slippage limit: 0–9999 basis points; 100 = 1%. No default |
| `quantity` | `number` | yes | Number of tokens — whole shares for `assetDecimals: 0` properties; for fractional ones, multiples of 0.0001, minimum 0.01 tokens and $1 notional |
| `expireAt` | `number` | no | Limit/trigger Unix ms expiry (min 29 days from now, default 30 days); omit for market |
| `orderType` | `string` | no | `limit` (default), `market`, or — fractional properties only — `stop_loss`, `stop_limit`, `trailing_stop` |
| `triggerPrice` | `number` | for stop types | USD/token reference price that arms the order |
| `triggerLimitPrice` | `number` | for stop_limit | Limit price of the converted order (sell: ≤ trigger; buy: ≥ trigger) |
| `trailPercent` | `number` | for trailing_stop | Trail distance in percent (1–50) |
| `referenceWindowDays` | `number` | no | Trigger reference window: 7, 14, or 30 (default 30) |
| `useGift` | `number` | no | Gift balance (whole USD) to apply to a **buy**; default 0. Capped at your `giftBalance`; buy-only. Not valid on trigger or market orders |
| `useRent` | `number` | no | Rental-income balance (whole USD) to apply to a **buy**; default 0. Capped at your `rentBalance`; buy-only. Not valid on trigger or market orders |

**Trigger orders** (`stop_loss` / `stop_limit` / `trailing_stop`) rest **hidden** until the platform's trigger engine fires them, then convert into ordinary limit orders. The trigger watches a volume-weighted average of real book fills over `referenceWindowDays` — wash trades, sub-$5 fills, and flash pairs are excluded, and a fired order never converts more than 20% past its trigger line. Fractional properties only; funded from your Lofty USDC wallet only; max 3 pending per property. Cancel them like any order.

```typescript
// Sell 10 tokens if the 30-day average price falls to $45
await lofty.orders.create({
  propertyId: 'prop_123', direction: 'sell', quantity: 10,
  orderType: 'stop_loss', triggerPrice: 45,
});

// Trailing stop: sell if the price gives back 5% from its high
await lofty.orders.create({
  propertyId: 'prop_123', direction: 'sell', quantity: 10,
  orderType: 'trailing_stop', trailPercent: 5, referenceWindowDays: 7,
});
```

Gift/rent credit reduces the USDC your wallet must cover at match time; the remainder still funds from your wallet. Read your available amounts from [`account.getBalance()`](#getbalance) (`giftBalance` / `rentBalance`). Over-requesting is rejected with `insufficient_gift` / `insufficient_rent`; sending either on a sell is rejected.

Pass an `idempotencyKey` to safely retry a failed request without double-submitting:

```typescript
const key = crypto.randomUUID();
const result = await lofty.orders.create(params, key);
// If the network drops, retry with the same key:
const result = await lofty.orders.create(params, key); // returns the same order
```

### Market orders

```typescript
const accepted = await lofty.orders.create({
  propertyId: 'PROPERTY_ID',
  direction: 'sell',
  quantity: 0.1,
  orderType: 'market',
  maxSlippageBps: 100, // 1%; required, with no default
}, 'stable-key-for-this-request');

const { order } = await lofty.orders.get(accepted.orderId);
console.log(order.state, order.filledQuantity);
const { marketOrders } = await lofty.orders.list({ all: true, includeMarket: true });
```

Market orders compare executable order-book prices and compatible V2 PMM quotes after fees.
They may use either venue or split the quantity. Legacy accounts use USDC; migrated accounts
use USDL (`LUSDC` in API values). Your account's settlement asset does not change. Most pools
quote USDL: when a USDC account trades one, the pool part converts USDC↔USDL 1:1 as part of the
trade. This is not an account migration. The conversion has limits; when it cannot run, the
route uses the order book only. `order.quoteSettlementStatus` reports it: `not_applicable`,
`pending`, `settled`, or `held` (the conversion of a sell waits for review).

Quote first, then place the order with the quote as a limit:

```typescript
const quote = await lofty.orders.getMarketQuote({
  propertyId: 'PROPERTY_ID', direction: 'sell', quantity: 0.1, maxSlippageBps: 100,
});
console.log(quote.route, quote.quotedTotal, quote.slippageBound); // 'book' | 'pmm' | 'split'

await lofty.orders.create({
  propertyId: 'PROPERTY_ID', direction: 'sell', quantity: 0.1,
  orderType: 'market', maxSlippageBps: 100,
  limitTotal: quote.slippageBound, // optional: refuse the order if the route is now worse than this
});
```

`slippageBound` is the quoted total plus your `maxSlippageBps` allowance. `boundTotal` has no pool
slippage in it: as `limitTotal` it refuses the order after any pool price move.

`getMarketQuote()` reserves nothing and creates no order. With `limitTotal`, the API finds the
route again at order time and answers `409 slippage_exceeded` when it is worse than the limit
(a buy would pay more, a sell would receive less). Quotes have their own rate limit, lower than
other reads.

For each split candidate, the server quotes the actual pool remainder instead of scaling the
full-order average. Route search is capped at 32 simulations, four concurrent quotes, and four
seconds. If pool quoting, depth, or the search budget fails, the API may return the best complete
route already verified, without another request. If no such route exists, it returns
`quote_unavailable`.

Omit `price`, `expireAt`, trigger fields, `useGift`, and `useRent`. Insufficient quoted liquidity
rejects the entire request before submission. Slippage uses the quoted total including trading
fees, excluding Algorand network fees. Conservative book bounds can reject a route even when
its initial depth quote is within your limit.

Acceptance does not confirm a fill. Split routes execute the pool first, then continue the book
after pool settlement. Liquidity can change during execution, so partial fills are possible.
The book expires three minutes after acceptance, and a background worker cancels the remainder.
Already accepted fills can finish later. Cancellation cannot revoke an accepted pool swap.

Poll `orders.get()` for `filled`, `partially_filled_cancelled`, or `cancelled`.
`execution_pending` means execution continues. `execution_unknown` means the result needs
reconciliation; do not place a replacement. Reuse the same idempotency key after a transport error.
Parent market orders use `MKT_...` IDs. `orders.list({ ..., includeMarket: true })` adds a separate
`marketOrders` array; the existing `orders` array still includes any child book orders.

**Upgrade:** SDK 0.9.0 requires the matching backend release. Existing priced market calls must
switch to explicit slippage and omit price. Limit order calls keep their existing behavior.
`amm.executeSwap()` remains a separate API and does not gain this router. It is deprecated
since 0.12.0: use market orders.

#### `.cancel(params, idempotencyKey?)`

Cancel an active order.

```typescript
await lofty.orders.cancel({ orderId: '01J...', propertyId: 'prop_123' });
```

#### `.list(params)`

List your orders for a property. Optionally filter by status.

```typescript
const { orders } = await lofty.orders.list({
  propertyId: 'prop_123',
  status: 'active', // optional
});
```

Available statuses: `active`, `pending`, `executing`, `executed`, `cancelled`, `expired`, `intent`.
Each listed order also carries a normalized `state` (see below). Pass `triggerState: 'pending'`
to list only your armed stop/trailing orders.

**All properties, and large accounts.** `list({ all: true })` returns every order of the account
in one response. With a long history that response is large and slow. Ask for less:

```typescript
// Your open orders across all properties. The server filters, so this is fast.
const { orders } = await lofty.orders.list({ all: true, status: 'active' });

// Your full history, one page at a time (limit: 1 to 1000)
let cursor: string | undefined;
do {
  const page = await lofty.orders.list({ all: true, limit: 500, cursor });
  handle(page.orders);
  cursor = page.nextCursor;          // absent on the last page
} while (cursor);

// The same loop, done for you
for await (const order of lofty.orders.iterate({ status: 'executed' })) { /* ... */ }
```

The sequence is by property, then by creation time inside a property. It is not newest-first
across properties. Keep the same filters on each page. `marketOrders` (with `includeMarket`)
comes with the first page only. `limit`, `cursor` and `iterate()` need the matching backend
release; an older backend ignores them and returns the full list.

#### Tracking an order to completion

Whatever way you submitted — a book order, or a swap that routed to the book — you get
back an `orderId`. `orders.get(orderId)` returns the order with full fill progress:

```typescript
const { order } = await lofty.orders.get(orderId);

order.state;            // 'open' | 'partially_filled' | 'filled' | 'cancelled' | 'pending'
order.filledQuantity;   // tokens filled so far
order.remainingQuantity;// tokens still unfilled (same as order.quantity)
order.originalQuantity;  // total tokens the order was placed for
order.averageFillPrice;  // volume-weighted fill price in USD, or null before any fill
order.statusReason;      // terminal detail: 'filled' | 'user_cancel' | 'insufficient_funds' | 'expired' | 'partial_fill_cancelled'
```

Branch on **`state`**, not the raw `status` — `state` is a stable, documented lifecycle.
Fills are not instant: the matcher settles in ~30–60s, so an order reads `open` briefly
before `filled`. Poll `orders.get` until `state` is terminal (`filled` / `cancelled`).

> The existing `quantity` field is unchanged — it is the **remaining** count. The new
> `originalQuantity` / `filledQuantity` / `remainingQuantity` give the full split.

#### `lofty.getStatus(id)` — track anything by any id

Don't want to remember which id type you have? `getStatus` accepts **either** a book
`orderId` or a swap `batchId` and calls the right endpoint:

```typescript
const res = await lofty.getStatus(idOrBatchId);
if (res.kind === 'order') {
  console.log(res.order.state);   // 'filled' | 'open' | ...
} else {
  console.log(res.swap.state);    // 'settled' | 'pending' | 'failed'
}
```

---

### `lofty.recurring`

Recurring investment plans — **fractional properties only**. A plan buys `usdAmount` of the property at the marketable book price on a schedule (`weekly`, `two_weeks`, `monthly`, `three_months`). Each run applies your rent balance, then gift balance; the residual comes from your Lofty USDC wallet (`balances_then_wallet`) or a saved card charged **only when the run's order fills** (`balances_then_card` — if it never fills, the card is never charged). Apple Pay / Google Pay cards from checkout are supported. Plans pause after 3 consecutive failed runs (or immediately on permanent problems) with a `pauseReason`.

```typescript
const { plan } = await lofty.recurring.create({
  propertyId: 'prop_123',
  usdAmount: 50,                          // ≥ $5 per run
  cadence: 'monthly',
  fundingPreference: 'balances_then_card',
  savedPaymentMethodId: 'pm_...',         // from account.getPaymentMethods()
});

const { plans } = await lofty.recurring.list();
await lofty.recurring.cancel(plan.planId);
```

### `lofty.governance`

A verified owner can discover motions and elections for properties they currently own, including fractional holdings. The API uses the same pool holdings and voting power rules as the web app. It never returns individual ballots.

#### `.list({ propertyId?, status? } = {})` and `.get({ propertyId, electionId })`

`list` covers active motions and recent outcomes (seven days), newest first. The response also includes `propertyIds` for current holdings, even if those properties have no open votes. Only the proposer can see an unpublished filing. To look up a specific election, pass both IDs to `get`. Times use Unix milliseconds.

```typescript
const { elections, governanceEnabled } = await lofty.governance.list({ status: 'open' });
for (const item of elections) {
  console.log(item.propertyId, item.electionId, item.question, item.votingClosedAt);
  console.log({ governanceEnabled, hasVoted: item.hasVoted, canVote: item.canVote });
}
```

#### `.createMotion(params, idempotencyKey?)`

File a motion for review. The response includes `propertyId`, `electionId` and `status: 'pending_approval'`.
Lofty reviews every new motion before other owners see it. Approval starts a **24-hour seconding window**. Another eligible owner must second the motion in time. Otherwise the motion expires. A valid second starts 48 hours of discussion, followed by 72 hours of voting. An urgent motion still needs a second. Urgent motions have 24 hours each for discussion and voting. Use the returned deadlines, since the scheduler controls transitions.
The SDK cannot declare urgency, change a deadline, moderate a motion or send owner notifications.

```typescript
// Use a propertyId the owner selected from list().propertyIds.
// Save a distinct key for each decision before sending it.
const filing = await lofty.governance.createMotion({
  propertyId,
  name: 'Roof repair',
  description: 'Use up to $1,500 from the reserve to repair the leak above unit 2.',
  question: 'Should the property accept the roof repair quote?',
  type: 'MultipleChoice',
  // The SDK supplies ['Yes', 'No'].
}, filingKey);
```

The default `MultipleChoice` motion always offers `Yes` and `No`.
For `type: 'Ranking'`, supply `choices` with `'No change'` first and one to nine other distinct choices.
For example, use `choices: ['No change', 'Repair the roof', 'Replace the roof']`.
Each choice can contain up to 600 characters. The title (`name`) and question must each fit on one line without angle brackets. Limits are 200 characters for the title, 500 for the question and 5,000 for the description.

#### `.second(motion, idempotencyKey?)`

Use `list({ status: 'awaiting_second' })` to find motions. Read the motion with `get`. A second starts discussion and casts **no ballot**. The proposer and accounts that the linked-account rule excludes cannot second the motion.

```typescript
const { election } = await lofty.governance.get({ propertyId, electionId });
const ref = { propertyId, electionId, motionVersion: election.motionVersion };
if (election.canSecond && ownerConfirmedSecond) {
  const receipt = await lofty.governance.second(ref, secondKey);
  console.log(receipt.discussionClosedAt);
}
```

Use the `motionVersion` from the motion the owner reviewed for **second, edit, resubmit and withdraw**. After a change, read the new version and ask the owner to review it again. Do not automatically second revised wording.

#### `.editMotion(params, key?)`, `.resubmitMotion(params, key?)` and `.withdrawMotion(ref, key?)`

Only the proposer can use these methods. Check `canEdit`, `canResubmit` or `canWithdraw` on the latest `get` response. Account and motion eligibility follow the web app's rollout. The API checks the limits again at submission.

- To edit before voting, pass the reference and the full replacement motion. A public edit returns to filing review, removes the old second and restarts the process.
- To correct a motion, read `correctionReason` and pass the reference and the full corrected motion. A private filing returns to review. A previously published correction requires a fresh second.
- To withdraw, pass only the reference. Withdrawal permanently closes the motion as `rejected` and keeps the filing cooldown in place.

```typescript
// Use a fresh reference for each separate decision.
const replacement = {
  ...ref, name: 'Roof repair',
  description: 'Limit the repair to $1,200 from the reserve.',
  question: 'Should the property accept the revised quote?',
};
if (election.canResubmit && ownerConfirmedCorrection) {
  await lofty.governance.resubmitMotion(replacement, correctionKey);
} else if (election.canEdit && ownerConfirmedEdit) {
  await lofty.governance.editMotion(replacement, editKey);
} else if (election.canWithdraw && ownerConfirmedWithdrawal) {
  await lofty.governance.withdrawMotion(ref, withdrawalKey);
}
```

#### `.discussion({ propertyId, electionId, cursor? })`, `.results({ propertyId, cursor? })` and `.votingPower({ propertyId })`

- When `hasDiscussion` is true, `discussion` reads visible Community comments and replies. Each comment includes its text, ID, parent ID, creation time and `isMine`. The API omits profiles and attachments. Post comments in Community.
- `results` returns completed elections, newest first, including those older than seven days. The `result` field includes final totals, ranked rounds when available, the voting rule, threshold and publication details. A pending result can be `null`.
- `votingPower` returns current shares and voting weight for a property even between votes. The final tally uses holdings at the voting cutoff.

Discussion and results pages contain up to 20 items. Pass `nextCursor` as `cursor` with the same account and query until it returns `null`. Filtering can leave a page empty. Cursors expire after 15 minutes. Restart without a cursor on `invalid_cursor`.

```typescript
const { userVotingPower, governanceRule } = await lofty.governance.votingPower({ propertyId });
const { results } = await lofty.governance.results({ propertyId });
const { comments, nextCursor } = await lofty.governance.discussion({ propertyId, electionId });
```

#### `.vote({ propertyId, electionId, vote }, idempotencyKey?)`

Read the full motion before selecting a choice. Use one exact choice string for `MultipleChoice`. For `Ranking`, send an array with every choice exactly once, most preferred first.

```typescript
// Use the two IDs of the election the owner selected.
const { election } = await lofty.governance.get({ propertyId, electionId });
console.log(election.description, election.choices);

// Supply the owner's choice or ranking after review.
if (election.canVote) {
  const receipt = await lofty.governance.vote({ propertyId, electionId, vote: ownerChoice }, ballotKey);
  console.log(receipt.voteTime, receipt.votePower);
}
```

The server checks eligibility again at submission. It calculates vote power and recalculates it at the election cutoff.
The SDK can only cast a first ballot. To change a vote, use the web app while voting remains open.
Disabling governance blocks future writes and leaves earlier motions and ballots in place.

| Limit | Scope |
|---|---|
| 12 read requests and 10 write attempts per minute | Across all keys on one account, including retries, in addition to normal API limits |
| 3 successful SDK filings per rolling 24 hours | Across all properties and keys on one account |
| 1 filing per property per 24 hours | Shared with ordinary web filings for that account |
| 5 successful SDK seconds per rolling 24 hours | Across all properties and keys on one account |
| 2 edits and 2 correction resubmissions via SDK | Separate lifetime limits per motion across all keys |
| 1 permanent withdrawal | Per motion |
| 1 SDK ballot | Per account per election, only if no ballot already exists |

Test keys and partner-issued keys cannot submit governance actions. A missing grant returns `governance_disabled`.
On `429`, wait for `LoftyRateLimitError.retryAfter` seconds. On `already_voted`, `election_not_open` or `governance_changed`, refresh the election.
The `motion_edit_limit` and `motion_resubmit_limit` errors are permanent for that motion in the SDK. Review any further changes in the web app.
Reuse the same idempotency key and input for a retry. After a timeout or `idempotency_in_progress`, check `list` or `get` before taking further action.

#### Governance HTTP API

For direct HTTP calls, use `https://api.lofty.ai/public/v1/account/governance`.
Send `Authorization: Bearer <api-key>` with every call. Read access requires a verified account and current ownership of the property. Writes also require a live key you created with **Governance** enabled in **Settings → API Keys**.

| SDK method | HTTP method | Inputs |
|---|---|---|
| `list` | GET | Optional `propertyId` and `status` query parameters |
| `get` | GET | `propertyId` and `electionId` query parameters |
| `discussion` | GET | `view=discussion`, `propertyId`, `electionId` and optional `cursor` |
| `results` | GET | `view=results`, `propertyId` and optional `cursor` |
| `votingPower` | GET | `view=voting_power` and `propertyId` |
| `createMotion` | POST | `action: "create_motion"`, `propertyId` and filing fields |
| `second` | POST | `action: "second"` and the reviewed motion reference |
| `editMotion` | POST | `action: "edit"`, the reviewed motion reference and replacement filing fields |
| `resubmitMotion` | POST | `action: "resubmit"`, the reviewed motion reference and corrected filing fields |
| `withdrawMotion` | POST | `action: "withdraw"` and the reviewed motion reference |
| `vote` | POST | `action: "vote"`, `propertyId`, `electionId` and `vote` |

The filing fields are `name`, `description`, `question`, `choices` and optional `type`. Send `choices` explicitly in HTTP requests, including `["Yes", "No"]` for a standard motion. A reviewed motion reference contains `propertyId`, `electionId` and `motionVersion` from the election detail response.

For example, list motions on an owned property that still need a second.

```bash
curl --get 'https://api.lofty.ai/public/v1/account/governance' \
  --header "Authorization: Bearer $LOFTY_API_KEY" \
  --data-urlencode "propertyId=$PROPERTY_ID" \
  --data-urlencode 'status=awaiting_second'
```

Fetch the election detail with its `propertyId` and `electionId`. After the owner reviews it, store those IDs and the returned `motionVersion` in the variables below.

```bash
curl --request POST 'https://api.lofty.ai/public/v1/account/governance' \
  --header "Authorization: Bearer $LOFTY_API_KEY" \
  --header 'Content-Type: application/json' \
  --header "Idempotency-Key: $SECOND_REQUEST_ID" \
  --data-binary @- <<JSON
{
  "action": "second",
  "propertyId": "$PROPERTY_ID",
  "electionId": "$ELECTION_ID",
  "motionVersion": "$MOTION_VERSION"
}
JSON
```

Send an `Idempotency-Key` header on every POST. Generate a UUID for each new decision and reuse it with the same body for retries. On `409 governance_changed`, fetch the current election and review it before making a new decision. On `429`, wait for the number of seconds in `Retry-After`.

---

### `lofty.account`

#### `.getPaymentMethods()`

List your saved cards. Use a card `id` as `savedPaymentMethodId` of a `balances_then_card`
recurring plan.

```typescript
const { paymentMethods } = await lofty.account.getPaymentMethods();
// [{ id: 'pm_...', type: 'card', brand: 'visa', last4: '4242', isDefault: true, country: 'US' }]
```

#### `.getBalance()`

```typescript
const { usdc, algo, rentBalance, giftBalance } = await lofty.account.getBalance();
```

| Field | Description |
|-------|-------------|
| `usdc` | Your USD balance: the cash you can spend on orders. The field name is from before USDL. |
| `settlementCurrency` | The asset of `usdc`: `'USDC'`, or `'LUSDC'` (USDL) |
| `lusdc` | USDL accounts only: the same value as `usdc` |
| `usdcPendingConversion` | USDL accounts only: USDC in the wallet that waits for conversion to USDL |
| `settlementAsset` | USDL accounts only: `'LUSDC'`. Earlier name of `settlementCurrency` |
| `settlementAssetId` | USDL accounts only: the asset ID of USDL |
| `algo` | Available ALGO |
| `rentBalance` | Accumulated rental income (USD) |
| `giftBalance` | Gift certificate balance (USD) |

#### `.getPositions()`

List your current token holdings by property. Only properties with a non-zero balance are returned.

```typescript
const { positions } = await lofty.account.getPositions();
for (const p of positions) {
  console.log(`${p.propertyId}: ${p.currentTokens} tokens owned`);
}
```

#### `.getTrades(params?)`

Your completed trades, newest first.

```typescript
const { trades } = await lofty.account.getTrades({ propertyId: 'prop_123', limit: 50 });

// Confirm a market order: it can fill in a pool, so ask for pool swaps too
const all = await lofty.account.getTrades({ venue: 'all' });
```

| Field | Description |
|-------|-------------|
| `venue` | `'book'` (order-book fill) or `'pool'` (pool swap) |
| `settlementCurrency` | The market of the trade: `'USDC'`, or `'LUSDC'` (USDL) |
| `orderId` | Order-book fills: your own order. `null` for a pool swap |
| `price` | USD per token. For a pool swap the pool's fees are inside this price |

`venue` option: `'book'` (default), `'pool'` or `'all'`. Pool swaps are a larger read on the
server. Ask for them when you need them, not on every poll.

#### `.getLpRewards(params?)`

List your LP reward payouts. Rewards are distributed hourly.

```typescript
// Last 7 days
const { rewards, nextCursor } = await lofty.account.getLpRewards({
  since: Date.now() - 7 * 24 * 60 * 60 * 1000,
  limit: 100,
});
const total = rewards.reduce((sum, r) => sum + r.amount, 0);
console.log(`Earned $${total.toFixed(4)} USDC in the last week`);
```

Paginate with the `cursor`:

```typescript
let cursor: string | null | undefined;
do {
  const page = await lofty.account.getLpRewards({ limit: 50, cursor: cursor ?? undefined });
  process(page.rewards);
  cursor = page.nextCursor;
} while (cursor);
```

#### `.listWithdrawals(params?)`

Recent withdrawals plus payout destinations (masked bank last-4, saved USDC wallet, Lofty wallet, the payees bank withdrawals can use) and method minimums.

```typescript
const { withdrawals, destinations, methods } = await lofty.account.listWithdrawals();

destinations.payoutPayees;
// Account with a business:    [{ payee: 'personal', name: 'Jane Doe' }, { payee: 'business', name: 'Example Holdings LLC' }]
// Account without a business: [{ payee: 'personal', name: 'Jane Doe' }]
```

Each bank withdrawal record also carries the `payoutPayee` it was paid as.

USDC payouts are **Algorand only**. Inbound USDC on other chains (Unifold) is `users.getDepositAddresses` for partner-onboarded users.

#### `.addBankAccount(params, idempotencyKey?)`

Link a US bank account for ACH withdrawals. Does not require trading enabled; test keys are allowed.

```typescript
const { bankAccount } = await lofty.account.addBankAccount({
  achRoutingNumber: '021000021',
  accountNumber: '123456789',
  accountType: 'checking',
  nickname: 'Payroll',
});
```

#### `.withdraw(params, idempotencyKey?)`

Withdraw rental income (`source: 'rent'`) or Lofty wallet cash (`source: 'wallet'`) to a linked bank (`destination: 'bank'`, ACH) or to an Algorand USDC address (`destination: 'usdc'`). Requires trading enabled. Test keys are rejected.

Bank minimum is $1. USDC minimum is $0.05. Pass `destinationAddress` to send USDC to an external Algorand wallet that is opted into USDC. Cross-chain USDC outbound (Circle / other networks) is not available.

**Upgrade:** SDK 0.11.0 makes `payoutPayee` required on bank withdrawals and needs the matching backend release. Once that release is live, bank withdrawals that omit `payoutPayee` (including every call from older SDK versions) fail with `400 missing_field`. USDC withdrawals are unchanged.

**Bank withdrawals require `payoutPayee`** — whose name the ACH transfer is paid in:

| Value | Paid to |
|-------|---------|
| `'personal'` | The person on the account (for a business account, its verified representative) |
| `'business'` | The account's business entity |

Use the name on the receiving bank account. When it doesn't match, the receiving bank usually returns the transfer. `destinations.payoutPayees` from `listWithdrawals()` lists the values this account can use and the exact name each one pays. An account without a business lists only `personal`, so its bank withdrawals always pass `payoutPayee: 'personal'`. USDC withdrawals have no payee and must not pass the field.

```typescript
const { destinations } = await lofty.account.listWithdrawals();

await lofty.account.withdraw({
  source: 'rent',
  destination: 'bank',
  amount: 50,
  bankAccountId: destinations.bankAccounts[0].id,
  payoutPayee: 'business', // must be one of destinations.payoutPayees[].payee
});

await lofty.account.withdraw({
  source: 'wallet',
  destination: 'usdc',
  amount: 25,
  destinationAddress: 'ALGORANDADDRESS...',
});
```

`payoutPayee` errors are `LoftyError` with `statusCode: 400` and `field: 'payoutPayee'`. The SDK raises the first two locally, before any request:

| Code | When |
|------|------|
| `missing_field` | A bank withdrawal has no `payoutPayee`. |
| `invalid_field` | The value is not `'personal'` or `'business'`, or it was passed on a USDC withdrawal. |
| `payout_payee_unavailable` | The account can't be paid in that name (for example `'business'` on an account without a business). No withdrawal is created; `error.hint` points to `destinations.payoutPayees`. |

---

### `lofty.amm`

AMM (automated market maker) pool data, price quotes, and swaps.

**Trading venues.** Properties trade on two venues: the **order book** (P2P limit
orders, always available) and **AMM pools** (on-chain liquidity, may be temporarily
paused platform-wide for maintenance). The API adapts automatically and tells you which
venue served each response — branch on the response fields (`source`, `routedTo`,
`tradingPaused`), never on assumptions about pool status:

| Method | Pools available | Pools paused |
|--------|-----------------|--------------|
| `.getQuote()` | priced on the pool contract; `source: 'amm'` | priced from the live order book; `source: 'orderbook'` |
| `.executeSwap()` | executes on the pool; returns `{ batchId }` | placed on the order book as a limit order; returns `{ routedTo: 'orderbook', orderId }` |
| `.listPools()` / `.getPool()` | pool state | throws `LoftyError` `409 amm_trading_paused` |

**The pause applies only to earlier-generation pools.** A property with a current pool
(`pmmVersion: 'v2'`) is served in both columns: `.listPools()`, `.getPool()` and `.getQuote()`
answer for it, for USDC accounts and USDL accounts. A v2 pool that is inactive, spun down or
replaced is `404 pool_not_found`.

Most v2 pools quote USDL (`pool.assets.quote`). `settlementCurrency` in the response is the
asset of your account. A USDC account trades a USDL pool with a **market order**
(`orders.getMarketQuote()` + `orders.create({ orderType: 'market' })`), where the quote converts
1:1 at execution. `.executeSwap()` answers `409 use_market_order` for that case and is
deprecated.

**0.10.0 type migration.** `AmmQuote` and `ExecuteSwapResponse` are now discriminated
unions matching both backend response branches. Narrow quotes with
`quote.source === 'orderbook'` (or `quote.tradingPaused`) and swaps with
`result.routedTo === 'orderbook'` (or `result.tradingPaused`) before accessing
branch-only fields such as `batchId` or `orderId`. Code that extended the old response
interfaces should extend the relevant exported branch interface (`AmmPoolQuote`,
`AmmOrderBookQuote`, `ExecutePoolSwapResponse`, or `ExecuteOrderBookSwapResponse`).
Request payloads and runtime response handling are unchanged.

#### `.listPools()`

List all active AMM pools.

```typescript
const { pools } = await lofty.amm.listPools();
for (const p of pools) {
  console.log(`Pool ${p.poolId}: bid ~$${p.priceLow} / ask ~$${p.priceHigh}`);
}
```

When a pool has `priceVersion: 2`, `priceHigh` is the ask (buy fees included) and
`priceLow` is the bid (after the sell fees). V2 refreshes sample the smallest order
(0.01 token), scaled to one token. After a successful sell sample, `price` is their
midpoint only when the same refresh quotes a buy, the pool holds at least 0.1 token,
and the ask exceeds the bid. Otherwise `price` is the sell sample before fees, scaled
to one token.

If a V2 refresh cannot quote a sell, `priceHigh`, `priceLow`, `price`, and the stored
`priceVersion` all keep their last values, even if the buy succeeds. If only the buy
fails, `priceHigh` keeps its last value while `priceLow` and `price` update. That
retained ask can still be an older one-token quote, even with `priceVersion: 2`.

Older rows use one-token quotes: `priceHigh` includes buy fees on V2 and excludes
them on V1; `priceLow` is before sell fees and `price` equals `priceLow`. V1 keeps
these meanings. The public API returns `priceVersion: 2` only when the stored marker
is `2` and `price > priceLow`, so an omitted marker alone does not guarantee a
one-token sample. The public pool object does not expose `legacyPriceHigh`.

A larger order can get a worse price for each token. On a pool with few tokens, one trade
can move these prices a lot. Use `amm.getQuote()` for the price of your order.

While pool trading is paused this throws `LoftyError` with `code: 'amm_trading_paused'` —
pool state (including prices) is not served, because nothing can execute at those prices.
Use `properties.getOrderBook()` for live depth, `properties.getTrades()` for history, and
`amm.getQuote()` for executable pricing.

#### `.getPool(poolId)`

Get a single AMM pool by its numeric ID. Same pause behavior as `.listPools()`.

```typescript
const { pool } = await lofty.amm.getPool(123);
console.log(`Liquidity: ${pool.liquidity.base} tokens / $${pool.liquidity.quote} USDC`);
```

#### `.getQuote(params)`

Get an executable price quote. Pass **either** `tokenAmount` or `usdcAmount`. Check
`source` on every quote:

- `source: 'amm'` — exact pricing from simulating the swap on the on-chain pool contract.
- `source: 'orderbook'` (accompanied by `tradingPaused: true`) — priced by walking the
  live order book the way a market order would fill: buys lift asks cheapest-first,
  sells hit bids highest-first, using each order's remaining (unfilled) size. If the
  book can't cover your size, the call throws `LoftyError`
  `409 insufficient_book_liquidity` and the message tells you how much *can* fill —
  you are never quoted a size that couldn't actually execute.

```typescript
// Cost to buy 10 tokens
const q = await lofty.amm.getQuote({ poolId: 123, side: 'buy', tokenAmount: 10 });
// q.totalDebit → USDC paid, including fees
// q.usdcPerToken → effective price per token
// q.slippage    → % vs reference price (positive = paying a premium)
// q.source      → 'amm' | 'orderbook'

// How many tokens $500 buys
const q = await lofty.amm.getQuote({ poolId: 123, side: 'buy', usdcAmount: 500 });
// q.tokenAmount → tokens you'll receive
// q.usdcAmount  → quoted payment (≤ your input); check q.totalDebit for fees

// USDC received for selling 5 tokens
const q = await lofty.amm.getQuote({ poolId: 123, side: 'sell', tokenAmount: 5 });
// q.netProceeds → USDC received after fees

// Tokens to sell for $200 before the sell fees
const q = await lofty.amm.getQuote({ poolId: 123, side: 'sell', usdcAmount: 200 });
// q.tokenAmount → tokens you need to sell
```

| Field | Description |
|-------|-------------|
| `tokenAmount` | Property tokens involved |
| `usdcAmount` | Pool payment or order-book total. On a sell, it is before the fees; `netProceeds` is the amount received. On a buy, `totalDebit` is the amount paid. |
| `usdcPerToken` | `usdcAmount / tokenAmount`; excludes additional fees, including sell fees |
| `referencePrice` | Comparison price: pool `priceHigh` on buys, `priceLow` on sells (`source: 'amm'`), or top of book — best ask on buys, best bid on sells (`source: 'orderbook'`). On a sell from a pool with `priceVersion: 2`, `slippage` and `priceImpact` compare `netProceeds` with it; all other quotes compare `usdcAmount`. |
| `slippage` | `%` deviation from reference price. Buy: positive = paid more than reference. Sell: negative = received less than reference. |
| `priceImpact` | Per-token USDC difference vs reference (negative impact is favorable for buys) |
| `fees` | Additional fees added to buys or deducted from sells. V2 AMM buys already include native buy fees in `usdcAmount`, so these fields are all zero and `totalDebit` equals `usdcAmount`. Order-book quotes carry the exchange fee in `platform` with `lp`/`operatingReserve` at 0. |
| `totalDebit` / `netProceeds` | What your wallet is actually debited (buys) / receives (sells), fees included |
| `source` | `'amm'` or `'orderbook'` — which venue priced this quote |
| `tradingPaused` | Present and `true` on order-book quotes served while pool trading is paused |

`usdcAmount` must be positive and finite. Otherwise the call throws `LoftyError`
with `statusCode: 400`, `code: 'invalid_field'`, and `field: 'usdcAmount'`.

With `source: 'amm'`, dollar queries use a bounded search for a positive live quote
whose `usdcAmount` is at most your input. The result may be lower, including when
pool capacity is limited. If the reference price is unavailable or the search finds
no positive quote within that amount, the call throws `LoftyError` with
`statusCode: 409` and `code: 'quote_unavailable'`. Try a smaller amount or request a
`tokenAmount` quote. With `source: 'orderbook'`, the amount is walked down the book.

#### `.executeSwap(params, idempotencyKey?)`

Market-execute a buy or sell. Requires `tokenAmount` plus a slippage bound:
`maxUsdcAmount` (buys — the most you'll pay) or `minUsdcAmount` (sells — the least
you'll accept). **Narrow the response before accessing branch-specific fields:**

```typescript
const res = await lofty.amm.executeSwap({
  poolId: 123, side: 'buy', tokenAmount: 10, maxUsdcAmount: 500,
});

if (res.routedTo === 'orderbook') {
  // Placed on the order book as a limit order at your slippage bound:
  // buys at maxUsdcAmount / tokenAmount (floored to the cent — your cap is never
  // exceeded); sells at minUsdcAmount / tokenAmount (ceiled — your floor is never
  // undercut).
  console.log(`Order ${res.orderId} resting at $${res.limitPrice}, expires ${new Date(res.expireAt)}`);
  // It may PARTIALLY fill; the remainder rests until filled, canceled
  // (lofty.orders.cancel), or the 30-day expiry. Track it via lofty.orders.get(res.orderId).
} else {
  // Pool execution: track it with lofty.amm.getSwapStatus(res.batchId).
  console.log(`Swap batch ${res.batchId} submitted`);
}
```

Order-book routing notes:

- `tokenAmount` must be a **whole number** in this mode (the book trades whole shares);
  fractional amounts are rejected with a clear `400`.
- Funding is deferred: your wallet is debited at match time for
  `price × quantity` **plus the buyer fee** (sells receive proceeds minus the seller
  fee). Keep the total including fee available — an order the wallet can no longer
  cover is canceled rather than filled short.

#### `.getSwapStatus(batchId)`

Track a **pool-executed** swap by the `batchId` `executeSwap()` returned. (A
book-routed swap returns an `orderId` instead — track that with `orders.get`, or let
`lofty.getStatus(id)` pick the right one for you.)

```typescript
const { swap } = await lofty.amm.getSwapStatus(batchId);

swap.state;          // 'pending' | 'settled' | 'failed'
swap.confirmedBlock; // Algorand round once settled (null while pending)
swap.failureReason;  // set only when state is 'failed'
```

---

### `lofty.lpRewards`

Earn USDC by providing order-book liquidity. Some properties run a **limit-order
liquidity-rewards program**: a fixed daily USDC pool, split across 24 hourly
blocks and paid pro-rata to liquidity that qualifies.

#### How to farm well

To earn on a property, keep resting limit orders on its book that meet **all** of
its program rules:

- **Two-sided** — quote both a bid and an ask, at least `minTwoSidedLiquidity`
  eligible shares on each side. One-sided liquidity earns nothing.
- **Tight** — each order must sit within `allowedSpread` (USD) of the book
  midpoint. Wide quotes are ignored.
- **Sized** — each order needs at least `minContracts` remaining shares.
- **Rested** — orders younger than `minOrderAgeMs` are skipped, and the book is
  sampled at unpredictable moments each hour. Leave your quotes up; don't try to
  time the snapshot.

Your share of each hourly block scales with how tight your two-sided quotes are
and how large your eligible size is versus the rest of the book.

#### `.listPrograms()`

Discover every property currently paying LP rewards, with full terms. Sort by
`dailyRewards` to find the richest pools.

```ts
const { programs } = await lofty.lpRewards.listPrograms();
for (const p of programs) {
  console.log(
    `${p.propertyId}: $${p.dailyRewards}/day ($${p.perBlockRewards.toFixed(2)}/hr) — ` +
    `quote both sides within $${p.allowedSpread} of mid, min ${p.minContracts} shares/side`,
  );
}
```

Each `program` has: `propertyId`, `dailyRewards`, `perBlockRewards`,
`blockDurationMs`, `blocksPerDay`, `allowedSpread`, `minContracts`,
`minTwoSidedLiquidity`, `minOrderAgeMs`, `address`, `thumbnail`, `slug`, `updatedAt`.

#### `.getProgram(propertyId)`

Terms for a single property. Throws `LoftyError` (`404 program_not_found`) if it
has no active program.

```ts
const { program } = await lofty.lpRewards.getProgram('prop_123');
```

#### `.getPositions()`

Your current LP positions and unclaimed rewards per pool (same data as
`account.getLpPositions()`).

#### `.getHistory(params?)`

Your reward payout history, newest first. Params: `since` (Unix ms), `limit`
(max 200), `cursor`.

```ts
// A worked farming loop: pick the best program, quote both sides tight to mid
const { programs } = await lofty.lpRewards.listPrograms();
const best = programs.sort((a, b) => b.dailyRewards - a.dailyRewards)[0];

const { recentTrades, bestBid, bestAsk } = await lofty.properties.getTrades(best.propertyId);
const mid = (bestBid! + bestAsk!) / 2;
const edge = Math.min(best.allowedSpread, 0.05); // sit just inside the allowed band

await lofty.orders.create({ propertyId: best.propertyId, direction: 'buy',  price: +(mid - edge).toFixed(2), quantity: best.minContracts });
await lofty.orders.create({ propertyId: best.propertyId, direction: 'sell', price: +(mid + edge).toFixed(2), quantity: best.minContracts });

// ...leave them resting, then check what you earned
const { rewards } = await lofty.lpRewards.getHistory({ since: Date.now() - 24 * 60 * 60 * 1000 });
console.log('Earned last 24h:', rewards.reduce((s, r) => s + r.amount, 0));
```

---

## Error Handling

All methods throw `LoftyError` subclasses on failure. Check `error.code` for programmatic handling.

```typescript
import { LoftyError, LoftyRateLimitError, LoftyAuthError } from '@loftyaicode/sdk';

try {
  await lofty.orders.create({ ... });
} catch (err) {
  if (err instanceof LoftyRateLimitError) {
    console.log(`Rate limited. Retry in ${err.retryAfter}s`);
  } else if (err instanceof LoftyAuthError) {
    console.log('Invalid or revoked API key');
  } else if (err instanceof LoftyError) {
    console.log(`API error ${err.code}: ${err.message}`);
  } else {
    throw err; // network error, timeout, etc.
  }
}
```

### Error classes

| Class | Status | When |
|-------|--------|------|
| `LoftyAuthError` | 401 | Invalid or revoked API key |
| `LoftyTradingDisabledError` | 403 | Trading not enabled on API key |
| `LoftyRateLimitError` | 429 | Rate limit exceeded; check `.retryAfter` |
| `LoftyError` | 4xx/5xx | All other API errors |

### Error codes worth handling

Check `error.code` on `LoftyError` for these:

| Code | Status | Meaning |
|------|--------|---------|
| `amm_trading_paused` | 409 | AMM pool venue is temporarily unavailable — use the order-book methods (`properties.getOrderBook`, `properties.getTrades`, `amm.getQuote`, `orders.create`) |
| `invalid_field` | 400 | Invalid input; `amm.getQuote` requires a positive, finite `usdcAmount` and identifies it in `error.field` |
| `payout_payee_unavailable` | 400 | A bank withdrawal named a `payoutPayee` this account can't use; pick one from `listWithdrawals().destinations.payoutPayees` |
| `quote_unavailable` | 409 / 503 | `409`: the pool cannot price this amount (no usable reference price, no positive quote, or not enough inventory) — try a smaller amount or enter `tokenAmount`. `503`: the market route could not be verified now — try again |
| `pool_buy_disabled` / `pool_sell_disabled` | 409 | That side of the pool is turned off right now |
| `use_market_order` | 409 | `amm.executeSwap()` on a pool that quotes USDL from a USDC account — use `orders.getMarketQuote()` and `orders.create({ orderType: 'market' })` |
| `slippage_exceeded` | 400 / 409 | `409`: the route at order time is worse than `limitTotal`. `400`: the route cannot keep `maxSlippageBps`, or a swap is past its `minUsdcAmount` |
| `insufficient_liquidity` | 409 | The order book and the pool together cannot fill the market order quantity |
| `account_migration_in_progress` / `settlement_paused` | 409 | The account cannot start new trades right now; retry later |
| `withdrawal_in_progress` | 409 | Another withdrawal of this account runs now; retry in some seconds |
| `withdrawal_pending` | 409 | USDL accounts: the previous withdrawal is still processing; send the new one when it is complete |
| `pool_unavailable` | 503 | The pool refused the trade before it started; nothing executed and the same idempotency key can be used again |
| `insufficient_book_liquidity` / `no_book_liquidity` | 409 | The order book can't cover the requested size; the message says how much can fill |
| `order_in_progress` | 409 | Another order for this property is mid-flight; retry shortly |
| `order_rejected` | 400 / 409 | Order failed validation; the message has the reason. `409` when the pool refused a market order before it started |
| `settlement_changed` | 409 | The settlement state of the account changed between the route and the order; request a new quote |
| `no_wallet` | 400 | The account has no Lofty wallet; market orders and swaps trade from it |
| `trading_disabled` | 400 / 409 / 403 | `409` on `orders.getMarketQuote()`, market `orders.create()` and v2 `amm.getQuote()`, `400` on `amm.executeSwap()`: this specific property is not tradable. `403` (thrown as `LoftyTradingDisabledError`): this API key does not have trading enabled. Check `statusCode`, not only `code` |

### Rate limits

Per API key, fixed one-minute window:

| Operation | Default limit |
|-----------|--------------|
| Read (GET) | 300 / minute |
| Quote (`amm.getQuote()`, `orders.getMarketQuote()`) | 60 / minute |
| Write (POST / DELETE) | 30 / minute |

Writes and quotes are **additionally** capped at **60 / minute per account** across all of
your keys, so extra keys can't multiply your throughput. Need more reads or writes? Contact
support to raise your key's override. The quote limit has no override.
[Governance](#loftygovernance) has lower account limits that key overrides cannot raise.

Rate limit headers are returned on every response:

- `X-RateLimit-Limit` — your limit for this window
- `X-RateLimit-Remaining` — requests remaining
- `X-RateLimit-Reset` — Unix timestamp when the window resets

On `429` the SDK throws `LoftyRateLimitError` with `retryAfter` (seconds) and `resetAt`.
It does not retry for you. Wait `retryAfter` seconds, then send the request again. Never
retry a write after a `5xx`: its outcome is unknown.

---

## Idempotency

Write operations (create order, cancel order) require an `Idempotency-Key` header to prevent duplicate submissions. The SDK auto-generates one per call. Pass your own key explicitly if you need retry safety:

```typescript
const key = crypto.randomUUID(); // generate once, keep it
const result = await lofty.orders.create(params, key);
// Network drops → retry with the same key, get the same result back
const result2 = await lofty.orders.create(params, key); // identical to result
```

Keys are deduplicated for 24 hours.

When a write fails, the error tells you the key that call used, also when the SDK made the key.
This matters most for a timeout: the order may exist, and a new call with a new key can create
a second one. Send the same call again with the same key:

```typescript
import { idempotencyKeyOf } from '@loftyaicode/sdk';

try {
  await lofty.orders.create(params);
} catch (err) {
  const key = idempotencyKeyOf(err);   // LoftyError, timeout or network error of a write
  if (key && isWorthARetry(err)) await lofty.orders.create(params, key);
}
```

`LoftyError` also has the key as `err.idempotencyKey`.
