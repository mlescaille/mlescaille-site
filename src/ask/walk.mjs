import {
  catalogFiles,
  currentTitle,
  edgeLabel,
  pagePath,
  reviewByIri,
  reviewByName,
  roleEdgeReview,
  runTemplate,
  sourcesFor,
} from './graph.mjs';
import { routeQuestion } from './questions.mjs';

function pagesOf(row) {
  return (row.pages || '').split(/\s+/).map(pagePath).filter(Boolean);
}

async function stepReview(edgeIri, objectName, roleName) {
  const edgeState = edgeIri ? (await reviewByIri()).get(edgeIri) : (await roleEdgeReview()).get(roleName);
  const objectState = (await reviewByName()).get(objectName);
  return {
    confirmed: edgeState === 'Confirmed',
    draft: edgeState === 'Draft' || (edgeState !== 'Confirmed' && objectState === 'Draft'),
    objectDraft: objectState === 'Draft',
  };
}

function fileSlug(url) {
  const path = pagePath(url);
  const parts = path.split('/').filter(Boolean);
  return parts.at(-1) ? `${parts.at(-1)}.md` : path;
}

export async function answerQuestion(question) {
  const route = routeQuestion(question);
  if (route.unknown) {
    return {
      question,
      unknown: true,
      template: null,
      searched: 'no matching path',
      ms: 0,
      steps: [],
      paragraphs: [],
      gap: 'Not written up yet. That question is not a path in the public graph.',
      files: await filePanel([]),
      counts: { edges: 0, pages: 0, gaps: 1 },
    };
  }

  const { rows, ms } = await runTemplate(route.template, route.slots);
  const gapRows = route.gaps ? (await runTemplate('gaps', { skills: route.gaps })).rows : [];
  const steps = await stepsFor(route, rows);
  const paragraphs = paragraphsFor(route, steps, rows);
  const gap = gapNote(route, steps, gapRows, rows);
  return {
    question,
    unknown: false,
    template: route.template,
    searched: route.searched,
    year: route.year ?? null,
    ms,
    steps,
    paragraphs,
    gap,
    files: await filePanel(steps),
    counts: {
      edges: steps.length,
      pages: new Set(steps.flatMap(step => step.pages)).size,
      gaps: steps.filter(step => step.gap).length + (gap ? 1 : 0),
    },
  };
}

async function stepsFor(route, rows) {
  if (route.template === 'in_year') {
    const known = rows.filter(row => row.status === 'in');
    const unknown = rows.filter(row => row.status === 'dates unknown');
    const roles = await roleEdgeReview();
    const names = await reviewByName();
    return [...known, ...unknown].map((row, index) => {
      const edgeState = row.kind === 'heldRole' ? roles.get(row.to) : '';
      return {
        n: index + 1,
        from: row.from,
        kind: row.kind,
        to: row.to,
        conf: '',
        impact: '',
        pages: [],
        sources: [],
        edge: '',
        status: row.status,
        start: row.validFrom,
        end: row.validUntil,
        confirmed: edgeState === 'Confirmed',
        draft: row.status === 'dates unknown' || edgeState === 'Draft',
        objectDraft: names.get(row.to) === 'Draft',
        gap: row.status !== 'in',
      };
    });
  }

  if (route.template === 'roles') {
    const title = await currentTitle();
    const reviews = await Promise.all(rows.map(row => stepReview('', row.org, row.role)));
    return rows.map((row, index) => {
      const review = reviews[index];
      const open = Boolean(row.start) && !row.end;
      const current = open && row.role === title;
      return {
        n: index + 1,
        from: row.role,
        kind: 'held',
        to: row.org || '',
        conf: row.conf,
        impact: '',
        pages: [],
        sources: [],
        edge: '',
        status: !row.start && !row.end ? 'dates unknown' : (current ? 'current' : ''),
        start: row.start,
        end: row.end,
        confirmed: review.confirmed,
        draft: !review.confirmed,
        objectDraft: review.objectDraft,
        gap: !row.start && !row.end,
        current,
      };
    });
  }

  const edgeIris = rows.map(row => row.edge).filter(Boolean);
  const sources = await sourcesFor(edgeIris);
  const reviews = await Promise.all(rows.map(row => stepReview(row.edge, row.to || row.what || row.other || row.tool || row.cause, '')));
  return rows.map((row, index) => {
    const pages = pagesOf(row);
    const review = reviews[index];
    const labelTo = row.to || row.what || row.other || row.cause || row.tool || '';
    const noPage = route.template === 'skill_evidence' && pages.length === 0;
    return {
      n: index + 1,
      from: row.from || row.who || row.cause || '',
      kind: row.kind || (row.tool ? 'builtWith' : ''),
      to: labelTo,
      conf: row.conf || '',
      impact: row.impact || '',
      pages,
      sources: sources.get(row.edge) ?? [],
      edge: edgeLabel(row.edge || ''),
      status: '',
      start: row.start || '',
      end: row.end || '',
      projects: row.projects || '',
      usedIn: row.usedIn || '',
      confirmed: review.confirmed,
      draft: review.draft && !review.confirmed,
      objectDraft: review.objectDraft && review.confirmed,
      gap: noPage,
    };
  });
}

