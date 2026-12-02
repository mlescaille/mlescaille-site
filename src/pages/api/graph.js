import { originAllowed } from '../../ask/origin.mjs';
import { publicGraph } from '../../ask/public-graph.mjs';

export const prerender = false;

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export async function GET({ request }) {
  if (!originAllowed(request)) {
    return json({ error: 'That request did not come from this page.' }, 403);
  }
  try {
    return json(await publicGraph(), 200);
  } catch {
    return json({ error: 'The graph view did not load.' }, 502);
  }
}
