// A browser POST always sends Origin. On Vercel the request URL can be an
// internal host, so comparing Origin to request.url rejects the live site.
// Trust the host the visitor actually used, and the canonical site names.

export function originAllowed(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  let sent;
  try {
    sent = new URL(origin);
  } catch {
    return false;
  }
  if (sent.protocol !== 'http:' && sent.protocol !== 'https:') return false;
  const forwarded = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  const host = forwarded.split(',')[0].trim();
  if (host && sent.host === host) return true;
  try {
    return sent.origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}
