# mlescaille.com

Astro static site. One content collection (`work`) holds everything —
essays, poems, talks, explorables — which is what makes the mixed
"obra" list possible.

Coding agents should read `AGENTS.md` before changing the site. Web agents can
start with the curated `/llms.txt`, inspect `/content-index.json`, and retrieve
plain Markdown from the `index.md` alternative advertised by each local work.

## Run locally
    npm install
    npm run dev        # http://localhost:4321
    npm test           # paper-walk graph, no API key

## Ask

`/ask` is a paper walk over the public graph in `graph/public.ttl` (plus
`graph/ontology.ttl`). Oxigraph answers only vetted SPARQL templates. A
question can select a template and a slot from a closed list. It cannot
send its own query. Every answer shows the hops it walked and the public
page or repository they cite. A missing page is "not written up yet."
Facts still marked draft wear a badge. Confirmed edges do not.

There is no model key. Optional limits, unchanged: `ASK_MAX_QUESTION_CHARS`,
`ASK_RATE_LIMIT_MAX`, `ASK_RATE_LIMIT_WINDOW_MS`, `ASK_DAILY_REQUEST_CAP`.
The server log is one JSON line (time, outcome, template, step count, status).
It does not include the question.

## Publish a new article (the whole workflow)
1. Create `src/content/work/my-article.md`:

       ---
       title: "My article"
       kind: essay            # essay | poem | explorable | talk | audio | convention
       date: 2026-08-01
       note: "One-line description for lists."
       featured: true         # show on homepage
       draft: true            # invisible until false
       ---
       Body in markdown.

2. Write. Preview with `npm run dev`.
3. Set `draft: false`, commit, push. Vercel/Netlify rebuilds and it's live —
   article page, writing index, and homepage all update from the frontmatter.

For pieces that live elsewhere (Medium, YouTube), add `external: <url>`
and omit the body — they join the lists and link out.

The homepage "ahora / now" block is `src/data/now.json` — edit, push.

## Metrics
GoatCounter (free, no cookies, no consent banner):
1. Create an account at goatcounter.com with site code `mlescaille`.
2. Uncomment the script tag in `src/layouts/Base.astro`.
3. Dashboard at https://mlescaille.goatcounter.com — views, referrers,
   top pages. That's the basics covered.

Alternatives if you outgrow it: Plausible (~$9/mo, prettier), or
Cloudflare Web Analytics (free if DNS moves to Cloudflare).

## Newsletter
The form on the homepage needs a provider. Buttondown fits a writer
(markdown emails, subscriber stats, free < 100 subscribers): create an
account, then set the form action in `src/pages/index.astro` to
`https://buttondown.com/api/emails/embed-subscribe/<username>`.
Export your existing Squarespace subscriber list and import it there.

## Deploy
- Vercel or Netlify: import the repo, framework preset "Astro", done.
  Auto-deploys on every push.
- `/lore` is the [Lore](https://github.com/mlescaille/lore) app, built
  from the commit in `lore.rev` during `npm run build`. To publish a
  newer Lore, change that SHA and push. No second Vercel project.
- Point the mlescaille.com domain at the new deploy when ready;
  Squarespace stays live until the moment you flip DNS.

## Speaking page
/speaking is live with an "I'm open to speaking" block.
Replace the placeholder contact (hello@mlescaille.com) in
src/pages/speaking/index.astro with your real public address,
and prune the topics list to taste.

## Still to build
- /about page (nav link exists)
- Poetry migration from Squarespace (paste each poem as kind: poem)
- Museum link currently points at the GitHub repo — update when it has a home
