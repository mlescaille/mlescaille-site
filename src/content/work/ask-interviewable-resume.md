---
title: "Ask: An Interviewable Resume"
kind: essay
date: 2026-12-03
note: "How I built /ask on mlescaille.com using an RDF 1.2 knowledge graph and Oxigraph, with every answer traced to a public source and every starter checked at build time."
lang: en
featured: true
shelf: systems
draft: false
---

In November 2026, [Dan Sabin wrote](https://www.linkedin.com/posts/sabind_dan-sabin-a-resume-you-can-interview-activity-7528105464480530432-EeZe) a LinkedIn post starting with *"I built a resume you can interview."* I thought it was a cool idea. I had already worked with Oxigraph and thought I could use that knowledge to build my own version of it.

> I built a resume you can interview. dansabin.com is an AI that speaks as me, on infrastructure I designed and run: a multi-region serverless stack on AWS, a Knowledge Base of my own words, and a chat that searches before it answers and says "I don't know" rather than guess. Ask it about my time building agentic workflows at Amazon, how I retooled a 200-person QA organization at Apple, or how I build with coding agents today. Every answer comes from pages I wrote, and you can read the pages instead if you'd rather. If you're hiring at Principal or Partner level for open, ambiguous problems, interview it the way you'd interview me. Then reach out.

I liked two things about [dansabin.com](https://dansabin.com): answers come from pages he wrote, and the chat says *"I don't know"* when it cannot answer. On 19 November 2026, I started building my own version on [mlescaille.com](https://www.mlescaille.com), and kept a log of the process so I could write about it later. I wanted visitors to ask about my work, see the pages behind every answer, and get *"not written up yet"* when my public pages do not cover something.

### Design first, then the graph

The first pull request I got back retrieved published prose and used two language models, one to route the question and another to write the answer. I stopped there and asked for design mocks before doing any more work. From those mocks, I picked a layout that walks a curated graph one hop at a time and shows each card next to the files that back it up.

The graph lives in `graph/public.ttl` alongside `graph/ontology.ttl`. Both are written in [RDF 1.2 Turtle](https://www.w3.org/TR/rdf12-turtle/), a plain-text format for entities and the links between them. In a basic graph, a link only connects two things, like saying I owned a project. **Reification** lets you attach facts to the link itself, such as where it was published, when it held, and whether I have reviewed it (the [W3C RDF 1.2 Primer](https://www.w3.org/TR/rdf12-primer/) gives a good overview of how RDF 1.2 reifiers work). Using RDF 1.2 annotation syntax (`~` and `{| ... |}`), one block asserts the link and hangs all of that metadata directly on it:

```turtle
:mari ml:owned :proj-lore ~ e:lore-owned {|
  ml:impact "Shipped a tool that reads screenshots on-device and never uploads them, live at mlescaille.com/lore." ;
  ml:showsSkill :sk-privacy-by-design, :sk-prototyping ;
  ml:confidence 1.0 ;
  ml:source <https://www.mlescaille.com/writing/lore-screenshots-as-your-bio/>,
            <https://github.com/mlescaille/lore> ;
  ml:review ml:Confirmed
|} .
```

Oxigraph (`oxigraph@0.5.13` on npm) runs SPARQL 1.2 queries directly inside the existing Vercel function, so there is no separate database to run. Anything marked `Unapproved` stays out of query results, and anything without a first-person public page shows up in dotted pink as not written up yet.

### How a question is answered

The site runs on Astro and Vercel. The [/ask](/ask/) page is static and posts questions to `/api/ask`.

When a question arrives, `/api/ask` matches it against a closed catalog that selects one of eight read-only SPARQL templates and fills its slots from a fixed list of identifiers. There is no language model in the request path, and user input is never interpolated into SPARQL. Oxigraph runs the query over the ontology and `public.ttl`, and the route returns numbered cards linked to the pages and repositories that support them. If nothing in the catalog matches, the page says the question is not a path in the public graph.

```mermaid
flowchart TB
  subgraph author["Authoring"]
    direction LR
    A1["Public pages & resume"] --> A2["public.ttl (RDF 1.2 graph)"]
    A2 --> A3["Starter gate"]
    A3 --> A4["Build & deploy Astro on Vercel"]
  end
  subgraph runtime["A question on mlescaille.com/ask"]
    direction LR
    B1["Browser /ask"] --> B2["Vercel function /api/ask"]
    B2 --> B3["Closed catalog to vetted template"]
    B3 --> B4["Oxigraph + public.ttl"]
    B4 --> B5["Answer cards, sources & gaps"]
  end
  A4 --> B1
```

### Starters have to be backed by the graph

The suggested questions on the page are checked during the build. `check-starters.mjs` runs every starter against the public graph and requires at least two cards, at least one confirmed card, and at least one public page or source link. If any starter fails, the build fails.

Right now those chips cover what I have built with agents, leadership, leading across teams, mentoring, and what led to [Lore](/lore/), a local-only tool I built that reads a screenshot roll in the browser and returns a short portrait of what you kept. Visitors can also type any other question that matches a path in the catalog.

***A starter question only ships if the graph I deployed can answer it.***

### How it shipped

I delegated the implementation to cloud agents opening pull requests on [mlescaille/mlescaille-site](https://github.com/mlescaille/mlescaille-site), and checked screenshots before merging anything to `main`. It came together over a few focused passes:

* Replacing the initial prose-retrieval prototype with the curated RDF 1.2 graph walk.
* Fixing a request-origin check that had been rejecting live clicks and adding the build-time starter gate.
* Adding the projects I had built with agents into the public graph.
* Wiring up the File, Edit, Graph, and Help menus in the window chrome.
* Adding the read-only entity and edge browser at `/ask?view=graph`, served from `/api/graph` over the same Oxigraph store.

### Try it and what's next

You can try it at [/ask](/ask/) or browse the confirmed entities and edges at [/ask?view=graph](/ask?view=graph).

I have already extracted the reusable pieces into [ask-folio](https://github.com/mlescaille/ask-folio): an open RDF 1.2 ontology, a portable agent skill for building and updating a graph without writing Turtle by hand, a CLI validator and content-sync command, and a browser-WASM component that runs statically on hosts like GitHub Pages with no backend. Next, I want to wire that content-sync workflow into this site so newly published essays automatically show up as draft graph updates to review, and keep refining `ask-folio` as people try it.

Stay tuned.
