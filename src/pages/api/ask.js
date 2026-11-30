import { answerQuestion } from '../../ask/walk.mjs';
import { createLimiter, limitsFromEnv } from '../../ask/limits.mjs';

export const prerender = false;

const limits = limitsFromEnv();
const limiter = createLimiter(limits);

function log(event) {
  const line = {
    at: event.at,
    outcome: event.outcome,
    template: event.template ?? null,
    steps: event.steps ?? 0,
    status: event.status,
  };
  console.log(JSON.stringify({ ask: line }));
}

function json(body, status, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extra,
    },
  });
}

function originAllowed(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function clientIp(request, clientAddress) {
  if (clientAddress) return clientAddress;
  return request.headers.get('x-real-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || 'unknown';
}

export function GET() {
  return json({ outcome: 'invalid', answer: 'Send a question with POST.' }, 405, { allow: 'POST' });
}

export async function POST({ request, clientAddress }) {
  if (!originAllowed(request)) {
    return json({ outcome: 'invalid', gap: 'That request did not come from this page.' }, 403);
  }
  let ip = 'unknown';
  try { ip = clientIp(request, clientAddress); } catch { ip = clientIp(request); }

  let question = '';
  try {
    const raw = await request.text();
    if (raw.length > 4000) question = 'x'.repeat(limits.maxChars + 1);
    else question = String(JSON.parse(raw).question ?? '');
  } catch {
    question = '';
  }
  const trimmed = question.replace(/\s+/g, ' ').trim();
  const gate = limiter.check(ip, { spend: trimmed.length > 0 && trimmed.length <= limits.maxChars });
  if (!gate.ok) {
    log({ at: new Date().toISOString(), outcome: gate.reason === 'daily' ? 'daily_cap' : 'rate_limited', status: 429 });
    return json({
      outcome: gate.reason === 'daily' ? 'daily_cap' : 'rate_limited',
      gap: gate.reason === 'daily' ? "That's enough questions for today." : "That's enough questions for the moment.",
      steps: [],
      paragraphs: [],
      files: { pages: [], repos: [] },
    }, 429, { 'retry-after': String(gate.retryAfter) });
  }
  if (!trimmed || trimmed.length > limits.maxChars) {
    log({ at: new Date().toISOString(), outcome: 'invalid', status: 400 });
    return json({
      outcome: 'invalid',
      gap: trimmed ? `Keep the question under ${limits.maxChars} characters.` : 'Ask a question first.',
      steps: [],
      paragraphs: [],
      files: { pages: [], repos: [] },
    }, 400);
  }

  try {
    const body = await answerQuestion(trimmed);
    log({
      at: new Date().toISOString(),
      outcome: body.unknown ? 'unknown' : 'answered',
      template: body.template,
      steps: body.steps.length,
      status: 200,
    });
    return json(body, 200);
  } catch {
    log({ at: new Date().toISOString(), outcome: 'error', status: 502 });
    return json({
      outcome: 'error',
      gap: 'The walk did not finish. Nothing was invented.',
      steps: [],
      paragraphs: [],
      files: { pages: [], repos: [] },
    }, 502);
  }
}
