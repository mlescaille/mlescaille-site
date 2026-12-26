import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PREFIXES } from '../graph/templates.mjs';
import { runSparql } from '../src/ask/graph.mjs';
import { inspectorHeading } from '../src/ask/client.js';
import { isPublicHttp, publicGraph } from '../src/ask/public-graph.mjs';
import { GET } from '../src/pages/api/graph.js';

const BANNED_KEYS = ['badge', 'confidence', 'confirmed', 'draft', 'objectDraft', 'conf', 'review'];
const BANNED_LABELS = /\bDraft\b|\bConfirmed\b|\bml:review\b|\bml:Draft\b|\bml:Confirmed\b|\bunconfirmed\b|\bconfidence\b/;

function walkKeys(value) {
  if (Array.isArray(value)) return value.forEach(walkKeys);
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) {
    assert.equal(BANNED_KEYS.includes(key), false, key);
    walkKeys(value[key]);
  }
}

test('the public graph view is only confirmed edges and public sources', async () => {
  const graph = await publicGraph();
  walkKeys(graph);
  const body = JSON.stringify(graph);
  assert.equal(BANNED_LABELS.test(body), false);
  assert.match(body, /code review/);
  const confirmed = await runSparql(`${PREFIXES}
SELECT ?edge WHERE { ?edge ml:review ml:Confirmed ; rdf:reifies ?t }`);
  assert.equal(graph.edgeCount, confirmed.length);
  assert.equal(graph.entityCount, graph.nodes.length);
  assert.equal(graph.nodes.some(node => node.name === 'VoiceFirst Weekly'), false);
  assert.equal(graph.nodes.some(node => node.name === 'Lore' && node.type === 'Project'), true);
  assert.equal(graph.nodes.some(node => node.name === 'Tanis' && node.type === 'Project'), true);
  assert.equal(graph.nodes.some(node => node.name === 'ask-folio' && node.type === 'Project'), true);
  assert.equal(graph.nodes.some(node => node.name === 'Architecture Taste' && node.type === 'Project'), true);
  assert.equal(graph.nodes.some(node => node.name === 'A2A Auth Broker' && node.type === 'Project'), true);
  assert.equal(graph.nodes.filter(node => node.group === 'Interests').length, 7);
  assert.equal(graph.nodes.some(node => node.name === 'Senior Software Engineer'), true);
  for (const edge of graph.edges) {
    for (const source of edge.sources) assert.equal(isPublicHttp(source.href), true, source.href);
  }
  for (const node of graph.nodes) {
    for (const link of node.links) assert.equal(isPublicHttp(link.href), true, link.href);
    assert.equal(/resume-general|confirmed-|mari-account|linkedin-|career-memo/i.test(JSON.stringify(node)), false, node.name);
  }
  const admin = graph.nodes.find(node => node.id === 'proj-partner-admin-ui');
  assert.match(admin.name, /Admin UI for a third-party identifier platform/);
  assert.equal(admin.name.includes('for the third-party'), false);
});

test('a browser origin can read the graph endpoint', async () => {
  const headers = new Map([
    ['origin', 'https://www.mlescaille.com'],
    ['x-forwarded-host', 'www.mlescaille.com'],
  ]);
  const response = await GET({
    request: { url: 'https://internal.vercel.app/api/graph', headers: { get: name => headers.get(name) ?? null } },
  });
  assert.equal(response.status, 200);
  const graph = await response.json();
  assert.ok(graph.edgeCount >= 90, `expected at least 90 confirmed edges, got ${graph.edgeCount}`);
  assert.ok(graph.entityCount >= 65, `expected at least 65 confirmed entities, got ${graph.entityCount}`);
  assert.equal(graph.entityCount, graph.nodes.length);
  assert.equal(graph.edgeCount, graph.edges.length);
  walkKeys(graph);
});

test('the inspector heading names one entity type in the singular', () => {
  const samples = [
    ['Person', 'Person'],
    ['Interest', 'Interests'],
    ['Role', 'Roles'],
    ['Org', 'Organizations'],
    ['Project', 'Projects'],
    ['Decision', 'Decisions'],
    ['Story', 'Stories'],
    ['Repo', 'Repositories'],
    ['Page', 'Pages'],
  ];
  for (const [type, group] of samples) {
    assert.equal(inspectorHeading({ type, group }), type);
    assert.notEqual(inspectorHeading({ type, group }), group.toUpperCase());
  }
});

test('the phone layout drills into the inspector', () => {
  const css = readFileSync(new URL('../src/pages/ask.astro', import.meta.url), 'utf8');
  const mobile = css.slice(css.indexOf('@media (max-width:700px)'));
  assert.match(mobile, /\.work-a \.pane-list\{display:none\}/);
  assert.match(mobile, /\.mobile-back\{display:flex/);
  assert.match(mobile, /\.work-a\.is-list \.pane-inspect\{display:none\}/);
  assert.match(css, /id="graph-back"/);
  assert.equal(css.includes('class="ghost"'), false);
});
