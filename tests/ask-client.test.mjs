import assert from 'node:assert/strict';
import test from 'node:test';
import { historyLine, normalizeHistory, prepareView, readStoredHistory, recoveryStarters, remember, searchSummary } from '../src/ask/history.mjs';
import { originAllowed } from '../src/ask/origin.mjs';

function request({ url, origin, host, forwarded }) {
  const headers = new Map();
  if (origin) headers.set('origin', origin);
  if (host) headers.set('host', host);
  if (forwarded) headers.set('x-forwarded-host', forwarded);
  return { url, headers: { get: name => headers.get(name) ?? null } };
}

test('a browser on the live site is allowed when Vercel rewrites the request URL', () => {
  const live = request({
    url: 'https://mlescaille-site-abc.vercel.app/api/ask',
    origin: 'https://www.mlescaille.com',
    host: 'mlescaille-site-abc.vercel.app',
    forwarded: 'www.mlescaille.com',
  });
  assert.equal(originAllowed(live), true);
  assert.equal(originAllowed(request({ url: live.url, origin: 'https://evil.example', forwarded: 'www.mlescaille.com' })), false);
  assert.equal(originAllowed(request({ url: 'https://www.mlescaille.com/api/ask' })), true);
  assert.equal(originAllowed(request({ url: 'https://127.0.0.1:4321/api/ask', origin: 'http://127.0.0.1:4321', host: '127.0.0.1:4321' })), true);
});

test('a stale saved chat cannot crash the next question', () => {
  const stale = [
    { question: 'old shape', answer: 'quoted prose' },
    'nope',
    null,
    { body: { steps: [null] } },
    { question: 'Has she mentored people?', body: { steps: [null, { gap: true }], cards: [null, { title: 'Mentoring', badge: 'draft' }] } },
  ];
  assert.deepEqual(normalizeHistory(stale).map(item => item.question), ['Has she mentored people?']);
  assert.doesNotThrow(() => historyLine(stale[3]));
  assert.equal(historyLine(stale[3]), 'today · 0 edges');
  const view = prepareView(stale[4].body);
  assert.equal(view.cards.length, 1);
  assert.equal(view.cards[0].title, 'Mentoring');

  const storage = {
    sessionStorage: { getItem: () => JSON.stringify(stale) },
    localStorage: { getItem: () => '{not json' },
  };
  assert.equal(readStoredHistory(storage).length, 1);

  const first = remember([], 'How does she lead across teams?', { steps: [{ from: 'a', to: 'b' }], cards: [] });
  const second = remember(first, 'Has she mentored people?', { steps: [{ from: 'c', to: 'd' }], cards: [{ title: 'Venus IT' }] });
  assert.deepEqual(second.map(item => item.question), ['Has she mentored people?', 'How does she lead across teams?']);
  assert.equal(second[1].body.steps[0].from, 'a');
  const again = remember([...stale, ...second], 'Has she mentored people?', { steps: [], cards: [] });
  assert.equal(again.filter(item => item.question === 'Has she mentored people?').length, 1);
  assert.equal(again[0].question, 'Has she mentored people?');
});

test('recoveryStarters offers unasked Start here prompts inline on empty results', () => {
  const starters = [
    'What has she built with agents?',
    'Show me leadership.',
    'How does she lead across teams?',
    'Has she mentored people?',
    'What led to Lore?',
  ];

  // Fresh visitor gets the first 3 starters.
  assert.deepEqual(recoveryStarters(starters, [], 3), starters.slice(0, 3));

  // Already-asked starters are skipped in favor of fresh ones.
  const hist = [
    { question: 'What has she built with agents?', body: { steps: [] } },
    { question: 'Show me leadership.', body: { steps: [] } },
  ];
  assert.deepEqual(recoveryStarters(starters, hist, 3), [
    'How does she lead across teams?',
    'Has she mentored people?',
    'What led to Lore?',
  ]);

  // If the visitor has asked all starters, still falls back so there is always a way back in.
  const allAsked = starters.map(question => ({ question, body: { steps: [] } }));
  assert.equal(recoveryStarters(starters, allAsked, 3).length, 3);

  // Empty starters returns empty cleanly.
  assert.deepEqual(recoveryStarters([], hist, 3), []);

  // prepareView preserves unknown flag cleanly.
  assert.equal(prepareView({ unknown: true, gap: 'Not written up yet.' }).unknown, true);
  assert.equal(prepareView({ unknown: false }).unknown, false);

  // searchSummary uses calm phrasing on unknown replies (including legacy saved history).
  assert.equal(searchSummary({ unknown: true, searched: 'the public graph' }), 'searched the public graph');
  assert.equal(searchSummary({ unknown: true, searched: 'no matching path' }), 'searched the public graph');
  assert.equal(searchSummary({ unknown: false, searched: 'skills: agents' }), 'searched skills: agents');
  assert.equal(searchSummary({ unknown: false, searched: '' }), 'walk did not finish');
});
