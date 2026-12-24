import { PREFIXES, assertReadOnly } from '../../graph/templates.mjs';
import { runSparql } from './graph.mjs';

const PREDICATES = {
  heldRole: 'held role',
  atOrganization: 'at',
  led: 'led',
  envisioned: 'envisioned',
  owned: 'owned',
  ledTo: 'led to',
  documentedIn: 'documented in',
  hasRepo: 'has repo',
  contributedTo: 'contributed to',
  builtWith: 'built with',
  unblocked: 'unblocked',
  explores: 'explores',
};

const TYPE_RANK = [
  ['https://www.mlescaille.com/ns#Page', 'Page', 'Pages'],
  ['https://www.mlescaille.com/ns#Repo', 'Repo', 'Repositories'],
  ['https://www.mlescaille.com/ns#Role', 'Role', 'Roles'],
  ['https://www.mlescaille.com/ns#Interest', 'Interest', 'Interests'],
  ['https://www.mlescaille.com/ns#Project', 'Project', 'Projects'],
  ['https://www.mlescaille.com/ns#Decision', 'Decision', 'Decisions'],
  ['https://www.mlescaille.com/ns#Story', 'Story', 'Stories'],
  ['https://schema.org/Person', 'Person', 'Person'],
  ['https://schema.org/Organization', 'Org', 'Organizations'],
];

