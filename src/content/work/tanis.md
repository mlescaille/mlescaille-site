---
title: "Tanis: cell-based knowledge graphs at the edge"
kind: explorable
date: 2026-12-03
updatedAt: 2026-12-12
note: "Can you keep data strictly isolated in regional vaults and still run fast cross-region graph lookups without a central database? What I learned building Tanis on Cloudflare Durable Objects, and where the pattern applies beyond fraud detection."
description: "An architecture experiment testing regional isolation, 6 KB edge Counting Bloom Filters, and deterministic in-browser Oxigraph WASM querying on Cloudflare Durable Objects, plus the broader class of applications this pattern enables."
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

I wanted to build something real with Cloudflare Durable Objects and test an architecture question at the same time: can you keep customer data strictly isolated inside regional vaults (for data residency and a small blast radius) and still trace multi-hop graph relationships across regions in milliseconds, without a central database?

Durable Objects are a natural fit for cell-based isolation because each object pairs single-threaded compute with its own embedded SQLite database. Instead of bolting tenancy boundaries onto a shared cluster, every region can be its own isolated vault.

Cross-border payment networks are a concrete stress test for that trade-off. Data residency laws require customer records to stay inside national boundaries, while financial crime crosses those boundaries on purpose. A laundering ring opens a shell company in Zurich, shares a device fingerprint with an account in Singapore, and settles through a beneficiary in London. Put everything in one global graph database and you break residency while turning a regional incident into a global outage. Lock each region inside an isolated silo and investigators lose sight of the ring the moment money crosses a border.

