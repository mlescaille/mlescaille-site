---
title: "Tanis: cell-based knowledge graphs at the edge"
kind: explorable
date: 2026-12-03
note: "What happens when strict data residency collides with cross-border fraud detection? An interactive architecture showcase built on Cloudflare Durable Objects, Counting Bloom Filters, and Oxigraph WASM."
description: "Architecture write-up and live explorable for Tanis, a regional-vault RDF knowledge graph built with 12 Cloudflare SQLite Durable Objects, 6 KB Counting Bloom Filters, KV write-coalescing, and in-browser Oxigraph WASM SPARQL 1.1."
lang: en
topics:
  - distributed-systems
  - cell-architecture
  - knowledge-graphs
  - cloudflare-workers
  - webassembly
featured: false
shelf: systems
draft: false
---

Cross-border payment networks sit between two constraints that do not like each other.

Data residency laws require customer records to stay inside national boundaries. Financial crime ignores those boundaries on purpose. A laundering ring opens a shell company in Zurich, shares a device fingerprint with an account in Singapore, and settles through a beneficiary in London. If you put every record into one global graph database, you violate residency and turn a single regional incident into a global outage. If you lock each region inside an isolated silo, investigators lose sight of the ring the moment money crosses a border.

I built [Tanis](https://tanis.thebes-labs.workers.dev) to explore a third option: keeping data strictly isolated inside regional vaults while still tracing multi-hop fraud rings across jurisdictions in milliseconds.

<div class="video-embed">
  <iframe
    src="https://www.youtube-nocookie.com/embed/p5TcFVEGj8w"
    title="Tanis architecture showcase: cell-based knowledge graphs at the edge"
    loading="lazy"
    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    referrerpolicy="strict-origin-when-cross-origin"
    allowfullscreen
  ></iframe>
</div>

<p class="caption">A 56-second architecture walkthrough of Tanis (<a href="https://youtu.be/p5TcFVEGj8w" target="_blank" rel="noopener noreferrer">watch on YouTube</a>): the residency-versus-visibility tension, twelve regional vaults, Bloom-filtered routing, and in-browser SPARQL.</p>

### Twelve regional vaults, zero shared tables

Tanis partitions a global AML knowledge graph into twelve regional cells (`us-east`, `eu-fra`, `ch-zrh`, `sg-sin`, and eight others). Each vault runs inside its own Cloudflare SQLite Durable Object (`RegionCellDO`).

There is no shared database behind them. Every vault stores its local RDF quads across `SPO`, `POS`, and `OSP` indexes and validates every incoming write against an explicit AML ontology (`Account`, `Person`, `ShellCompany`, `Device`, `Transfer`, `ExternalRef`, and `Alert`). Because each jurisdiction owns its compute and storage together, fault injection and live evacuation stay bounded to the cell you touch. In the workbench, you can inject latency or a hard failure into a single vault, watch degraded partial results surface clearly with the missing region named, or evacuate a vault to a target region with SHA-256 integrity verification.

### Routing across vaults without broadcasting to all twelve

The hard part of cell-based architecture is not isolation; it is cross-cell lookup.

If a coordinator has to broadcast every entity lookup to all twelve vaults, tail latency tracks the slowest region on the planet. To avoid full fan-out, each vault maintains a reference-counted 4-bit Counting Bloom Filter (`m = 48,000` bits, `k = 7` hash functions using Kirsch-Mitzenmacher double hashing over `SHA-256(pepper || iri)`). Unlike a standard Bloom filter, reference counting lets a vault support deletes and live evacuations cleanly without drifting into permanent false positives.

Each vault projects its filter down to a 6 KB binary summary and pushes it to a routing coordinator (`DirectoryDO`), fenced by monotonic `(generation, filterEpoch)` tokens so stale updates can never overwrite newer state.

One practical Cloudflare constraint surfaced immediately during bulk seeding: Cloudflare KV enforces a limit of one write per second per key. Naive per-batch filter publishing triggers `429` throttling and stale routing reads. Moving KV publication behind a Durable Object Alarm with a 1,100 ms cooldown coalesced burst updates cleanly while keeping routing snapshots consistent.

### Measured on Cloudflare's edge

To verify that Bloom routing never misses a cross-border link, I ran a 39-query dual-mode benchmark against the live deployment (`4,633` quads across twelve regional vaults), comparing Bloom-routed edge queries against a naive twelve-cell broadcast:

| Metric | Bloom-routed (KV snapshot) | Naive 12-cell fan-out |
| --- | --- | --- |
| P50 edge latency | 7.0 ms | 54.0 ms |
| Mean edge latency | 18.5 ms | 65.3 ms |
| P95 edge latency | 70.0 ms | 110.0 ms |
| Average regional vaults pruned | 95.5% | 0% |
| False negatives vs. ground truth | 0 (100% recall parity) | 0 |
| Empirical false-positive rate (absent probes) | 0.00% | N/A |

A Bloom filter can occasionally ask one extra vault to double-check a candidate entity, which costs a tiny bit of work and preserves correctness. What it cannot do is silently drop a real match. Across every seeded fraud ring and probe, recall matched the full twelve-cell broadcast with zero false negatives while skipping 95.5% of vaults on average.

### In-browser SPARQL with Oxigraph WASM

Once the edge prunes the irrelevant vaults and returns the active fraud-ring subgraph (66 quads hydrated in 4.4 ms), Tanis hands the subgraph to [Oxigraph](https://github.com/oxigraph/oxigraph) compiled to WebAssembly right inside the browser.

From there, investigators can run arbitrary SPARQL 1.1 queries locally in roughly 0.6 ms with zero extra server round-trips. Keeping exploratory graph queries in the browser takes read pressure off the regional vaults and turns the frontend into a real query workbench rather than a static dashboard.

### Explore it yourself

The live deployment runs on Cloudflare Workers and Durable Objects, and the full source code (Workers runtime, ontology, Python `pyoxigraph` verification harness, and React workbench) is on GitHub:

- Live workbench: [tanis.thebes-labs.workers.dev](https://tanis.thebes-labs.workers.dev)
- Source code and architecture notes: [github.com/mlescaille/tanis](https://github.com/mlescaille/tanis)