function paragraphsFor(route, steps, rows) {
  if (route.template === 'roles') {
    return steps.map(step => {
      const place = step.to ? ` at ${step.to}` : '';
      if (step.gap) return `${step.from}${place}. Dates not written up yet.`;
      if (step.current) return `${step.from}${place}, since ${step.start}. Current title.`;
      if (step.start && !step.end) return `${step.from}${place}, from ${step.start}. End date not written up yet.`;
      if (step.start && step.end) return `${step.from}${place}, ${step.start} – ${step.end}.`;
      return `${step.from}${place}.`;
    });
  }
  if (route.template === 'in_year') {
    const inside = steps.filter(step => step.status === 'in');
    const lines = inside.map(step => {
      const verb = ({
        heldRole: 'held',
        atOrganization: 'at',
        led: 'led',
        envisioned: 'envisioned',
        owned: 'owned',
        contributedTo: 'contributed to',
      })[step.kind] || step.kind;
      const range = step.end ? `${step.start} – ${step.end}` : `from ${step.start}, end not written up yet`;
      if (verb === 'at') return `${step.from} at ${step.to} (${range}).`;
      if (verb === 'held') return `${step.from} held ${step.to} (${range}).`;
      return `${step.from} ${verb} ${step.to} (${range}).`;
    });
    if (!lines.length) lines.push(`Nothing dated falls in ${route.year}.`);
    return lines;
  }
  if (route.template === 'tools') {
    return rows.map(row => `${row.tool}, used in ${row.projects} project${row.projects === '1' ? '' : 's'}: ${row.usedIn}.`);
  }
  return steps.map(step => step.impact).filter(Boolean);
}

function gapNote(route, steps, gapRows, rows) {
  if (route.template === 'in_year') {
    const unknown = rows.filter(row => row.status === 'dates unknown').length;
    const inside = rows.filter(row => row.status === 'in').length;
    if (!inside) {
      return `Not written up yet for ${route.year}. ${unknown} edge${unknown === 1 ? '' : 's'} have no dates, so none of them are placed in that year.`;
    }
    if (unknown) {
      return `${unknown} other edge${unknown === 1 ? '' : 's'} have no dates, so they are not placed in ${route.year}.`;
    }
    return '';
  }
  const missing = steps.filter(step => step.gap);
  if (route.template === 'roles' && missing.length) {
    return 'Not written up yet: dates for ' + missing.map(step => step.from).join('; ') + '.';
  }
  if (missing.length && route.template === 'skill_evidence') {
    const names = [...new Set(missing.map(step => step.to).filter(Boolean))];
    return `Not written up yet in a first-person page: ${names.join('; ')}.`;
  }
  if (route.template === 'neighbors' && steps.some(step => step.kind === 'documentedIn' && step.to.includes('/'))) {
    return 'Not written up yet in a first-person page. The public note is the repository README.';
  }
  if (gapRows.length && (route.gaps?.includes('sk-debugging') || steps.every(step => step.pages.length === 0))) {
    return 'Not written up yet.';
  }
  return '';
}

async function filePanel(steps) {
  const { pages, repos } = await catalogFiles();
  const hops = new Map();
  steps.forEach(step => {
    for (const page of step.pages) {
      if (!hops.has(page)) hops.set(page, step.n);
    }
    for (const source of step.sources) {
      if (!hops.has(source)) hops.set(source, step.n);
    }
  });
  const pageRows = pages.map(page => ({
    name: fileSlug(page.url),
    kind: 'page',
    url: page.url,
    hop: hops.get(page.url) ?? hops.get(pagePath(page.url)) ?? null,
    gap: false,
  }));
  const repoRows = repos.map(repo => {
    const hop = hops.get(repo.url) ?? null;
    const citedWithoutPage = steps.some(step => step.gap && step.sources.includes(repo.url));
    return {
      name: `${repo.name} / README`,
      kind: 'repo',
      url: repo.url,
      hop,
      gap: Boolean(hop && citedWithoutPage),
    };
  });
  return { pages: pageRows, repos: repoRows };
}
