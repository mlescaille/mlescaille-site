// Resend Contacts newsletter subscription logic for POST /api/subscribe.
// Uses Resend's Global Contacts + Segments API (POST https://api.resend.com/contacts)
// with zero external dependencies, same-origin checks, hashed-IP rate limiting,
// and a silent honeypot field. Never logs raw email addresses or IP addresses.

import { createLimiter } from '../ask/limits.mjs';
import { originAllowed } from '../ask/origin.mjs';

const RESEND_CONTACTS_URL = 'https://api.resend.com/contacts';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const MESSAGES = {
  ok: "You're in. I'll write when something new is ready.",
  invalidEmail: 'Please enter a valid email address.',
  forbidden: 'That request did not come from this site.',
  rateLimited: 'Too many attempts right now. Please try again in a few minutes.',
  unconfigured: "Email sign-ups aren't active yet. You can follow via RSS in the meantime.",
  upstreamError: 'Something went wrong saving your email. Please try again in a moment.',
};

export function normalizeEmail(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value || value.length > 320 || !EMAIL_RE.test(value)) return null;
  return value;
}

function wantsJson(request) {
  const accept = request.headers.get('accept') || '';
  const contentType = request.headers.get('content-type') || '';
  return accept.includes('application/json') || contentType.includes('application/json');
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function htmlFallback(message, ok, status) {
  const heading = ok ? 'Subscribed' : 'Could not subscribe';
  return new Response(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${heading} — Mari Lescaille</title>
<style>
  :root{color-scheme:light;--paper:#FAF7FD;--ink:#2C1244;--muted:#5D4579;--purple:#5B2D86;--line:#E3D6F2}
  @media(prefers-color-scheme:dark){:root{color-scheme:dark;--paper:#1D0B33;--ink:#EFE5FB;--muted:#B79ED6;--purple:#C9A9E8;--line:#3E2360}}
  body{margin:0;background:var(--paper);color:var(--ink);font:18px/1.6 Georgia,serif;border-top:4px solid var(--purple)}
  main{max-width:560px;margin:72px auto;padding:0 22px}
  h1{font-weight:500;font-size:30px;margin:0 0 14px}
  p{margin:0 0 20px;color:var(--muted)}
  a{color:var(--purple);font:14px ui-monospace,monospace}
</style>
</head>
<body>
<main>
  <h1>${heading}</h1>
  <p>${escapeHtml(message)}</p>
  <p><a href="/#letter-label">← Back to mlescaille.com</a></p>
</main>
</body>
</html>`, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function respond(request, { ok, outcome, message }, status, extraHeaders = {}) {
  if (!wantsJson(request)) {
    return htmlFallback(message, ok, status);
  }
  return new Response(JSON.stringify({ ok, outcome, message }), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

async function parsePayload(request) {
  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    const raw = await request.text();
    if (raw.length > 2000) return {};
    const parsed = JSON.parse(raw);
    return { email: parsed?.email, company: parsed?.company };
  }
  if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
    const form = await request.formData();
    return { email: form.get('email'), company: form.get('company') };
  }
  return {};
}

function clientIp(request, clientAddress) {
  if (clientAddress) return clientAddress;
  return request.headers.get('x-real-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || 'unknown';
}

export async function subscribeContact({ email, env = process.env, fetchImpl = fetch }) {
  const apiKey = (env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    return { ok: false, outcome: 'unconfigured', status: 503, message: MESSAGES.unconfigured };
  }

  const segmentId = (env.RESEND_SEGMENT_ID || env.RESEND_AUDIENCE_ID || '').trim();
  const payload = {
    email,
    unsubscribed: false,
    ...(segmentId ? { segments: [{ id: segmentId }] } : {}),
  };

  let res;
  try {
    res = await fetchImpl(RESEND_CONTACTS_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, outcome: 'network_error', status: 502, message: MESSAGES.upstreamError };
  }

  // 200/201 = created/updated; 409 = already exists (treat idempotently without leaking membership).
  if (res.ok || res.status === 409) {
    return { ok: true, outcome: 'subscribed', status: 200, message: MESSAGES.ok };
  }

  if (res.status === 422 || res.status === 400) {
    return { ok: false, outcome: 'invalid_email', status: 400, message: MESSAGES.invalidEmail };
  }

  return { ok: false, outcome: `resend_http_${res.status}`, status: 502, message: MESSAGES.upstreamError };
}

export function createDefaultSubscribeLimiter(env = process.env) {
  return createLimiter({
    perIp: Number(env.SUBSCRIBE_RATE_LIMIT_MAX) || 5,
    windowMs: Number(env.SUBSCRIBE_RATE_LIMIT_WINDOW_MS) || 10 * 60 * 1000,
    dailyCap: Number(env.SUBSCRIBE_DAILY_CAP) || 200,
    salt: env.SUBSCRIBE_IP_HASH_SALT || env.ASK_IP_HASH_SALT || undefined,
  });
}

export async function handleSubscribeRequest({
  request,
  clientAddress,
  env = process.env,
  fetchImpl = fetch,
  limiter,
  logger = (entry) => console.log(JSON.stringify({ subscribe: entry })),
}) {
  const at = new Date().toISOString();

  if (!originAllowed(request)) {
    logger({ at, outcome: 'forbidden', status: 403 });
    return respond(request, { ok: false, outcome: 'forbidden', message: MESSAGES.forbidden }, 403);
  }

  let ip = 'unknown';
  try { ip = clientIp(request, clientAddress); } catch { ip = clientIp(request); }

  let payload = {};
  try {
    payload = await parsePayload(request);
  } catch {
    payload = {};
  }

  // Honeypot trap: silently accept bot submissions without touching Resend.
  if (String(payload.company ?? '').trim().length > 0) {
    logger({ at, outcome: 'honeypot', status: 200 });
    return respond(request, { ok: true, outcome: 'subscribed', message: MESSAGES.ok }, 200);
  }

  const email = normalizeEmail(payload.email);
  const gate = limiter.check(ip, { spend: Boolean(email) });
  if (!gate.ok) {
    const outcome = gate.reason === 'daily' ? 'daily_cap' : 'rate_limited';
    logger({ at, outcome, status: 429 });
    return respond(
      request,
      { ok: false, outcome, message: MESSAGES.rateLimited },
      429,
      { 'retry-after': String(gate.retryAfter) },
    );
  }

  if (!email) {
    logger({ at, outcome: 'invalid_email', status: 400 });
    return respond(request, { ok: false, outcome: 'invalid_email', message: MESSAGES.invalidEmail }, 400);
  }

  const result = await subscribeContact({ email, env, fetchImpl });
  logger({ at, outcome: result.outcome, status: result.status });
  return respond(request, result, result.status);
}
