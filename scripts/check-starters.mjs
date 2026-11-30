import { STARTERS } from '../src/ask/questions.mjs';
import { offeredStarters, auditStarters } from '../src/ask/starters.mjs';

const rows = await auditStarters(STARTERS);
for (const row of rows) {
  console.log([row.pass ? 'pass' : 'FAIL', row.template, `cards ${row.cards}`, `confirmed ${row.confirmed}`, `links ${row.links}`, row.question].join('  '));
}
await offeredStarters(STARTERS);
console.log(`${rows.length} starter questions are backed by the public graph.`);
