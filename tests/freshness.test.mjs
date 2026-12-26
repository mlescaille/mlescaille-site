import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { catalogFiles } from '../src/ask/graph.mjs';
import {
  emptyLedger,
  formatMarkdownSummary,
  formatTelegramHtml,
  readSyncLedger,
  refreshLedgerHashes,
  scanFreshness,
} from '../src/ask/freshness.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('current site content is in sync with graph/public.ttl and graph/sync-state.json', async () => {
  const { pages, repos } = await catalogFiles();
  const ledger = readSyncLedger(join(root, 'graph/sync-state.json'));
  const diff = scanFreshness({
    pages,
    repos,
    contentDir: join(root, 'src/content/work'),
    ledger,
  });
  assert.equal(diff.hasChanges, false, JSON.stringify(diff, null, 2));
  assert.equal(diff.unindexed.length, 0);
  assert.equal(diff.updated.length, 0);
  assert.ok(diff.alreadyIndexed >= 18);
});

test('freshness scanner skips poems, drafts, future posts, and ignored items while catching new posts, edits, and repos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'site-freshness-'));
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'indexed-post.md'), `---
title: "Indexed Essay"
kind: essay
shelf: systems
date: 2026-12-01
draft: false
---
Version 1.`);
    writeFileSync(join(dir, 'new-post.md'), `---
title: "Fresh Systems Essay"
kind: explorable
shelf: systems
date: 2026-12-20
draft: false
---
Brand new work.`);
    writeFileSync(join(dir, 'poem.md'), `---
title: "Short Poem"
kind: poem
date: 2026-12-20
draft: false
---
Poem text.`);
    writeFileSync(join(dir, 'scheduled.md'), `---
title: "Scheduled Post"
kind: essay
shelf: systems
date: 2099-01-01
draft: false
---
Not live yet.`);
    writeFileSync(join(dir, 'ignored.md'), `---
title: "Declined Essay"
kind: essay
shelf: systems
date: 2026-12-10
draft: false
---
Owner declined.`);

    const pages = [{ name: 'Indexed Essay', url: 'https://www.mlescaille.com/writing/indexed-post/' }];
    const repos = [{ name: 'mlescaille/tanis', url: 'https://github.com/mlescaille/tanis' }];
    const ledger = refreshLedgerHashes({
      pages,
      contentDir: dir,
      ledger: emptyLedger({ includeKinds: ['essay', 'explorable'], includeShelves: ['systems'], excludeRepos: ['mlescaille/bounce'] }),
      today: '2026-12-26',
    });
    ledger.sources['https://www.mlescaille.com/writing/ignored/'] = {
      type: 'page',
      status: 'ignored',
      reason: 'owner-declined',
      lastSyncedAt: '2026-12-26',
    };

    // Modify the already-indexed post to trigger SHA-256 edit detection
    writeFileSync(join(dir, 'indexed-post.md'), `---
title: "Indexed Essay"
kind: essay
shelf: systems
date: 2026-12-01
updatedAt: 2026-12-26
draft: false
---
Version 2 with new benchmarks.`);

    const diff = scanFreshness({
      pages,
      repos,
      contentDir: dir,
      ledger,
      today: '2026-12-26',
      githubRepos: [
        { name: 'tanis', fullName: 'mlescaille/tanis', url: 'https://github.com/mlescaille/tanis', fork: false, archived: false },
        { name: 'bounce', fullName: 'mlescaille/bounce', url: 'https://github.com/mlescaille/bounce', fork: false, archived: false },
        { name: 'new-lab', fullName: 'mlescaille/new-lab', url: 'https://github.com/mlescaille/new-lab', language: 'TypeScript', fork: false, archived: false },
      ],
    });

    assert.equal(diff.hasChanges, true);
    assert.deepEqual(diff.unindexed.map(i => i.slug), ['new-post']);
    assert.deepEqual(diff.updated.map(i => i.slug), ['indexed-post']);
    assert.deepEqual(diff.unindexedRepos.map(r => r.name), ['mlescaille/new-lab']);
    assert.match(formatMarkdownSummary(diff), /Fresh Systems Essay/);
    assert.match(formatMarkdownSummary(diff), /Indexed Essay/);
    assert.match(formatMarkdownSummary(diff), /mlescaille\/new-lab/);
    assert.match(formatTelegramHtml(diff), /Fresh Systems Essay/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
