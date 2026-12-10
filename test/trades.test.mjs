import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LoftyClient } from '../dist/index.mjs';

const client = () => new LoftyClient({ apiKey: 'lofty_test_00000000000000000000000000000000', baseUrl: 'http://localhost:9' });
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

test('properties.getTrades asks for one market only when the caller names it', async (t) => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => { urls.push(new URL(url)); return json({ propertyId: 'prop_1', recentTrades: [] }); });
  await client().properties.getTrades('prop_1');
  await client().properties.getTrades('prop_1', { settlementCurrency: 'LUSDC' });
  assert.equal(urls[0].pathname, '/public/v1/properties/prop_1/trades');
  assert.equal(urls[0].search, '');
  assert.deepEqual(Object.fromEntries(urls[1].searchParams), { settlementCurrency: 'LUSDC' });
});

test('account.getTrades sends venue only when the caller asks for pool swaps', async (t) => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => { urls.push(new URL(url)); return json({ trades: [] }); });
  await client().account.getTrades({ direction: 'buy' });
  await client().account.getTrades({ venue: 'all', limit: 50 });
  assert.deepEqual(Object.fromEntries(urls[0].searchParams), { direction: 'buy' });
  assert.deepEqual(Object.fromEntries(urls[1].searchParams), { limit: '50', venue: 'all' });
});
