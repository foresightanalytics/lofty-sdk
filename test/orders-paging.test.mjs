// Paged order lists, saved cards, and the Idempotency-Key of a failed write.
// Runs against the built artifact (dist/).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LoftyClient, LoftyError, idempotencyKeyOf } from '../dist/index.mjs';

const client = (timeout) => new LoftyClient({ apiKey: 'lofty_test_00000000000000000000000000000000', baseUrl: 'http://localhost:9', timeout });
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const order = { propertyId: 'prop_1', direction: 'buy', price: 50, quantity: 1 };

test('list sends no paging parameter unless the caller asks for a page', async () => {
  const urls = [];
  globalThis.fetch = async (url) => { urls.push(new URL(String(url))); return json(200, { orders: [] }); };
  await client().orders.list({ all: true });
  assert.equal(urls[0].search, '?all=true');
  await client().orders.list({ all: true, status: 'active', limit: 200, cursor: 'abc' });
  assert.deepEqual(Object.fromEntries(urls[1].searchParams), { all: 'true', status: 'active', limit: '200', cursor: 'abc' });
});

test('iterate follows nextCursor to the last page and keeps the filter', async () => {
  const urls = [];
  const pages = { '': { orders: [{ orderId: 'a' }, { orderId: 'b' }], nextCursor: 'c1' }, c1: { orders: [{ orderId: 'c' }], nextCursor: 'c2' }, c2: { orders: [] } };
  globalThis.fetch = async (url) => { const u = new URL(String(url)); urls.push(u); return json(200, pages[u.searchParams.get('cursor') ?? '']); };
  const ids = [];
  for await (const o of client().orders.iterate({ status: 'executed' })) { ids.push(o.orderId); }
  assert.deepEqual(ids, ['a', 'b', 'c']);
  assert.equal(urls.length, 3);
  assert.ok(urls.every((u) => u.searchParams.get('all') === 'true' && u.searchParams.get('status') === 'executed' && u.searchParams.get('limit') === '500'));
});

test('getPaymentMethods reads the saved cards route', async () => {
  let called;
  globalThis.fetch = async (url, init) => { called = `${init.method} ${new URL(String(url)).pathname}`; return json(200, { paymentMethods: [{ id: 'pm_1', isDefault: true }] }); };
  const { paymentMethods } = await client().account.getPaymentMethods();
  assert.equal(called, 'GET /public/v1/account/payment-methods');
  assert.equal(paymentMethods[0].id, 'pm_1');
});

test('a failed write tells its auto-generated Idempotency-Key, and the retry sends the same key', async () => {
  const sent = [];
  globalThis.fetch = async (_url, init) => {
    sent.push(init.headers['Idempotency-Key']);
    return sent.length === 1 ? json(503, { error: { code: 'pool_unavailable', message: 'busy' } }) : json(200, { orderId: 'o1' });
  };
  const err = await client().orders.create(order).catch((e) => e);
  assert.ok(err instanceof LoftyError);
  assert.ok(sent[0]);
  assert.equal(err.idempotencyKey, sent[0]);
  assert.equal(idempotencyKeyOf(err), sent[0]);
  await client().orders.create(order, idempotencyKeyOf(err));
  assert.equal(sent[1], sent[0]);
});

test('a timeout of a write also tells its key; a failed read has none', async () => {
  let sentKey;
  globalThis.fetch = (_url, init) => new Promise((_resolve, reject) => {
    sentKey = init.headers['Idempotency-Key'];
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  const err = await client(20).orders.create(order).catch((e) => e);
  assert.equal(err.message, 'Request timed out after 20ms');
  assert.equal(idempotencyKeyOf(err), sentKey);

  globalThis.fetch = async () => json(500, { error: { code: 'internal_error', message: 'x' } });
  const readErr = await client().orders.list({ all: true }).catch((e) => e);
  assert.equal(idempotencyKeyOf(readErr), undefined);
  assert.equal('idempotencyKey' in readErr, false);
});
