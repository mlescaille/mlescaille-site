// Closed catalog. A question selects a template id and slots from this list.
// Nothing in the question text is copied into SPARQL.

const LEADERSHIP = ['sk-technical-leadership', 'sk-alignment', 'sk-community', 'sk-cross-team-influence', 'sk-growing-engineers', 'sk-teaching'];

// Offered chips. scripts/check-starters.mjs and the /ask page both refuse to
// build if any of these lacks a real public answer. Free-text routing below
// can still answer questions that are not chips.
export const STARTERS = [
  'What is she focused on lately?',
  'What has she built with agents?',
  'Show me her distributed systems work.',
  'Show me leadership.',
  'How does she lead across teams?',
  'Has she mentored people?',
];

const CATALOG = [
  {
    test: q => /\b(interests?|exploring|explorations?|research questions?|curious about|focused on|focusing on|lately)\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-interests'] },
    searched: 'interests and active explorations',
    gaps: ['sk-interests'],
  },
  {
    test: q => /\bteam programming interface\b/.test(q),
    template: 'neighbors',
    slots: { node: 'int-what-operation-sets-in-motion' },
    searched: 'one hop from Team Programming Interface',
  },
  {
    test: q => /\bled to tanis\b/.test(q),
    template: 'causes',
    slots: { node: 'proj-tanis' },
    searched: 'what led to Tanis',
  },
  {
    test: q => /\b(tanis|bloom filters?|cell based)\b/.test(q),
    template: 'neighbors',
    slots: { node: 'proj-tanis' },
    searched: 'one hop from Tanis',
  },
  {
    test: q => /\bled to (a2a|auth broker)\b/.test(q),
    template: 'causes',
    slots: { node: 'proj-a2a-auth-broker' },
    searched: 'what led to A2A Auth Broker',
  },
  {
    test: q => /\b(a2a|auth broker|post quantum|ml ?dsa(?:65)?|dpop)\b/.test(q),
    template: 'neighbors',
    slots: { node: 'proj-a2a-auth-broker' },
    searched: 'one hop from A2A Auth Broker',
  },
  {
    test: q => /\bled to (architecture taste|arch taste)\b/.test(q),
    template: 'causes',
    slots: { node: 'proj-architecture-taste' },
    searched: 'what led to Architecture Taste',
  },
  {
    test: q => /\b(architecture taste|taste gap|opposite test|solar)\b/.test(q),
    template: 'neighbors',
    slots: { node: 'proj-architecture-taste' },
    searched: 'one hop from Architecture Taste',
  },
  {
    test: q => /\bled to (ask folio|interviewable resume)\b/.test(q),
    template: 'causes',
    slots: { node: 'proj-ask-folio' },
    searched: 'what led to ask-folio',
  },
  {
    test: q => /\b(ask folio|interviewable resume|oxigraph|rdf|sparql)\b/.test(q),
    template: 'neighbors',
    slots: { node: 'proj-ask-folio' },
    searched: 'one hop from ask-folio',
  },
  {
    test: q => /\bagent licen[sc]e\b/.test(q),
    template: 'neighbors',
    slots: { node: 'proj-agent-license' },
    searched: 'one hop from Agent License',
  },
  {
    test: q => /\b(authorization eval|authz)\b/.test(q),
    template: 'neighbors',
    slots: { node: 'proj-authz-evals' },
    searched: 'one hop from the authorization eval',
  },
  {
    test: q => /\b(buy-in|buy in|big change)\b/.test(q),
    template: 'causes',
    slots: { node: 'proj-relationship-platform' },
    searched: 'what led to the identity connections platform',
  },
  {
    test: q => /\bled to lore\b/.test(q),
    template: 'causes',
    slots: { node: 'proj-lore' },
    searched: 'what led to Lore',
  },
  {
    test: q => /\blead across teams\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-cross-team-influence', 'sk-alignment'] },
    searched: 'skills: leading across teams · alignment',
    gaps: ['sk-cross-team-influence', 'sk-alignment'],
  },
  {
    test: q => /\bmentor/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-growing-engineers', 'sk-community', 'sk-teaching'] },
    searched: 'skills: growing engineers · community · teaching',
    gaps: ['sk-growing-engineers', 'sk-community', 'sk-teaching'],
  },
  {
    test: q => /\b(taught|teaching)\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-teaching', 'sk-growing-engineers'] },
    searched: 'skills: teaching · growing engineers',
    gaps: ['sk-teaching', 'sk-growing-engineers'],
  },
  {
    test: q => /\bleadership\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: LEADERSHIP },
    searched: 'skills: technical leadership · alignment · community · leading across teams · growing engineers · teaching',
    gaps: LEADERSHIP,
  },
  {
    test: q => /\bagents?\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-agent-evals', 'sk-agent-authority', 'sk-ai-assisted-dev'] },
    searched: 'skills: agent evals · agent authority · AI-assisted dev',
    gaps: ['sk-agent-evals', 'sk-agent-authority', 'sk-ai-assisted-dev'],
  },
  {
    test: q => /\b(incident|incidents|debug(?:ging)?)\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-debugging'] },
    searched: 'skills: debugging',
    gaps: ['sk-debugging'],
  },
  {
    test: q => /\b(worked|work history|roles|employment)\b/.test(q),
    template: 'roles',
    slots: {},
    searched: 'roles she has held',
  },
  {
    test: q => /\b(driven|drove|end to end)\b/.test(q),
    template: 'drove',
    slots: {},
    searched: 'led · envisioned · owned',
  },
  {
    test: q => /\bprivacy\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-privacy-by-design'] },
    searched: 'skills: privacy by design',
    gaps: ['sk-privacy-by-design'],
  },
  {
    test: q => /\b(distributed|migration)\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-distributed-systems', 'sk-migration'] },
    searched: 'skills: distributed systems · migration',
    gaps: ['sk-distributed-systems', 'sk-migration'],
  },
  {
    test: q => /\binterview/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-interviewing'] },
    searched: 'skills: interviewing',
    gaps: ['sk-interviewing'],
  },
  {
    test: q => /\btools?\b/.test(q),
    template: 'tools',
    slots: {},
    searched: 'tools, by how many projects use them',
  },
  {
    test: q => /\bfounded\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-entrepreneurship', 'sk-community'] },
    searched: 'skills: entrepreneurship · community',
    gaps: ['sk-entrepreneurship', 'sk-community'],
  },
  {
    test: q => /\b(cloudflare|durable objects|edge|architecture)\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-architecture', 'sk-distributed-systems'] },
    searched: 'skills: architecture · distributed systems',
    gaps: ['sk-architecture', 'sk-distributed-systems'],
  },
  {
    test: q => /\b(security|authorization)\b/.test(q),
    template: 'skill_evidence',
    slots: { skills: ['sk-authz', 'sk-agent-authority'] },
    searched: 'skills: authorization · agent authority',
    gaps: ['sk-authz', 'sk-agent-authority'],
  },
];

export function routeQuestion(question) {
  const text = String(question ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const year = /\bwhat was she doing in ((?:19|20)\d{2})\b/.exec(text);
  if (year) {
    return {
      template: 'in_year',
      slots: { year: Number(year[1]) },
      searched: `year ${year[1]}`,
      year: Number(year[1]),
    };
  }
  const hit = CATALOG.find(entry => entry.test(text));
  if (!hit) return { unknown: true };
  return {
    template: hit.template,
    slots: hit.slots,
    searched: hit.searched,
    gaps: hit.gaps,
  };
}