To explore a third option, I built [Tanis](https://tanis.thebes-labs.workers.dev): twelve isolated regional vaults on Cloudflare SQLite Durable Objects, 6 KB Bloom filter routing hints at the edge, and Oxigraph compiled to WebAssembly running SPARQL 1.1 right inside the browser.

Two things this experiment showed:

1. **Strict regional isolation does not require slow cross-region fan-out.**
2. **Once the active subgraph is small enough, the browser can run the queries itself.**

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

<p class="caption">A 56-second architecture walkthrough of Tanis (<a href="https://youtu.be/p5TcFVEGj8w" target="_blank" rel="noopener noreferrer">watch on YouTube</a>): regional isolation, Bloom-filtered edge routing, and in-browser SPARQL.</p>

### 1. Strict regional isolation does not require slow cross-region fan-out

Tanis partitions a global fraud and anti-money laundering knowledge graph into twelve regional cells (`us-east`, `eu-central`, `ch-zurich`, `sg-apac`, and eight others). Each vault runs inside its own Cloudflare SQLite Durable Object (`RegionCellDO`) with no shared tables behind them.

Every vault stores its local RDF graph with forward and reverse triple indexes inside SQLite and validates every incoming write against an explicit domain ontology (`Account`, `Person`, `ShellCompany`, `Device`, `Transfer`, `ExternalRef`, and `Alert`). Because each jurisdiction owns its compute and storage together, fault injection and live evacuation stay bounded to the cell you touch. In the live workbench, you can inject latency or a hard failure into one vault and see degraded partial results with the missing region named explicitly, or evacuate a vault to another region with SHA-256 integrity verification.

The hard part of cell-based architecture is never isolation. It is cross-cell lookup. If a router has to ask all twelve regions on every entity lookup, tail latency tracks the slowest region on the planet.

Instead, each vault publishes a compact 6 KB Bloom filter summary to the edge. On a read, the edge worker probes all twelve filters locally in memory (72 KB total) and only contacts the vaults that match.

Each 6 KB filter (48,000 bits, 7 hash functions) is sized for roughly 5,000 indexed entities per vault at a 1% false-positive rate, and scales linearly at about 1.2 KB per 1,000 entities. To keep that footprint small as transaction volume grows, each vault only indexes accounts and cross-border bridge entities (people, shell companies, devices, and external account references), leaving out high-cardinality local transfers and alerts.

![Comparison of naive 12-region broadcast at 54.0 ms median latency versus Tanis 6 KB Bloom-filtered edge routing at 7.0 ms median latency with 95.5% of regions skipped and zero missed links](../../assets/writing/tanis-bloom-routing.png)

<p class="caption">Naive 12-region broadcast (54.0 ms median) vs. 6 KB Bloom-filtered edge routing (7.0 ms median, 95.5% of regions skipped, zero missed links).</p>

#### Keeping the Bloom filters fresh

Bloom routing is easy on static data. The real work starts when entities are deleted, vaults are evacuated, or writes arrive in bursts.

Standard Bloom filters only set bits to `1`, so deleting an entity or evacuating a vault leaves old bits behind and steadily inflates false positives. Instead, each vault keeps a local 4-bit Counting Bloom Filter, adding `1` to a slot's counter on insert and subtracting `1` on delete. When the vault exports its 6 KB edge summary to the coordinator (`DirectoryDO`), only slots with a counter above `0` stay set to `1`, so removed entries disappear cleanly without disturbing other entities sharing a slot. Each summary also carries an incrementing version number, so a delayed update arriving out of order can never roll back a newer filter.

Write bursts surfaced a different failure mode during bulk seeding: pushing every vault update straight to Cloudflare KV (Cloudflare's edge key-value store) hit its 1 write/sec per-key limit (rate-limit errors, HTTP 429) and left edge readers with stale filters that missed newly added links. Coalescing updates inside the coordinator Durable Object and flushing through a Durable Object Alarm with a 1,100 ms cooldown absorbed those bursts and brought missed links back to zero.

![Four-stage Bloom filter freshness pipeline: local 4-bit Counting Bloom Filter in RegionCellDO, version-fenced 6 KB summary, DirectoryDO Alarm cooldown coalescer, and atomic 72 KB edge KV snapshot with zero missed links](../../assets/writing/tanis-bloom-freshness.png)

<p class="caption">Four-stage freshness pipeline: local 4-bit ref-counted buckets, version-fenced 6 KB projections, Durable Object Alarm write-coalescing, and an atomic 72 KB edge KV snapshot.</p>

#### Measured on Cloudflare's edge

To verify that Bloom routing never drops a cross-border link, I ran a 39-query dual-mode benchmark against the live deployment (4,633 graph facts across twelve regional vaults), comparing Bloom-routed edge lookups against asking all twelve regions on every query:

| Metric | Bloom-routed (edge KV snapshot) | Asking all 12 regions |
| --- | --- | --- |
| Median lookup latency | 7.0 ms | 54.0 ms |
| Mean lookup latency | 18.5 ms | 65.3 ms |
| Tail lookup latency (95th percentile) | 70.0 ms | 110.0 ms |
| Regions skipped per query (average) | 95.5% | 0% |
| Missed links vs. asking all 12 regions | 0 (100% identical results) | 0 |
| Unnecessary region checks on absent entities | 0.00% | N/A |

A Bloom filter is allowed to occasionally ask one extra vault to double-check a candidate entity, which costs a small amount of work and preserves correctness. What it cannot do is silently skip a vault that holds a real match. Across every seeded fraud ring and probe, recall matched querying all twelve regions with zero missed links while skipping 95.5% of regions on average.

### 2. Once the active subgraph is small enough, the browser can run the queries itself

Once the edge prunes the irrelevant vaults and returns the active fraud-ring subgraph (66 facts hydrated in 4.4 ms), Tanis hands that slice to [Oxigraph](https://github.com/oxigraph/oxigraph) compiled to WebAssembly right inside the browser.

From there, investigators can run arbitrary SPARQL 1.1 queries locally in roughly 0.6 ms with zero extra server round-trips.

That split turned out to be the most reusable idea in the whole project: **prune globally at the edge, hydrate a small frozen subgraph once, and run a deterministic WebAssembly query engine on the client.**

None of these pieces are new on their own: DuckDB-WASM brings analytical queries into the browser over remote Parquet slices, local-first sync engines (ElectricSQL, PowerSync) replicate scoped relational subsets to the client, and federated RDF systems (Linked Data Fragments, Comunica) use Bloom filters to prune remote endpoints. What makes Tanis interesting is combining those ideas for graph queries on top of strictly isolated regional cells, with no central database behind them.

It gives you two advantages at the same time:

- **Lower backend cost and faster interaction:** Ad-hoc exploratory queries are usually what wreck shared graph databases and tail latency. Shifting them to an embedded client engine eliminates network round-trips and keeps regional vaults light. You also build faster: instead of maintaining dozens of custom filter endpoints and read replicas, you ship one narrow API that returns the relevant neighborhood and let the local query engine handle every follow-up view.
- **Deterministic, snapshot-consistent answers:** Every follow-up query runs over the exact same frozen slice with deterministic query semantics, rather than hitting a live mutating store or re-prompting an LLM and hoping two runs agree.

![Three-stage architecture pattern: 12 isolated regional vaults pruned 95.5% at the edge into 66 active facts, hydrated in 4.4 ms into Oxigraph WASM in the browser for 0.6 ms local SPARQL queries, plus four application classes beyond fraud detection](../../assets/writing/tanis-edge-to-wasm.png)

<p class="caption">Prune globally at the edge, hydrate one frozen neighborhood, and run deterministic sub-millisecond queries locally in WebAssembly.</p>

#### Where this pattern applies beyond fraud detection

This pattern fits any system where the global dataset is large or strictly partitioned, **yet a single user's working context is a small neighborhood** (hundreds to tens of thousands of facts):

- **Regulated and cross-tenant investigation tools (fraud and anti-money laundering, legal e-discovery, insurance claims, supply-chain provenance):** Keep records strictly isolated by jurisdiction or customer. When an investigator opens a case, hydrate only the linked slice locally so they can run dozens of ad-hoc follow-ups in under a millisecond over a frozen, auditable snapshot without hammering production vaults.
- **Verifiable AI and neuro-symbolic copilots:** Instead of re-prompting an LLM on every follow-up question (slow, expensive, and non-deterministic), hydrate the retrieved facts into a client-side graph engine once. Every citation check, path check, or constraint check runs deterministically in under a millisecond against the exact same snapshot, and the model only narrates verified results.
- **Permission, lineage, and dependency explorers (authorization graphs, data catalogs, build dependency graphs):** Global dependency or access graphs can have millions of edges, yet debugging one user's access path or one broken dataset only touches a few hops. Hydrating that slice locally turns heavy enterprise explorers into instant, zero-server-cost interactive workbenches.
- **Offline-first and privacy-sensitive personal tools:** Once a user's scoped slice is loaded (or extracted locally on device, as in [Lore](/lore/)), filtering, querying, and verifying happen completely client-side with zero recurring compute cost and reproducible offline behavior.

Where the pattern does *not* fit is just as clear: if a workload genuinely needs full-graph aggregations across millions of records at once (like training a global model or computing whole-network centrality), you cannot shrink it into a browser slice. The sweet spot is neighborhood-scoped exploration.

### Explore it yourself

The live deployment runs on Cloudflare Workers and Durable Objects, and the full source code (Workers runtime, ontology, Python `pyoxigraph` verification harness, and React workbench) is on GitHub:

- Live workbench: [tanis.thebes-labs.workers.dev](https://tanis.thebes-labs.workers.dev)
- Source code and architecture notes: [github.com/mlescaille/tanis](https://github.com/mlescaille/tanis)
