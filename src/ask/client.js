import { historyLine, prepareView, readStoredHistory, recoveryStarters, remember, searchSummary, HISTORY_KEY } from './history.mjs';
import { nextMenuState } from './menu.mjs';

export function inspectorHeading(node) {
  return node?.type || '';
}

export function bootAsk(doc = document) {
  const form = doc.getElementById('ask-form');
  const field = doc.getElementById('question');
  const thread = doc.getElementById('thread');
  const chats = doc.getElementById('chats');
  const chatCount = doc.getElementById('chat-count');
  const fileList = doc.getElementById('file-list');
  const fileCount = doc.getElementById('file-count');
  let history = readStoredHistory(doc.defaultView || globalThis);

  const starterButtons = [...doc.querySelectorAll('.starter [data-ask]')];
  const starters = starterButtons.map(button => button.dataset.ask).filter(Boolean);
  starterButtons.forEach(button => {
    button.addEventListener('click', () => ask(button.dataset.ask));
  });
  bootMenus(doc, ask, () => refreshCopy(doc));
  doc.getElementById('new-chat').addEventListener('click', () => {
    showConversation(doc);
    history = [];
    try { doc.defaultView.sessionStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ }
    try { doc.defaultView.localStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ }
    renderHistory();
    thread.replaceChildren(el('p', 'ans', 'Ask a question. The walk uses only the public graph, one hop at a time, and says when a page has not been written.'));
    field.value = '';
    field.focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    ask(field.value);
  });

  function ask(question) {
    const text = String(question || '').trim();
    if (!text) return;
    showConversation(doc);
    field.value = text;
    const button = form.querySelector('button');
    button.disabled = true;
    fetch('/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ question: text }),
    }).then(response => response.json()).then(body => {
      try {
        history = remember(history, text, body);
        persist(history);
        renderHistory();
      } catch (error) {
        console.error(error);
      }
      renderAnswer(text, body);
    }).catch(() => {
      renderAnswer(text, { paragraphs: [], steps: [], gap: 'The walk did not finish. Nothing was invented.', files: { pages: [], repos: [] }, searched: '', ms: 0, counts: { edges: 0, pages: 0 } });
    }).finally(() => { button.disabled = false; });
  }

  function persist(items) {
    const raw = JSON.stringify(items);
    try { doc.defaultView.sessionStorage.setItem(HISTORY_KEY, raw); } catch { /* quota or private mode */ }
  }

  function renderHistory() {
    chats.replaceChildren();
    chatCount.textContent = String(history.length);
    history.forEach((item, index) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'chat' + (index === 0 ? ' on' : '');
      button.append(doc.createTextNode(item.question));
      button.append(el('div', 'd', historyLine(item)));
      button.addEventListener('click', () => {
        field.value = item.question;
        renderAnswer(item.question, item.body);
        [...chats.children].forEach(child => child.classList.remove('on'));
        button.classList.add('on');
      });
      chats.append(button);
    });
  }

  function renderAnswer(question, body) {
    const view = prepareView(body);
    thread.replaceChildren();
    const heading = el('h2', 'q', String(question || ''));
    heading.tabIndex = -1;
    thread.append(heading);
    const card = el('div', 'step');
    const head = el('div', 'sh');
    head.append(el('span', null, searchSummary(view)));
    head.append(el('span', null, `${view.counts.edges || 0} edges · ${view.counts.pages || 0} pages · ${view.ms || 0} ms`));
    card.append(head);
    if (view.cards.length) {
      const slips = el('div', 'slips');
      view.cards.forEach(item => slips.append(slip(item)));
      card.append(slips);
    }
    thread.append(card);
    if (view.paragraphs.length) {
      const answer = el('div', 'ans');
      view.paragraphs.forEach(text => {
        const p = doc.createElement('p');
        p.textContent = text;
        const page = pageForParagraph(text, view.steps);
        if (page) {
          const link = doc.createElement('a');
          link.href = page;
          link.textContent = page.split('/').filter(Boolean).pop();
          link.style.marginLeft = '6px';
          p.append(link);
        }
        answer.append(p);
      });
      thread.append(answer);
    }
    if (view.gap) thread.append(el('p', 'gapnote', view.gap));
    if (view.cards.length === 0 && view.gap) {
      const picks = recoveryStarters(starters, history, 3);
      if (picks.length) {
        const recover = el('div', 'recover');
        recover.setAttribute('aria-label', 'Try one of these questions');
        recover.append(el('div', 'recover-lbl', 'try one of these'));
        const chips = el('div', 'recover-chips');
        picks.forEach(prompt => {
          const btn = el('button', 'recover-chip', prompt);
          btn.type = 'button';
          btn.dataset.ask = prompt;
          btn.addEventListener('click', () => ask(prompt));
          chips.append(btn);
        });
        recover.append(chips);
        const browse = el('button', 'recover-graph', 'or browse the full graph →');
        browse.type = 'button';
        browse.addEventListener('click', () => showGraph(doc));
        recover.append(browse);
        thread.append(recover);
      }
    }
    renderFiles(view.files);
    refreshCopy(doc);
    heading.focus();
  }

  function pageForParagraph(text, steps) {
    const step = steps.find(item => item.impact && text === item.impact && Array.isArray(item.pages) && item.pages[0]);
    return step ? step.pages[0] : '';
  }

  function slip(step) {
    const badgeName = step.badge || (step.confirmed ? 'confirmed' : 'draft');
    const node = el('article', 'slip' + (badgeName === 'confirmed' ? ' confirmed' : ' draft'));
    const top = el('div', 'n', String(step.n ?? '').padStart(2, '0'));
    top.append(badge(badgeName, badgeName === 'confirmed' ? 'ok' : ''));
    node.append(top);
    const relations = (Array.isArray(step.relations) && step.relations.length)
      ? step.relations.filter(item => typeof item === 'string')
      : [humanKind(step.kind)].filter(Boolean);
    node.append(el('div', 'kind', relations.join(' · ')));
    node.append(el('div', 'who', step.title || step.to || step.from || ''));
    const bits = [];
    if (step.detail) bits.push(step.detail);
    else if (step.from && step.to && step.from !== (step.title || step.to)) bits.push(step.from);
    if (step.when) bits.push(step.when);
    else if (step.start || step.end) bits.push([step.start, step.end].filter(Boolean).join(' – '));
    const confidence = labeledConfidence(step.confidence || step.conf);
    if (confidence) bits.push(confidence);
    if (step.usedIn) bits.push(step.usedIn);
    if (bits.length) node.append(el('div', 'meta', bits.join(' · ')));
    const pages = Array.isArray(step.pages) ? step.pages : [];
    const sources = Array.isArray(step.sources) ? step.sources : [];
    const source = pages[0] || sources.find(citedUrl);
    if (source && safeHref(source)) {
      const link = doc.createElement('a');
      link.className = 'src';
      link.href = safeHref(source);
      link.textContent = String(source).replace(/^https?:\/\/(www\.)?/, '');
      if (link.href.startsWith('http')) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
      node.append(link);
    }
    return node;
  }

  function humanKind(kind) {
    const labels = {
      heldRole: 'role', atOrganization: 'worked at', led: 'led', envisioned: 'envisioned',
      owned: 'owned', contributedTo: 'contributed to', ledTo: 'led to', unblocked: 'unblocked',
      documentedIn: 'wrote about', builtWith: 'built with', hasRepo: 'repository', held: 'role',
      explores: 'explores',
    };
    return labels[kind] || '';
  }

  function labeledConfidence(value) {
    if (value == null || value === '') return '';
    const number = Number(value);
    if (!Number.isFinite(number) || number === 1) return '';
    return 'confidence ' + value;
  }

  function badge(text, extra) {
    return el('span', 'badge' + (extra ? ' ' + extra : ''), text);
  }

  function renderFiles(files) {
    fileList.replaceChildren();
    const pages = files.pages || [];
    const repos = files.repos || [];
    const hits = [...pages, ...repos].filter(file => file.hop);
    fileCount.textContent = `${pages.length} + ${repos.length} repos`;
    const head = el('div', 'fh');
    head.append(el('span', null, 'name'), el('span', null, 'kind'), el('span', null, 'hop'));
    fileList.append(head);
    hits.forEach(file => fileList.append(fileRow(file)));
    fileList.append(el('div', 'sec', 'writing'));
    pages.filter(file => !file.hop).slice(0, 8).forEach(file => fileList.append(fileRow(file)));
    const extra = pages.filter(file => !file.hop).length - 8;
    if (extra > 0) fileList.append(el('div', 'more', `+ ${extra} more`));
    fileList.append(el('div', 'sec', 'code'));
    repos.filter(file => !file.hop).forEach(file => fileList.append(fileRow(file)));
  }

  function fileRow(file) {
    const row = doc.createElement('a');
    row.className = 'fr' + (file.hop ? ' hit' : '') + (file.gap ? ' gap' : '');
    row.href = safeHref(file.url) || '#';
    if (String(file.url || '').startsWith('http')) { row.target = '_blank'; row.rel = 'noopener noreferrer'; }
    row.append(el('span', 'nm', file.name || ''), el('span', 'k', file.kind || ''), el('span', 'h', file.hop ? String(file.hop) : ''));
    return row;
  }

  function citedUrl(url) {
    if (!url || !String(url).startsWith('https://')) return false;
    try {
      const parsed = new URL(url);
      const site = parsed.hostname === 'www.mlescaille.com' || parsed.hostname === 'mlescaille.com';
      return !(site && parsed.pathname.startsWith('/kg/'));
    } catch {
      return false;
    }
  }

  function safeHref(url) {
    if (!url) return '';
    if (String(url).startsWith('/') && !String(url).startsWith('//')) return url;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') return '';
      if (['www.mlescaille.com', 'mlescaille.com', 'github.com'].includes(parsed.hostname)) return parsed.href;
    } catch { return ''; }
    return '';
  }

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  renderHistory();
  refreshCopy(doc);
  if (new URL(doc.defaultView.location.href).searchParams.get('view') === 'graph') showGraph(doc);
  doc.getElementById('graph-back')?.addEventListener('click', () => showEntityList(doc));
  doc.getElementById('find')?.addEventListener('input', () => filterEntities(doc));
  doc.getElementById('elist')?.addEventListener('keydown', event => moveEntityList(doc, event));
  doc.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (doc.querySelector('.panel.open')) return;
    const work = doc.getElementById('graph-work');
    const graph = doc.getElementById('graph-view');
    if (!graph?.classList.contains('on') || !work) return;
    if (doc.defaultView.matchMedia('(max-width: 700px)').matches && !work.classList.contains('is-list')) {
      event.preventDefault();
      showEntityList(doc);
    }
  });
}

