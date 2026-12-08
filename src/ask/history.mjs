export const HISTORY_KEY = 'ask-paper-walk';

export function normalizeHistory(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(item =>
    item
    && typeof item === 'object'
    && typeof item.question === 'string'
    && item.question.trim()
    && item.body
    && typeof item.body === 'object'
    && !Array.isArray(item.body)
  ).slice(0, 12);
}

export function remember(history, question, body) {
  const text = String(question || '').trim();
  const prior = normalizeHistory(history).filter(item => item.question !== text);
  if (!text || !body || typeof body !== 'object') return prior;
  return [{ question: text, body }, ...prior].slice(0, 12);
}

export function historyLine(item) {
  const steps = Array.isArray(item?.body?.steps)
    ? item.body.steps.filter(step => step && typeof step === 'object')
    : [];
  const edges = steps.length;
  const gaps = steps.filter(step => step.gap).length;
  if (!edges && gaps) return 'gap';
  const gapNote = gaps ? ` · ${gaps} gap` : '';
  return `today · ${edges} edge${edges === 1 ? '' : 's'}${gapNote}`;
}

export function prepareView(body) {
  const steps = Array.isArray(body?.steps)
    ? body.steps.filter(step => step && typeof step === 'object')
    : [];
  const rawCards = Array.isArray(body?.cards) ? body.cards : steps.filter(step => step.status !== 'dates unknown');
  return {
    unknown: Boolean(body?.unknown),
    searched: typeof body?.searched === 'string' ? body.searched : '',
    counts: body?.counts && typeof body.counts === 'object' ? body.counts : { edges: steps.length, pages: 0 },
    ms: Number(body?.ms) || 0,
    cards: rawCards.filter(card => card && typeof card === 'object'),
    paragraphs: Array.isArray(body?.paragraphs) ? body.paragraphs.filter(text => typeof text === 'string') : [],
    steps,
    gap: typeof body?.gap === 'string' ? body.gap : '',
    files: {
      pages: Array.isArray(body?.files?.pages) ? body.files.pages.filter(file => file && typeof file === 'object') : [],
      repos: Array.isArray(body?.files?.repos) ? body.files.repos.filter(file => file && typeof file === 'object') : [],
    },
  };
}

// Header summary for a walk step; keeps unknown replies natural and handles older saved history entries.
export function searchSummary(view) {
  const searched = typeof view?.searched === 'string' ? view.searched.trim() : '';
  if (view?.unknown || searched === 'no matching path') return 'searched the public graph';
  if (!searched) return 'walk did not finish';
  return `searched ${searched}`;
}

// Pick up to `limit` starter questions to offer inline after an empty/unknown reply,
// preferring questions the visitor has not already asked in this session.
export function recoveryStarters(starters, history = [], limit = 3) {
  const list = Array.isArray(starters)
    ? [...new Set(starters.map(q => String(q || '').trim()).filter(Boolean))]
    : [];
  if (!list.length || limit <= 0) return [];
  const asked = new Set(
    normalizeHistory(history).map(item => item.question.toLowerCase()),
  );
  const fresh = list.filter(q => !asked.has(q.toLowerCase()));
  const pool = fresh.length >= limit ? fresh : [...fresh, ...list.filter(q => !fresh.includes(q))];
  return pool.slice(0, limit);
}

export function readStoredHistory(target) {
  const stores = [target?.sessionStorage, target?.localStorage];
  for (const store of stores) {
    if (!store) continue;
    try {
      const raw = store.getItem(HISTORY_KEY);
      if (!raw) continue;
      return normalizeHistory(JSON.parse(raw));
    } catch {
      // A stale or unreadable entry must not block the page.
    }
  }
  return [];
}
