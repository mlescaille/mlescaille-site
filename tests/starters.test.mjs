import assert from 'node:assert/strict';
import test from 'node:test';
import { STARTERS } from '../src/ask/questions.mjs';
import { auditStarters } from '../src/ask/starters.mjs';

const RETIRED = [
  'What has she taught?',
  'How does she handle incidents?',
  'How does she debug?',
  'What led to Lore?',
  'Where has she worked?',
  'How does she interview?',
  'Tools she uses most',
  'What was she doing in 2020?',
];

test('every offered starter is backed by the public graph', async () => {
  const rows = await auditStarters(STARTERS);
  assert.equal(rows.length, STARTERS.length);
  for (const row of rows) {
    assert.equal(row.pass, true, `${row.question}: ${row.failures.join('; ')}`);
    assert.ok(row.cards >= 2, row.question);
    assert.ok(row.confirmed >= 1, row.question);
    assert.ok(row.links >= 1, row.question);
    assert.equal(row.mirrored, 0, row.question);
  }
});

test('starters that cannot clear the gate are not offered', () => {
  for (const question of RETIRED) {
    assert.equal(STARTERS.includes(question), false, question);
  }
});
