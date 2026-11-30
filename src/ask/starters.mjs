import { isCitedUrl } from './graph.mjs';
import { STARTERS } from './questions.mjs';
import { answerQuestion } from './walk.mjs';

export function cardHasPublicLink(card) {
  const pages = Array.isArray(card?.pages) ? card.pages : [];
  const sources = Array.isArray(card?.sources) ? card.sources : [];
  const pageOk = pages.some(url => typeof url === 'string' && url.startsWith('/') && !url.startsWith('//'));
  const sourceOk = sources.some(url => isCitedUrl(url));
  return pageOk || sourceOk;
}

// A chip is offerable only when the public graph can show real, cited evidence.
export function gateAnswer(answer) {
  const cards = Array.isArray(answer?.cards) ? answer.cards : [];
  const steps = Array.isArray(answer?.steps) ? answer.steps : [];
  const confirmed = cards.filter(card => card?.badge === 'confirmed').length;
  const links = cards.filter(cardHasPublicLink).length;
  const mirrored = steps.filter(step => step && String(step.from || '') === String(step.to || '')).length;
  const failures = [];
  if (cards.length < 2) failures.push('fewer than 2 cards');
  if (confirmed < 1) failures.push('no confirmed card');
  if (links < 1) failures.push('no public page or source');
  if (mirrored) failures.push('a step names the same thing as from and to');
  return {
    question: answer?.question || '',
    template: answer?.template || '',
    cards: cards.length,
    confirmed,
    links,
    mirrored,
    pass: failures.length === 0,
    failures,
  };
}

export async function auditStarters(questions = STARTERS) {
  const rows = [];
  for (const question of questions) {
    const answer = await answerQuestion(question);
    rows.push({ ...gateAnswer(answer), question });
  }
  return rows;
}

export async function offeredStarters(questions = STARTERS) {
  const rows = await auditStarters(questions);
  const failed = rows.filter(row => !row.pass);
  if (failed.length) {
    const lines = failed.map(row => `${row.question}: ${row.failures.join('; ')}`);
    throw new Error(`Starter questions are not backed by the public graph:\n${lines.join('\n')}`);
  }
  return rows.map(row => row.question);
}
