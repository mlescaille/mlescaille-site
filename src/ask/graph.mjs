import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from 'oxigraph';
import { PREFIXES, T, assertReadOnly } from '../../graph/templates.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const KG = 'https://www.mlescaille.com/kg/';

let store;
let opening;

async function text(name) {
  const file = join(root, 'graph', name);
  if (existsSync(file)) return readFileSync(file, 'utf8');
  // The serverless bundle does not contain the repo tree. Vite inlines the
  // ?raw module, which is only imported when the files are not on disk.
  const mod = name === 'ontology.ttl'
    ? await import('../../graph/ontology.ttl?raw')
    : await import('../../graph/public.ttl?raw');
  return mod.default;
}

async function db() {
  if (store) return store;
  if (!opening) {
    opening = (async () => {
      const next = new Store();
      next.load(await text('ontology.ttl'), { format: 'text/turtle' });
      next.load(await text('public.ttl'), { format: 'text/turtle' });
      store = next;
      return next;
    })();
  }
  return opening;
}

export function termValue(term) {
  if (term == null) return '';
  return typeof term.value === 'string' ? term.value : '';
}

export async function runSparql(sparql) {
  const query = assertReadOnly(sparql);
  return [...(await db()).query(query)].map(row => {
    const out = {};
    for (const [key, term] of row) out[key] = termValue(term);
    return out;
  });
}

export async function runTemplate(name, slots = {}) {
  const build = T[name];
  if (!build) throw new Error('unknown template');
  const started = Date.now();
  const rows = await runSparql(`${PREFIXES}\n${build(slots)}`);
  return { rows, ms: Date.now() - started };
}

function localName(iri) {
  if (!iri) return '';
  const hash = iri.lastIndexOf('#');
  const slash = iri.lastIndexOf('/');
  return iri.slice(Math.max(hash, slash) + 1);
}

function safeIri(iri) {
  if (!iri.startsWith(KG) || /[<>"\s{}]/.test(iri)) return null;
  return iri;
}

// A graph node such as :mari-account-2026-11 is an IRI under /kg/ and has no page.
export function isCitedUrl(url) {
  if (!url || !url.startsWith('http')) return false;
  try {
    const parsed = new URL(url);
    const site = parsed.hostname === 'www.mlescaille.com' || parsed.hostname === 'mlescaille.com';
    if (site && parsed.pathname.startsWith('/kg/')) return false;
    return true;
  } catch {
    return false;
  }
}

// Fixed lookups. The IRIs come from query results, never from the question.
export async function sourcesFor(iris) {
  const safe = [...new Set(iris.map(safeIri).filter(Boolean))];
  const map = new Map();
  if (!safe.length) return map;
  const values = safe.map(iri => `<${iri}>`).join(' ');
  const rows = await runSparql(`${PREFIXES}
SELECT ?edge ?source WHERE { VALUES ?edge { ${values} } ?edge ml:source ?source }`);
  for (const row of rows) {
    if (!isCitedUrl(row.source)) continue;
    const list = map.get(row.edge) ?? [];
    list.push(row.source);
    map.set(row.edge, list);
  }
  return map;
}

let reviews;
let names;
let roleEdges;
let orgEdges;
let title;
let files;

export async function reviewByIri() {
  if (reviews) return reviews;
  const rows = await runSparql(`${PREFIXES}
SELECT ?s ?state WHERE { ?s ml:review ?state }`);
  reviews = new Map();
  for (const row of rows) reviews.set(row.s, localName(row.state));
  return reviews;
}

export async function reviewByName() {
  if (names) return names;
  const rows = await runSparql(`${PREFIXES}
SELECT ?name ?state WHERE {
  ?s ml:review ?state .
  { ?s schema:name ?name } UNION { ?s schema:roleName ?name }
}`);
  names = new Map();
  for (const row of rows) {
    const state = localName(row.state);
    const prev = names.get(row.name);
    if (!prev || state === 'Confirmed') names.set(row.name, state);
  }
  return names;
}

export async function roleEdgeReview() {
  if (roleEdges) return roleEdges;
  const rows = await runSparql(`${PREFIXES}
SELECT ?role ?state WHERE {
  :mari ml:heldRole ?r ~ ?e .
  ?r schema:roleName ?role .
  ?e ml:review ?state .
}`);
  roleEdges = new Map(rows.map(row => [row.role, localName(row.state)]));
  return roleEdges;
}

export async function orgEdgeReview() {
  if (orgEdges) return orgEdges;
  const rows = await runSparql(`${PREFIXES}
SELECT ?role ?state WHERE {
  ?r ml:atOrganization ?o ~ ?e .
  ?r schema:roleName ?role .
  ?e ml:review ?state .
}`);
  orgEdges = new Map(rows.map(row => [row.role, localName(row.state)]));
  return orgEdges;
}

export async function currentTitle() {
  if (title != null) return title;
  const rows = await runSparql(`${PREFIXES}
SELECT ?title WHERE { :mari schema:jobTitle ?title }`);
  title = rows[0]?.title ?? '';
  return title;
}

export async function catalogFiles() {
  if (files) return files;
  const pages = await runSparql(`${PREFIXES}
SELECT ?name ?url WHERE { ?p a ml:Page ; schema:name ?name ; schema:url ?url }
ORDER BY ?name`);
  const repos = await runSparql(`${PREFIXES}
SELECT ?name ?url WHERE { ?r a ml:Repo ; schema:name ?name ; schema:codeRepository ?url }
ORDER BY ?name`);
  files = {
    pages: pages.map(row => ({ name: row.name, url: row.url, kind: 'page' })),
    repos: repos.map(row => ({ name: row.name, url: row.url, kind: 'repo' })),
  };
  return files;
}

export function pagePath(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'www.mlescaille.com' || parsed.hostname === 'mlescaille.com') {
      return parsed.pathname;
    }
  } catch {
    return '';
  }
  return url;
}

export function edgeLabel(iri) {
  if (!iri.startsWith(`${KG}edge/`)) return iri;
  return `e:${iri.slice(`${KG}edge/`.length)}`;
}
