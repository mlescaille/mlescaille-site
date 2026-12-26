// Deterministic graph freshness detector for mlescaille.com/ask.
// Compares published Markdown posts and optional public GitHub repos against
// graph/public.ttl and the content-addressed freshness ledger (graph/sync-state.json).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const SITE_URL = 'https://www.mlescaille.com';

export function parseFrontmatter(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(raw || ''));
  if (!match) return {};
  const data = {};
  for (const rawLine of match[1].split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const sep = line.indexOf(':');
    if (sep === -1) continue;
    const key = line.slice(0, sep).trim();
    let val = line.slice(sep + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val === 'true') data[key] = true;
    else if (val === 'false') data[key] = false;
    else data[key] = val;
  }
  return data;
}

export function hashContent(text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n').trim();
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function normalizeUrl(url) {
  return String(url || '').replace(/\/+$/, '').toLowerCase();
}

export function emptyLedger(filters = {}) {
  return {
    version: 1,
    filters: {
      includeKinds: Array.isArray(filters.includeKinds) ? [...filters.includeKinds] : ['essay', 'explorable'],
      includeShelves: Array.isArray(filters.includeShelves) ? [...filters.includeShelves] : ['systems'],
      excludeRepos: Array.isArray(filters.excludeRepos) ? [...filters.excludeRepos] : [],
    },
    sources: {},
  };
}

export function readSyncLedger(ledgerPath) {
  if (!ledgerPath || !existsSync(ledgerPath)) return emptyLedger();
  const parsed = JSON.parse(readFileSync(ledgerPath, 'utf8'));
  const base = emptyLedger(parsed.filters || {});
  if (parsed && typeof parsed.sources === 'object' && parsed.sources) {
    base.sources = { ...parsed.sources };
  }
  return base;
}

export function writeSyncLedger(ledgerPath, ledger) {
  const sorted = {};
  for (const key of Object.keys(ledger.sources || {}).sort()) {
    sorted[key] = ledger.sources[key];
  }
  const out = {
    version: ledger.version || 1,
    filters: {
      includeKinds: [...(ledger.filters?.includeKinds || [])],
      includeShelves: [...(ledger.filters?.includeShelves || [])],
      excludeRepos: [...(ledger.filters?.excludeRepos || [])],
    },
    sources: sorted,
  };
  mkdirSync(dirname(ledgerPath), { recursive: true });
  writeFileSync(ledgerPath, `${JSON.stringify(out, null, 2)}\n`, 'utf8');
  return out;
}

function findEntry(ledger, url) {
  if (!ledger?.sources) return null;
  if (ledger.sources[url]) return { key: url, entry: ledger.sources[url] };
  const target = normalizeUrl(url);
  for (const [key, entry] of Object.entries(ledger.sources)) {
    if (normalizeUrl(key) === target) return { key, entry };
  }
  return null;
}

export function refreshLedgerHashes({
  pages = [],
  contentDir,
  ledger = emptyLedger(),
  today = new Date().toISOString().slice(0, 10),
}) {
  const next = {
    ...emptyLedger(ledger.filters),
    sources: { ...(ledger.sources || {}) },
  };
  const indexedUrls = new Set(pages.map(p => normalizeUrl(p.url)));
  if (contentDir && existsSync(contentDir)) {
    for (const file of readdirSync(contentDir).filter(f => f.endsWith('.md')).sort()) {
      const slug = file.replace(/\.md$/, '');
      const url = `${SITE_URL}/writing/${slug}/`;
      if (!indexedUrls.has(normalizeUrl(url))) continue;
      const raw = readFileSync(join(contentDir, file), 'utf8');
      const existing = findEntry(next, url);
      next.sources[existing?.key || url] = {
        ...(existing?.entry || {}),
        type: 'page',
        file: `src/content/work/${file}`,
        sha256: hashContent(raw),
        status: 'indexed',
        lastSyncedAt: today,
      };
    }
  }
  return next;
}

export function scanFreshness({
  pages = [],
  repos = [],
  contentDir,
  ledger = emptyLedger(),
  today = new Date().toISOString().slice(0, 10),
  githubRepos = [],
}) {
  const indexedPages = new Set(pages.map(p => normalizeUrl(p.url)));
  const indexedRepos = new Set(repos.map(r => normalizeUrl(r.url)));
  const allowedKinds = (ledger.filters?.includeKinds || []).map(s => String(s).toLowerCase());
  const allowedShelves = (ledger.filters?.includeShelves || []).map(s => String(s).toLowerCase());
  const excludedRepos = new Set((ledger.filters?.excludeRepos || []).map(s => String(s).toLowerCase()));

  const files = contentDir && existsSync(contentDir)
    ? readdirSync(contentDir).filter(f => f.endsWith('.md')).sort()
    : [];

  const unindexed = [];
  const updated = [];
  const skipped = [];
  let alreadyIndexed = 0;

  for (const file of files) {
    const raw = readFileSync(join(contentDir, file), 'utf8');
    const fm = parseFrontmatter(raw);
    const slug = file.replace(/\.md$/, '');
    const url = `${SITE_URL}/writing/${slug}/`;

    if (fm.draft === true) {
      skipped.push({ file, reason: 'draft' });
      continue;
    }
    const dateStr = fm.date ? String(fm.date).slice(0, 10) : '';
    if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) && dateStr > today) {
      skipped.push({ file, reason: 'future-dated' });
      continue;
    }
    if (fm.external) {
      skipped.push({ file, reason: 'external' });
      continue;
    }

    const match = findEntry(ledger, url);
    if (match?.entry?.status === 'ignored') {
      skipped.push({ file, reason: `ignored:${match.entry.reason || 'ledger'}` });
      continue;
    }

    const sha256 = hashContent(raw);
    if (indexedPages.has(normalizeUrl(url))) {
      alreadyIndexed += 1;
      if (match?.entry?.sha256 && match.entry.sha256 !== sha256) {
        updated.push({
          file: `src/content/work/${file}`,
          slug,
          title: fm.title || basename(slug),
          date: dateStr,
          updatedAt: fm.updatedAt ? String(fm.updatedAt) : '',
          url,
          previousSha256: match.entry.sha256,
          sha256,
        });
      }
      continue;
    }

    const kind = String(fm.kind || '').toLowerCase();
    const shelf = String(fm.shelf || '').toLowerCase();
    if (allowedKinds.length && !allowedKinds.includes(kind)) {
      skipped.push({ file, reason: `kind:${kind || 'none'}` });
      continue;
    }
    if (allowedShelves.length && !allowedShelves.includes(shelf)) {
      skipped.push({ file, reason: `shelf:${shelf || 'none'}` });
      continue;
    }

    unindexed.push({
      file: `src/content/work/${file}`,
      slug,
      title: fm.title || basename(slug),
      kind,
      shelf,
      date: dateStr,
      url,
      sha256,
    });
  }

  const unindexedRepos = [];
  for (const repo of githubRepos || []) {
    const repoUrl = repo.url || repo.html_url || '';
    const fullName = String(repo.fullName || repo.full_name || repo.name || '').toLowerCase();
    const shortName = String(repo.name || '').toLowerCase();
    if (!repoUrl) continue;
    if (repo.fork || repo.archived || repo.private || repo.isPrivate) {
      skipped.push({ repo: fullName || repoUrl, reason: repo.fork ? 'fork' : repo.archived ? 'archived' : 'private' });
      continue;
    }
    if (excludedRepos.has(fullName) || excludedRepos.has(shortName)) {
      skipped.push({ repo: fullName || repoUrl, reason: 'excluded-repo' });
      continue;
    }
    const match = findEntry(ledger, repoUrl);
    if (match?.entry?.status === 'ignored') {
      skipped.push({ repo: fullName || repoUrl, reason: `ignored:${match.entry.reason || 'ledger'}` });
      continue;
    }
    if (indexedRepos.has(normalizeUrl(repoUrl))) continue;
    unindexedRepos.push({
      name: repo.fullName || repo.full_name || repo.name,
      url: repoUrl,
      language: repo.language || '',
      description: repo.description || '',
      pushedAt: repo.pushedAt || repo.pushed_at || '',
    });
  }

  const hasChanges = unindexed.length > 0 || updated.length > 0 || unindexedRepos.length > 0;
  return {
    hasChanges,
    checkedFiles: files.length,
    checkedRepos: (githubRepos || []).length,
    alreadyIndexed,
    skipped,
    unindexed,
    updated,
    unindexedRepos,
  };
}

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function formatMarkdownSummary(diff, closableTodos = []) {
  const lines = ['## /ask Knowledge Graph Freshness Report', ''];
  if (!diff.hasChanges && !closableTodos.length) {
    lines.push('All published systems essays and tracked repositories are in sync with `graph/public.ttl`.');
    return lines.join('\n');
  }
  if (diff.unindexed.length) {
    lines.push('### Newly published essays not yet in `graph/public.ttl`');
    for (const item of diff.unindexed) {
      lines.push(`- **${item.title}** (${item.date || 'undated'}) — \`${item.file}\` ([page](${item.url}))`);
    }
    lines.push('');
  }
  if (diff.updated.length) {
    lines.push('### Indexed essays modified since last graph sync');
    for (const item of diff.updated) {
      lines.push(`- **${item.title}**${item.updatedAt ? ` (updated ${item.updatedAt})` : ''} — \`${item.file}\` ([page](${item.url}))`);
    }
    lines.push('');
  }
  if (diff.unindexedRepos.length) {
    lines.push('### New public GitHub repositories not yet in `graph/public.ttl`');
    for (const repo of diff.unindexedRepos) {
      lines.push(`- **${repo.name}**${repo.language ? ` (${repo.language})` : ''} — ${repo.url}`);
    }
    lines.push('');
  }
  if (closableTodos.length) {
    lines.push('### Open project `ml:Todo` items to check against new work');
    for (const todo of closableTodos) {
      lines.push(`- \`${todo.todo.split('/').pop()}\`: ${todo.question}${todo.page ? ` (page: ${todo.page})` : ''}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function formatTelegramHtml(diff, closableTodos = []) {
  const parts = ['<b>/ask graph freshness update</b>'];
  if (diff.unindexed.length) {
    parts.push(`\n<b>New essays (${diff.unindexed.length}):</b>`);
    for (const item of diff.unindexed) {
      parts.push(`• <a href="${escapeHtml(item.url)}">${escapeHtml(item.title)}</a> (${escapeHtml(item.date || 'new')})`);
    }
  }
  if (diff.updated.length) {
    parts.push(`\n<b>Edited indexed essays (${diff.updated.length}):</b>`);
    for (const item of diff.updated) {
      parts.push(`• <a href="${escapeHtml(item.url)}">${escapeHtml(item.title)}</a>`);
    }
  }
  if (diff.unindexedRepos.length) {
    parts.push(`\n<b>New public repos (${diff.unindexedRepos.length}):</b>`);
    for (const repo of diff.unindexedRepos) {
      parts.push(`• <a href="${escapeHtml(repo.url)}">${escapeHtml(repo.name)}</a>`);
    }
  }
  if (closableTodos.length) {
    parts.push(`\n<b>Closable Todos:</b> ${closableTodos.length}`);
  }
  parts.push('\nRun your ask-folio sync pass on a feature branch to propose the graph PR.');
  return parts.join('\n');
}

export async function fetchPublicGithubRepos(username, { token = process.env.GITHUB_TOKEN, fetchImpl = fetch } = {}) {
  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': 'mlescaille-site-graph-freshness',
  };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetchImpl(`https://api.github.com/users/${encodeURIComponent(username)}/repos?type=owner&sort=pushed&per_page=100`, { headers });
  if (!res.ok) throw new Error(`GitHub API error ${res.status} listing repos for ${username}`);
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : []).map(r => ({
    name: r.name,
    fullName: r.full_name,
    url: r.html_url,
    description: r.description || '',
    language: r.language || '',
    pushedAt: r.pushed_at || '',
    fork: Boolean(r.fork),
    archived: Boolean(r.archived),
    private: Boolean(r.private),
  }));
}