function refreshCopy(doc) {
  const has = Boolean(doc.querySelector('#thread a.src, #thread .ans a[href]'));
  doc.querySelectorAll('[data-when="has-link"]').forEach(item => { item.hidden = !has; });
}

function bootMenus(doc, ask, onChange) {
  const menus = [...doc.querySelectorAll('.menu')];
  let state = { open: null, index: 0 };
  const note = doc.getElementById('ask-help-note');

  function panelOf(id) {
    return doc.getElementById(id);
  }

  function itemsOf(panel) {
    if (!panel) return [];
    return [...panel.querySelectorAll('[role="menuitem"]')].filter(item => !item.hidden);
  }

  function apply() {
    menus.forEach(menu => {
      const button = menu.querySelector('.menubtn');
      const panel = menu.querySelector('.panel');
      const open = state.open === panel?.id;
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      panel.hidden = !open;
      panel.classList.toggle('open', open);
      itemsOf(panel).forEach((item, index) => {
        item.tabIndex = open && index === state.index ? 0 : -1;
        item.setAttribute('aria-selected', open && index === state.index ? 'true' : 'false');
      });
    });
  }

  function openItems() {
    return itemsOf(panelOf(state.open));
  }

  function focusItem() {
    const items = openItems();
    const item = items[state.index];
    if (item) item.focus();
  }

  function setState(next) {
    state = next;
    apply();
  }

  menus.forEach(menu => {
    const button = menu.querySelector('.menubtn');
    const panel = menu.querySelector('.panel');
    button.addEventListener('click', event => {
      event.stopPropagation();
      setState(nextMenuState(state, { type: 'toggle', id: panel.id }));
      if (state.open) focusItem();
    });
    button.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      setState(nextMenuState({ open: null, index: 0 }, { type: 'toggle', id: panel.id }));
      if (event.key === 'ArrowUp') {
        setState(nextMenuState(state, { type: 'end', count: itemsOf(panel).length }));
      }
      focusItem();
    });
    panel.addEventListener('keydown', event => {
      const count = itemsOf(panel).length;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setState(nextMenuState(state, { type: 'down', count }));
        focusItem();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setState(nextMenuState(state, { type: 'up', count }));
        focusItem();
      } else if (event.key === 'Home') {
        event.preventDefault();
        setState(nextMenuState(state, { type: 'home', count }));
        focusItem();
      } else if (event.key === 'End') {
        event.preventDefault();
        setState(nextMenuState(state, { type: 'end', count }));
        focusItem();
      } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setState(nextMenuState(state, { type: 'escape' }));
      button.focus();
      } else if (event.key === 'Enter' || event.key === ' ') {
        const item = itemsOf(panel)[state.index];
        if (item && item.tagName === 'BUTTON') {
          event.preventDefault();
          item.click();
        }
      }
    });
    panel.addEventListener('click', event => {
      const item = event.target.closest('[role="menuitem"]');
      if (!item) return;
      const action = item.dataset.menuAction;
      if (action === 'new-chat') doc.getElementById('new-chat').click();
      if (action === 'ask') ask(item.dataset.ask);
      if (action === 'copy-link') copyAnswerLink(doc);
      if (action === 'how' && note) {
        note.hidden = false;
        note.textContent = 'Answers come from a curated graph, walked one hop at a time. A missing page is said out loud.';
      }
      if (action === 'graph') showGraph(doc);
      setState(nextMenuState(state, { type: 'close' }));
      if (onChange) onChange();
    });
  });

  doc.addEventListener('click', event => {
    if (!state.open) return;
    if (event.target.closest('.menu')) return;
    setState(nextMenuState(state, { type: 'outside' }));
  });
  apply();
}

