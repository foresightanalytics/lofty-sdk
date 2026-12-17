import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LoftyClient, LoftyRateLimitError, idempotencyKeyOf } from '../dist/index.mjs';

const lofty = new LoftyClient({ apiKey: 'lofty_live_00000000000000000000000000000000', baseUrl: 'http://localhost:9' });
const ref = { propertyId: 'prop_1', electionId: 'vote_1' };
const reply = (data) => new Response(JSON.stringify(data));

test('discovery, detail and ranked voting bind the property and preserve ballot order', async () => {
  const requests = [];
  const choices = ['Roof', 'Windows', 'Neither'];
  globalThis.fetch = async (url, init) => {
    const target = new URL(url);
    assert.equal(target.pathname, '/public/v1/account/governance');
    requests.push({ query: Object.fromEntries(target.searchParams), ...init });
    if (requests.length === 1) return reply({ elections: [{ ...ref, canVote: true }] });
    if (requests.length === 2) return reply({ election: { ...ref, choices, type: 'Ranking' } });
    return reply({ ...ref, votePower: 0.01 });
  };
  const { elections } = await lofty.governance.list({ status: 'open' });
  const { election } = await lofty.governance.get(elections[0]);
  const result = await lofty.governance.vote({ ...election, vote: [choices[1], choices[2], choices[0]], votePower: 99 }, 'my-ballot-key');
  assert.equal(result.votePower, 0.01);
  assert.deepEqual(requests.map(r => r.method), ['GET', 'GET', 'POST']);
  assert.deepEqual(requests.map(r => r.query), [{ status: 'open' }, ref, {}]);
  assert.deepEqual(JSON.parse(requests[2].body), { ...ref, action: 'vote', vote: ['Windows', 'Neither', 'Roof'] });
  assert.equal(requests[2].headers['Idempotency-Key'], 'my-ballot-key');
  await assert.rejects(lofty.governance.get({ propertyId: 'prop_1' }), { code: 'missing_field' });
  assert.equal(requests.length, 3);
});

test('filing exposes the cooldown and retry key, and never forwards privileged fields', async () => {
  const sent = [];
  globalThis.fetch = async (_url, init) => {
    sent.push(init);
    if (sent.length === 1) return new Response(JSON.stringify({ error: { code: 'motion_account_limit', message: 'Wait.' } }),
      { status: 429, headers: { 'Retry-After': '7200', 'X-RateLimit-Reset': '1800000000' } });
    return reply({ ...ref, status: 'pending_approval' });
  };
  const motion = { propertyId: ref.propertyId, name: 'Roof', description: 'Roof repair offer', question: 'Accept?' };
  const error = await lofty.governance.createMotion({ ...motion, urgent: true, action: 'approve' }).catch(e => e);
  assert.ok(error instanceof LoftyRateLimitError);
  assert.equal(error.retryAfter, 7200);
  assert.equal(error.resetAt, 1800000000);
  assert.equal(error.code, 'motion_account_limit');
  const key = idempotencyKeyOf(error);
  assert.ok(key);
  assert.equal((await lofty.governance.createMotion(motion, key)).status, 'pending_approval');
  assert.deepEqual(sent.map(r => r.headers['Idempotency-Key']), [key, key]);
  assert.deepEqual(JSON.parse(sent[0].body), { action: 'create_motion', ...motion, choices: ['Yes', 'No'] });
  const ranked = { ...motion, type: 'Ranking', choices: ['No change', 'Repair', 'Replace'] };
  await lofty.governance.createMotion(ranked);
  assert.deepEqual(JSON.parse(sent[2].body), { action: 'create_motion', ...ranked });
});

test('motion actions bind reviewed text to a version and cannot pass admin or owner overrides', async () => {
  const sent = [];
  const version = { ...ref, motionVersion: 'current' };
  const text = { name: 'Repair', description: 'Revised offer', question: 'Accept?' };
  const draft = { ...version, ...text, action: 'approve', urgent: true, secondedByUserSub: 'other', status: 'open' };
  globalThis.fetch = async (_url, init) => {
    sent.push({ body: JSON.parse(init.body), key: init.headers['Idempotency-Key'] });
    return reply({ ...ref });
  };
  await assert.rejects(lofty.governance.second(ref), { code: 'missing_field' });
  await assert.rejects(lofty.governance.editMotion({ ...text, ...ref }), { code: 'missing_field' });
  await lofty.governance.second(draft, 'second-key');
  await lofty.governance.editMotion(draft, 'edit-key');
  const ranked = { type: 'Ranking', choices: ['No change', 'Offer one', 'Offer two'] };
  await lofty.governance.resubmitMotion({ ...draft, ...ranked }, 'resubmit-key');
  await lofty.governance.withdrawMotion(draft);
  assert.deepEqual(sent.slice(0, 3), [
    { body: { ...version, action: 'second' }, key: 'second-key' },
    { body: { ...version, action: 'edit', ...text, choices: ['Yes', 'No'] }, key: 'edit-key' },
    { body: { ...version, action: 'resubmit', ...text, ...ranked }, key: 'resubmit-key' },
  ]);
  assert.deepEqual(sent[3].body, { ...version, action: 'withdraw' });
  assert.ok(sent[3].key);
});

test('read views send only the property, election and applicable cursor', async () => {
  const reads = [];
  const { propertyId } = ref;
  globalThis.fetch = async (url, init) => {
    assert.equal(init.method, 'GET');
    reads.push(Object.fromEntries(new URL(url).searchParams));
    return reply({ nextCursor: 'next' });
  };
  const { nextCursor } = await lofty.governance.discussion({ ...ref, userId: 'other', activityId: 'thread' });
  await lofty.governance.discussion({ ...ref, cursor: nextCursor });
  await lofty.governance.results({ ...ref, cursor: 'past' });
  await lofty.governance.votingPower({ ...ref, userId: 'other' });
  assert.deepEqual(reads, [
    { ...ref, view: 'discussion' }, { ...ref, view: 'discussion', cursor: 'next' },
    { propertyId, view: 'results', cursor: 'past' }, { propertyId, view: 'voting_power' },
  ]);
  await assert.rejects(lofty.governance.discussion({ propertyId }), { code: 'missing_field' });
  await assert.rejects(lofty.governance.results({}), { code: 'missing_field' });
});

test('seconding exposes the account limit and the original retry key', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'motion_second_limit', message: 'Wait.' } }),
    { status: 429, headers: { 'Retry-After': '600' } });
  const error = await lofty.governance.second({ ...ref, motionVersion: 'current' }, 'second-key').catch(e => e);
  assert.ok(error instanceof LoftyRateLimitError);
  assert.equal(error.retryAfter, 600);
  assert.equal(error.code, 'motion_second_limit');
  assert.equal(idempotencyKeyOf(error), 'second-key');
});
