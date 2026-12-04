import assert from 'node:assert/strict';
import test from 'node:test';
import { createLimiter } from '../src/ask/limits.mjs';
import { handleSubscribeRequest, normalizeEmail } from '../src/lib/subscribe.mjs';

function makeLimiter(overrides = {}) {
  return createLimiter({ perIp: 5, dailyCap: 100, salt: 'test-salt', ...overrides });
}

test('normalizeEmail trims, lowercases, and rejects invalid addresses', () => {
  assert.equal(normalizeEmail('  Reader@Example.COM  '), 'reader@example.com');
  assert.equal(normalizeEmail('not-an-email'), null);
  assert.equal(normalizeEmail('a@b'), null);
  assert.equal(normalizeEmail(''), null);
});

test('valid JSON POST creates a Resend contact (with optional segment) and logs no PII', async () => {
  const calls = [];
  const logs = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ object: 'contact', id: 'cnt_123' }), { status: 200 });
  };

  const request = new Request('https://www.mlescaille.com/api/subscribe', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      origin: 'https://www.mlescaille.com',
      host: 'www.mlescaille.com',
    },
    body: JSON.stringify({ email: 'Reader@Example.com', company: '' }),
  });

  const res = await handleSubscribeRequest({
    request,
    clientAddress: '203.0.113.10',
    env: { RESEND_API_KEY: 're_test_key', RESEND_SEGMENT_ID: 'seg_abc' },
    fetchImpl,
    limiter: makeLimiter(),
    logger: (entry) => logs.push(entry),
  });

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/contacts');
  assert.equal(calls[0].init.headers.authorization, 'Bearer re_test_key');
  assert.deepEqual(calls[0].body, {
    email: 'reader@example.com',
    unsubscribed: false,
    segments: [{ id: 'seg_abc' }],
  });

  const logBlob = JSON.stringify(logs);
  assert.equal(logBlob.includes('reader@example.com'), false);
  assert.equal(logBlob.includes('203.0.113.10'), false);
});

test('already-subscribed Resend 409 returns calm success idempotently', async () => {
  const fetchImpl = async () => new Response('conflict', { status: 409 });
  const request = new Request('https://www.mlescaille.com/api/subscribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email: 'again@example.com' }),
  });

  const res = await handleSubscribeRequest({
    request,
    env: { RESEND_API_KEY: 're_test_key' },
    fetchImpl,
    limiter: makeLimiter(),
    logger: () => {},
  });

  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
});

test('honeypot silently returns 200 without calling Resend', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; return new Response('', { status: 200 }); };
  const request = new Request('https://www.mlescaille.com/api/subscribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email: 'bot@spam.example', company: 'Spam Corp' }),
  });

  const res = await handleSubscribeRequest({
    request,
    env: { RESEND_API_KEY: 're_test_key' },
    fetchImpl,
    limiter: makeLimiter(),
    logger: () => {},
  });

  assert.equal(res.status, 200);
  assert.equal(called, false);
});

test('rejects cross-origin requests and missing RESEND_API_KEY cleanly', async () => {
  const badOriginReq = new Request('https://www.mlescaille.com/api/subscribe', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      origin: 'https://evil.example',
      host: 'www.mlescaille.com',
    },
    body: JSON.stringify({ email: 'reader@example.com' }),
  });

  const forbidden = await handleSubscribeRequest({
    request: badOriginReq,
    env: { RESEND_API_KEY: 're_test_key' },
    limiter: makeLimiter(),
    logger: () => {},
  });
  assert.equal(forbidden.status, 403);

  const noKeyReq = new Request('https://www.mlescaille.com/api/subscribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email: 'reader@example.com' }),
  });
  const unconfigured = await handleSubscribeRequest({
    request: noKeyReq,
    env: {},
    limiter: makeLimiter(),
    logger: () => {},
  });
  assert.equal(unconfigured.status, 503);
});

test('plain HTML form POST without JS returns styled confirmation page', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ id: 'cnt_456' }), { status: 200 });
  const form = new URLSearchParams({ email: 'nojs@example.com', company: '' });
  const request = new Request('https://www.mlescaille.com/api/subscribe', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'text/html',
    },
    body: form.toString(),
  });

  const res = await handleSubscribeRequest({
    request,
    env: { RESEND_API_KEY: 're_test_key' },
    fetchImpl,
    limiter: makeLimiter(),
    logger: () => {},
  });

  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/html/);
  const html = await res.text();
  assert.match(html, /Subscribed/);
  assert.match(html, /Back to mlescaille\.com/);
});

test('rate limiter blocks excessive sign-up attempts per IP', async () => {
  const limiter = makeLimiter({ perIp: 1 });
  const fetchImpl = async () => new Response(JSON.stringify({ id: 'cnt_1' }), { status: 200 });
  const makeReq = () => new Request('https://www.mlescaille.com/api/subscribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email: 'one@example.com' }),
  });

  const first = await handleSubscribeRequest({
    request: makeReq(),
    clientAddress: '198.51.100.7',
    env: { RESEND_API_KEY: 're_test_key' },
    fetchImpl,
    limiter,
    logger: () => {},
  });
  assert.equal(first.status, 200);

  const second = await handleSubscribeRequest({
    request: makeReq(),
    clientAddress: '198.51.100.7',
    env: { RESEND_API_KEY: 're_test_key' },
    fetchImpl,
    limiter,
    logger: () => {},
  });
  assert.equal(second.status, 429);
});