function copyAnswerLink(doc) {
  const link = doc.querySelector('#thread a.src, #thread .ans a[href]');
  if (!link) return;
  const href = link.getAttribute('href');
  const url = new URL(href, doc.baseURI || 'https://www.mlescaille.com').href;
  const done = () => {};
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).catch(() => fallbackCopy(doc, url));
  } else fallbackCopy(doc, url);
  done();
}

function fallbackCopy(doc, url) {
  const input = doc.createElement('textarea');
  input.value = url;
  doc.body.append(input);
  input.select();
  try { doc.execCommand('copy'); } catch { /* ignore */ }
  input.remove();
}

let graphData = null;
let selectedId = '';

export function showConversation(doc) {
  doc.getElementById('graph-view')?.classList.remove('on');
  doc.getElementById('conversation')?.classList.remove('off');
  const title = doc.getElementById('ask-title');
  if (title) title.textContent = 'ASK MARI — INTERVIEWABLE RESUME';
  const url = new URL(doc.defaultView.location.href);
  if (url.searchParams.get('view') === 'graph') {
    url.searchParams.delete('view');
    doc.defaultView.history.replaceState({}, '', url.pathname + url.search);
  }
}

function showGraph(doc) {
  doc.getElementById('conversation')?.classList.add('off');
  doc.getElementById('graph-view')?.classList.add('on');
  const title = doc.getElementById('ask-title');
  if (title) title.textContent = 'ASK MARI — GRAPH';
  const url = new URL(doc.defaultView.location.href);
  if (url.searchParams.get('view') !== 'graph') {
    url.searchParams.set('view', 'graph');
    doc.defaultView.history.pushState({}, '', url.pathname + url.search);
  }
  if (graphData) paintGraph(doc);
  else loadGraph(doc);
}

