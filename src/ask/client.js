import { historyLine, prepareView, readStoredHistory, remember, HISTORY_KEY } from './history.mjs';

export function bootAsk(doc = document) {
  const form = doc.getElementById('ask-form');
  const field = doc.getElementById('question');
  const thread = doc.getElementById('thread');
  const chats = doc.getElementById('chats');
  const chatCount = doc.getElementById('chat-count');
  const fileList = doc.getElementById('file-list');
  const fileCount = doc.getElementById('file-count');
  let history = readStoredHistory(doc.defaultView || globalThis);

  doc.querySelectorAll('[data-ask]').forEach(button => {
    button.addEventListener('click', () => ask(button.dataset.ask));
  });
  doc.getElementById('new-chat').addEventListener('click', () => {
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
    head.append(el('span', null, 'searched ' + view.searched));
    head.append(el('span', null, `${view.counts.edges || 0} edges · ${view.counts.pages || 0} pages · ${view.ms || 0} ms`));
    card.append(head);
    const slips = el('div', 'slips');
    view.cards.forEach(item => slips.append(slip(item)));
    card.append(slips);
    thread.append(card);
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
    if (view.gap) thread.append(el('p', 'gapnote', view.gap));
    renderFiles(view.files);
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
}