const GROUP_ORDER = ['Person', 'Interests', 'Roles', 'Organizations', 'Projects', 'Decisions', 'Stories', 'Repositories', 'Pages'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function localName(iri) {
  if (!iri) return '';
  const cut = Math.max(iri.lastIndexOf('#'), iri.lastIndexOf('/'));
  return iri.slice(cut + 1);
}

function humanPredicate(iri) {
  const name = localName(iri);
  if (PREDICATES[name]) return PREDICATES[name];
  return name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

export function isPublicHttp(url) {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  try {
    const parsed = new URL(url);
    const site = parsed.hostname === 'www.mlescaille.com' || parsed.hostname === 'mlescaille.com';
    if (site && parsed.pathname.startsWith('/kg/')) return false;
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatDate(value) {
  const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(String(value || ''));
  if (!match) return '';
  const [, year, month, day] = match;
  if (day && month) return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
  if (month) return `${MONTHS[Number(month) - 1]} ${year}`;
  return year;
}

function whenText(start, end) {
  const from = formatDate(start);
  const until = formatDate(end);
  if (from && until) return `${from} – ${until}`;
  if (from) return `From ${from}`;
  if (until) return `Until ${until}`;
  return '';
}

export function visitorDescription(text) {
  const value = String(text || '').trim();
  if (!value) return '';
  if (/resume|confirmation|not published|sign-off|disagree|local source/i.test(value)) return '';
  return value;
}

export function displayName(name) {
  return String(name || '').replace(
    'Admin UI for the third-party identifier platform',
    'Admin UI for a third-party identifier platform',
  );
}

function linkLabel(url, pageNames) {
  const bare = url.split('#')[0];
  if (pageNames.get(url)) return pageNames.get(url);
  if (pageNames.get(bare)) return pageNames.get(bare);
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'github.com') {
      const [owner, repo] = parsed.pathname.split('/').filter(Boolean);
      const base = owner && repo ? `${parsed.hostname}/${owner}/${repo}` : parsed.hostname;
      if (parsed.hash) {
        const words = parsed.hash.slice(1).replace(/-/g, ' ');
        return `${base} (${words})`;
      }
      return base;
    }
    const slug = parsed.pathname.split('/').filter(Boolean).pop();
    return slug ? slug.replace(/-/g, ' ') : parsed.hostname;
  } catch {
    return url;
  }
}

function nodeId(iri) {
  if (iri.startsWith('https://www.mlescaille.com/kg/') || iri.startsWith('https://www.mlescaille.com/ns#')) {
    return localName(iri);
  }
  return `url:${iri}`;
}

function pickType(types) {
  for (const [iri, label, group] of TYPE_RANK) {
    if (types.has(iri)) return { type: label, group };
  }
  if ([...types].some(iri => iri.startsWith('http'))) return { type: 'Page', group: 'Pages' };
  return { type: 'Thing', group: 'Pages' };
}

async function query(sparql) {
  return runSparql(`${PREFIXES}\n${assertReadOnly(sparql)}`);
}

export async function publicGraph() {
  const triples = await query(`SELECT ?s ?p ?o ?edge WHERE {
    ?edge rdf:reifies <<( ?s ?p ?o )>> ; ml:review ml:Confirmed .
    FILTER(isIRI(?s) && isIRI(?o))
    FILTER(?p != ml:review && ?p != rdf:type)
  }`);
  const sourceRows = await query(`SELECT ?edge ?source WHERE {
    ?edge ml:review ml:Confirmed ; ml:source ?source .
  }`);
  const names = await query(`SELECT ?s ?name WHERE {
    { ?s schema:name ?name } UNION { ?s schema:roleName ?name }
  }`);
  const descriptions = await query(`SELECT ?s ?desc WHERE { ?s schema:description ?desc }`);
  const dates = await query(`SELECT ?s ?start ?end WHERE {
    ?s schema:startDate|schema:endDate ?any .
    OPTIONAL { ?s schema:startDate ?start }
    OPTIONAL { ?s schema:endDate ?end }
  }`);
  const roleDates = await query(`SELECT ?s ?start ?end WHERE {
    ?who ml:heldRole ?s ~ ?e .
    OPTIONAL { ?e ml:validFrom ?start }
    OPTIONAL { ?e ml:validUntil ?end }
  }`);
  const types = await query(`SELECT ?s ?type WHERE { ?s a ?type FILTER(isIRI(?type)) }`);
  const urls = await query(`SELECT ?s ?url WHERE {
    { ?s schema:url ?url } UNION { ?s schema:codeRepository ?url } UNION { ?s ml:source ?url }
  }`);
  const pages = await query(`SELECT ?s ?name ?url WHERE { ?s a ml:Page ; schema:name ?name ; schema:url ?url }`);

  const pageNames = new Map();
  for (const row of pages) pageNames.set(row.url, displayName(row.name));

  const sourcesByEdge = new Map();
  for (const row of sourceRows) {
    if (!isPublicHttp(row.source)) continue;
    const list = sourcesByEdge.get(row.edge) ?? [];
    if (!list.some(item => item.href === row.source)) {
      list.push({ href: row.source, label: linkLabel(row.source, pageNames) });
    }
    sourcesByEdge.set(row.edge, list);
  }

  const nameByIri = new Map();
  for (const row of names) if (!nameByIri.has(row.s)) nameByIri.set(row.s, displayName(row.name));
  for (const row of pages) if (!nameByIri.has(row.s)) nameByIri.set(row.s, displayName(row.name));

  const descByIri = new Map();
  for (const row of descriptions) {
    const text = visitorDescription(row.desc);
    if (text && !descByIri.has(row.s)) descByIri.set(row.s, text);
  }

  const dateByIri = new Map();
  for (const row of [...roleDates, ...dates]) {
    const prev = dateByIri.get(row.s) ?? { start: '', end: '' };
    dateByIri.set(row.s, { start: row.start || prev.start, end: row.end || prev.end });
  }

  const typesByIri = new Map();
  for (const row of types) {
    const set = typesByIri.get(row.s) ?? new Set();
    set.add(row.type);
    typesByIri.set(row.s, set);
  }

  const linksByIri = new Map();
  for (const row of urls) {
    if (!isPublicHttp(row.url)) continue;
    const list = linksByIri.get(row.s) ?? [];
    if (!list.some(item => item.href === row.url)) {
      list.push({ href: row.url, label: linkLabel(row.url, pageNames) });
    }
    linksByIri.set(row.s, list);
  }
  for (const row of pages) {
    if (!isPublicHttp(row.url)) continue;
    const list = linksByIri.get(row.s) ?? [];
    if (!list.some(item => item.href === row.url)) list.push({ href: row.url, label: linkLabel(row.url, pageNames) });
    linksByIri.set(row.s, list);
  }

  const degree = new Map();
  const edges = triples.map(row => {
    degree.set(row.s, (degree.get(row.s) ?? 0) + 1);
    degree.set(row.o, (degree.get(row.o) ?? 0) + 1);
    const sources = sourcesByEdge.get(row.edge) ?? [];
    return {
      from: nodeId(row.s),
      to: nodeId(row.o),
      predicate: humanPredicate(row.p),
      sources,
    };
  });

  const iris = new Set();
  for (const row of triples) {
    iris.add(row.s);
    iris.add(row.o);
  }

  const nodes = [...iris].map(iri => {
    const id = nodeId(iri);
    const named = nameByIri.get(iri) || (isPublicHttp(iri) ? linkLabel(iri, pageNames) : localName(iri));
    const kind = iri.startsWith('http') && !iri.includes('/kg/') && !(typesByIri.get(iri)?.size)
      ? { type: 'Page', group: 'Pages' }
      : pickType(typesByIri.get(iri) ?? new Set());
    const when = whenText(dateByIri.get(iri)?.start, dateByIri.get(iri)?.end);
    const links = linksByIri.get(iri) ?? (isPublicHttp(iri) ? [{ href: iri, label: linkLabel(iri, pageNames) }] : []);
    return {
      id,
      name: named,
      type: kind.type,
      group: kind.group,
      edgeCount: degree.get(iri) ?? 0,
      description: descByIri.get(iri) || '',
      when,
      links,
    };
  });

  nodes.sort((a, b) => {
    const ga = GROUP_ORDER.indexOf(a.group);
    const gb = GROUP_ORDER.indexOf(b.group);
    return (ga - gb) || a.name.localeCompare(b.name);
  });

  return {
    entityCount: nodes.length,
    edgeCount: edges.length,
    nodes,
    edges,
  };
}