function showEntityList(doc) {
  doc.getElementById('graph-work')?.classList.add('is-list');
  doc.getElementById('find')?.focus();
}

async function loadGraph(doc) {
  const insp = doc.getElementById('insp');
  if (insp) insp.textContent = 'Loading the public graph.';
  try {
    const response = await fetch('/api/graph', { headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error('status');
    graphData = await response.json();
    paintGraph(doc);
  } catch {
    if (insp) insp.textContent = 'The graph view did not load.';
  }
}

function paintGraph(doc) {
  const counts = `${graphData.entityCount} entities · ${graphData.edgeCount} edges`;
  const countsEl = doc.getElementById('graph-counts');
  const statusEl = doc.getElementById('graph-status');
  if (countsEl) countsEl.textContent = counts;
  if (statusEl) statusEl.textContent = counts;
  const list = doc.getElementById('elist');
  list.replaceChildren();
  let group = '';
  for (const node of graphData.nodes) {
    if (node.group !== group) {
      group = node.group;
      const heading = doc.createElement('div');
      heading.className = 'sec';
      heading.textContent = group.toUpperCase();
      list.append(heading);
    }
    const row = doc.createElement('button');
    row.type = 'button';
    row.className = 'erow';
    row.dataset.id = node.id;
    row.setAttribute('role', 'option');
    row.tabIndex = -1;
    row.setAttribute('aria-label', node.name);
    row.append(span(doc, 'nm', node.name), span(doc, 'k', node.type), span(doc, 'n', String(node.edgeCount)));
    row.addEventListener('click', () => selectEntity(doc, node.id, true));
    list.append(row);
  }
  const lore = graphData.nodes.find(node => node.name === 'Lore' && node.type === 'Project') || graphData.nodes[0];
  selectEntity(doc, selectedId || lore?.id || '', false);
  filterEntities(doc);
}

function selectEntity(doc, id, drillIn) {
  selectedId = id;
  const node = graphData?.nodes.find(item => item.id === id);
  doc.querySelectorAll('#elist .erow').forEach(row => {
    const on = row.dataset.id === id;
    row.classList.toggle('on', on);
    row.setAttribute('aria-selected', on ? 'true' : 'false');
    row.tabIndex = on ? 0 : -1;
  });
  const here = doc.getElementById('graph-here');
  const meta = doc.getElementById('graph-meta');
  if (here) here.textContent = node?.name || '';
  if (meta) meta.textContent = node ? `${node.type} · ${node.edgeCount} edges` : '';
  paintInspector(doc, node);
  if (drillIn) doc.getElementById('graph-work')?.classList.remove('is-list');
}

function paintInspector(doc, node) {
  const insp = doc.getElementById('insp');
  insp.replaceChildren();
  if (!node) return;
  const kind = doc.createElement('div');
  kind.className = 'kind';
  kind.textContent = inspectorHeading(node);
  const heading = doc.createElement('h1');
  heading.textContent = node.name;
  insp.append(kind, heading);
  if (node.when) {
    const when = doc.createElement('div');
    when.className = 'when';
    when.textContent = node.when;
    insp.append(when);
  }
  if (node.description) {
    const desc = doc.createElement('p');
    desc.className = 'desc';
    desc.textContent = node.description;
    insp.append(desc);
  }
  if (node.links?.length) {
    const line = doc.createElement('div');
    line.className = 'src-line';
    line.append(doc.createTextNode('On the site · '));
    node.links.forEach((link, index) => {
      if (index) line.append(sep(doc));
      line.append(anchor(doc, link));
    });
    insp.append(line);
  }
  const outgoing = graphData.edges.filter(edge => edge.from === node.id);
  const incoming = graphData.edges.filter(edge => edge.to === node.id);
  if (outgoing.length) insp.append(section(doc, 'FROM HERE', outgoing, 'to'));
  if (incoming.length) insp.append(section(doc, 'TOWARD THIS', incoming, 'from'));
}

function section(doc, label, edges, side) {
  const wrap = doc.createDocumentFragment();
  const head = doc.createElement('div');
  head.className = 'subh';
  head.append(doc.createTextNode(label));
  const count = doc.createElement('span');
  count.textContent = String(edges.length);
  head.append(count);
  wrap.append(head);
  for (const edge of edges) {
    const other = graphData.nodes.find(node => node.id === edge[side]);
    const row = doc.createElement('div');
    row.className = 'edge';
    const pred = doc.createElement('div');
    pred.className = 'pred';
    pred.textContent = edge.predicate;
    const body = doc.createElement('div');
    const to = doc.createElement('button');
    to.type = 'button';
    to.className = 'jump';
    to.textContent = other?.name || '';
    to.addEventListener('click', () => selectEntity(doc, edge[side], true));
    body.append(to);
    if (edge.sources?.length) {
      const sources = doc.createElement('span');
      sources.className = 'src';
      edge.sources.forEach((link, index) => {
        if (index) sources.append(sep(doc));
        sources.append(anchor(doc, link));
      });
      body.append(sources);
    }
    row.append(pred, body);
    wrap.append(row);
  }
  return wrap;
}

function anchor(doc, link) {
  const a = doc.createElement('a');
  a.href = link.href;
  a.target = '_blank';
  a.rel = 'noreferrer';
  a.textContent = link.label;
  return a;
}

function sep(doc) {
  const span = doc.createElement('span');
  span.className = 'src-sep';
  span.textContent = '·';
  return span;
}

function span(doc, className, text) {
  const node = doc.createElement('span');
  node.className = className;
  node.textContent = text;
  return node;
}

function filterEntities(doc) {
  const query = (doc.getElementById('find')?.value || '').trim().toLowerCase();
  const list = doc.getElementById('elist');
  if (!list) return;
  let section = null;
  let any = false;
  for (const child of list.children) {
    if (child.classList.contains('sec')) {
      if (section) section.style.display = any ? '' : 'none';
      section = child;
      any = false;
      continue;
    }
    const hit = !query || child.textContent.toLowerCase().includes(query);
    child.style.display = hit ? '' : 'none';
    if (hit) any = true;
  }
  if (section) section.style.display = any ? '' : 'none';
}

function moveEntityList(doc, event) {
  const rows = [...doc.querySelectorAll('#elist .erow')].filter(row => row.style.display !== 'none');
  const index = rows.indexOf(doc.activeElement);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? Math.min(rows.length - 1, Math.max(0, index + 1)) : Math.max(0, index < 0 ? 0 : index - 1);
    rows[next]?.focus();
  } else if (event.key === 'Enter' && doc.activeElement?.dataset?.id) {
    event.preventDefault();
    selectEntity(doc, doc.activeElement.dataset.id, true);
  }
}
