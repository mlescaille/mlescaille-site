import { createDefaultSubscribeLimiter, handleSubscribeRequest } from '../../lib/subscribe.mjs';

export const prerender = false;

const limiter = createDefaultSubscribeLimiter();

export function GET() {
  return new Response(JSON.stringify({ ok: false, outcome: 'method_not_allowed', message: 'Send a POST request to subscribe.' }), {
    status: 405,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      allow: 'POST',
    },
  });
}

export async function POST({ request, clientAddress }) {
  return handleSubscribeRequest({ request, clientAddress, limiter });
}
