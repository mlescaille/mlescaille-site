import { appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PREFIXES } from '../graph/templates.mjs';
import { catalogFiles, runSparql } from '../src/ask/graph.mjs';
import {
  fetchPublicGithubRepos,
  formatMarkdownSummary,
  formatTelegramHtml,
  readSyncLedger,
  refreshLedgerHashes,
  scanFreshness,
  writeSyncLedger,
} from '../src/ask/freshness.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const contentDir = join(root, 'src/content/work');
const ledgerPath = join(root, 'graph/sync-state.json');

const args = process.argv.slice(2);
let githubUser = '';
let initLedger = false;
let notify = false;
let jsonOut = false;

for (let i = 0; i < args.length; i += 1) {
  const token = args[i];
  if (token === '--github-user') githubUser = args[++i] || '';
  else if (token === '--init-ledger') initLedger = true;
  else if (token === '--notify') notify = true;
  else if (token === '--json') jsonOut = true;
}

const { pages, repos } = await catalogFiles();
const ledger = readSyncLedger(ledgerPath);

if (initLedger) {
  const updated = refreshLedgerHashes({ pages, contentDir, ledger });
  writeSyncLedger(ledgerPath, updated);
  console.log(`Refreshed ${Object.keys(updated.sources).length} entries in graph/sync-state.json.`);
  process.exit(0);
}

const githubRepos = githubUser ? await fetchPublicGithubRepos(githubUser) : [];
const diff = scanFreshness({ pages, repos, contentDir, ledger, githubRepos });

// Surface open project Todos only when a newly published essay or repo arrived.
const closableTodos = diff.hasChanges
  ? await runSparql(`${PREFIXES}
SELECT DISTINCT ?todo ?target ?question WHERE {
  ?todo a ml:Todo ; ml:todoFor ?target ; ml:question ?question .
  ?target a ml:Project .
}`)
  : [];

if (jsonOut) {
  console.log(JSON.stringify({ ...diff, closableTodos }, null, 2));
} else {
  console.log(formatMarkdownSummary(diff, closableTodos));
}

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${formatMarkdownSummary(diff, closableTodos)}\n`);
}

if (notify && diff.hasChanges) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    console.log('Skipping Telegram notification (TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set).');
  } else {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: formatTelegramHtml(diff, closableTodos),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error(`Telegram notification failed: ${res.status} ${body}`);
      process.exitCode = 1;
    } else {
      console.log('Sent Telegram graph freshness notification.');
    }
  }
}
