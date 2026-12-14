---
title: "Architectural taste and the taste gap"
kind: essay
date: 2026-12-14
note: "Humans struggle when taste outpaces execution. Coding agents have the gap backwards: endless output with no absorbed eye for what works. Here is an open-source skill for capturing architectural taste from real codebases."
description: "Why agent tooling for taste has centered on visual UI, how Ira Glass's Taste Gap flips for coding agents, how taste-learning tools like taste-1 compare with upfront architectural extraction, and an open-source Agent Skill for distilling ARCHITECTURE_TASTE.md."
lang: en
topics:
  - architecture
  - ai-agents
  - software-craft
  - distributed-systems
featured: false
shelf: systems
draft: false
---

Lately, as I have been looking through the skills and specs people are building to give coding agents "taste," I noticed a clear pattern: almost every one of them targets visual design.

Projects like `DESIGN.md` and [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) extract color roles, typography scales, spacing, and visual do-nots from 134 brand websites so UI agents stop generating generic layouts. In Anthropic's official [anthropics/skills](https://github.com/anthropics/skills) repository, the flagship taste-oriented skill is `frontend-design`. Even the community repository literally named [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) focuses entirely on frontend aesthetics: art direction, typography, layout variance dials, and banning background glows and generic landing pages.

Engineers do have a real lineage of talking about taste in code and systems. In his [2016 TED interview](https://www.youtube.com/watch?v=o8NPllzkFhE), Linus Torvalds defined "good taste" by rewriting singly-linked-list deletion with an indirect pointer so the head-node `if/else` special case disappears completely. Paul Graham argued in [*Taste for Makers*](https://paulgraham.com/taste.html) that taste is learnable across painting, math, and software, and Karri Saarinen (Linear) writes often about restraint (what you deliberately leave out) and intuition as compressed experience.

Yet when it comes to giving **coding agents** taste inside a real backend or distributed codebase, that architectural layer is mostly missing.

### Reviving an old question: SOLAR (*Soluciones Arquitectónicas*)

That realization hit close to home because this inquiry has followed me for a long time. Back in college, I worked on a research project called **SOLAR** (*Soluciones Arquitectónicas*, Architectural Solutions). Our proposal was straightforward: collect real, well-established software architectures so engineers could learn directly from proven practical practices.

At the time, building and maintaining a living catalog of real architectures by hand was heavy, slow work. Reading codebases, distilling why their boundaries held up, and keeping those notes current took more manual effort than a student project could sustain, so the idea stayed on the shelf.

One of the best parts of building with AI right now is being able to revive old projects and long-standing questions like SOLAR. Ideas that once demanded heavy manual curation can suddenly come back to life as small, practical tools. With coding agents that can inspect repository topology, read git refactor history, and cross-check patterns against live code, collecting architectural taste from systems that work finally becomes lightweight enough to actually use every day.

### Building taste, and the Taste Gap

A couple of weeks ago, I saved a [note from David Perell](https://substack.com/@davidperell1/note/c-267522728) quoting Ira Glass on what Glass calls **the Taste Gap**:

> "All of us who do creative work, we get into it because we have good taste. But it's like there is this gap. For the first couple years that you're making stuff, what you're making isn't so good. It's trying to be good, it has ambition to be good, but it's not that good. But your taste, the thing that got you into the game, is still killer. And your taste is good enough that you can tell that what you're making is kind of a disappointment to you... It is only by going through a volume of work that you're going to catch up and close that gap."

For humans, taste arrives first and execution catches up slowly through reps. You feel the friction of the gap because your eye recognizes good work long before your hands can reliably produce it. Jason Liu made a related point in [*If You Want Taste, You're Gonna Have to Eat*](https://jxnl.github.io/blog/personal/2026/07/05/taste/): you build taste by consuming and studying enough real examples of what works and what fails until your judgment sharpens.

Working with coding agents flips Ira Glass's gap upside down.

Agents arrive with enormous execution speed and volume. Ask an agent to add a feature to an existing repo and it will produce a compiling PR with green tests in minutes. Yet the change often feels bolted on from a different engineering team. Give an agent a six-file service with zero frameworks and, left to its defaults, it will add `Service` and `Repository` layers, wrap raw SQLite behind an ORM, pull in a mock framework for a pure function, or imitate the oldest legacy file it happens to grep first.

The gap is backwards: massive output, almost no taste of its own.

![Hand-drawn Excalidraw-style diagram in two sections. Section 1 compares Human (high taste, execution catching up through reps) against Coding Agent (high execution in minutes, low taste that averages the internet). Section 2 shows a four-step pipeline from Codebases and Git through Extract and Map (Opposite Test and When to skip) calibrated by Your Intuition (3-6 Qs) into ARCHITECTURE_TASTE.md (Trade-offs, Exemplars, Quarantine) and then the Coding Agent.](../../assets/writing/architecture-taste-diagram.jpg)

*The flipped Taste Gap and how upfront extraction plus author calibration turns implicit codebase judgment into a readable spec.*

What brought me to building a skill for this was thinking about where taste actually comes from in the first place.

***Taste is a measure of how much you have seen that actually works or looks right, combined with the intuition you built from the world you absorbed.***

An LLM has been trained on the entire public internet, absorbing great production systems alongside outdated enterprise tutorials, toy blog demos, and half-finished migrations. Reading everything equally produces a statistical average. Real taste comes from selection and scar tissue: noticing which architectures held up in real systems you studied or operated, which trade-offs earned their complexity, and which ones hurt.

### Letting your agent learn taste

People are starting to tackle how an agent learns that judgment directly. One notable recent release is Command Code's [`taste-1`](https://commandcode.ai/docs/taste), a preference-learning subsystem inside their terminal coding agent (marketed as a neuro-symbolic taste model, though community teardowns note it operates as a prompt and context pipeline over your selected LLM). It watches your live accepts, rejections, manual edits, and git history to maintain a readable `.commandcode/taste/taste.md` file that gets injected into future sessions.

That points in a useful direction: agents perform far better when tacit taste lives in an explicit, human-readable artifact. In an [earlier eval on security audit agents](https://www.mlescaille.com/writing/audit-agent-evals/), I saw a concrete version of the same principle. An audit agent missed relationship bugs until someone wrote down how accounts, devices, and merges were supposed to relate; once that model existed in a file the agent could read, detection rose from 52.5% to 100% on the exact same code.

If you are wondering how `architecture-taste` differs from `taste-1`, the two sit at different layers and solve slightly different parts of the problem:

- **Open, portable skill vs. single-harness subsystem:** `taste-1` is proprietary and tied to Command Code's terminal CLI. `architecture-taste` is an open, inspectable `SKILL.md` package plus a zero-dependency Python recon script (`arch_recon.py`) that works across Antigravity, Claude Code, Codex, and Cursor, with zero hidden prompts or automatic commit scraping.
- **Explicit calibration vs. passive session capture:** `taste-1` shines at quietly picking up day-to-day personal coding habits (naming, formatting, small edit preferences) over repeated sessions. Passive mining from git history has a catch, though: an older repo contains both your best craft and your oldest compromises. `architecture-taste` runs upfront before the first PR and pauses for 3 to 6 concrete author questions so you explicitly put legacy code in quarantine rather than accidentally teaching the agent to copy it.
- **System architecture and reusable patterns vs. coding style:** `architecture-taste` focuses specifically on architectural judgment (Opposite-Test trade-offs, complexity budgets, boundaries, Golden Exemplars, and Legacy Quarantine), supports synthesizing shared taste across multiple admired repos, ships a growable library of proven software patterns with clear **when-to-skip-it** boundaries, and includes a 7-lens review mode to audit PRs and RFCs.

### From `DESIGN.md` to `ARCHITECTURE_TASTE.md`

Most repositories give coding agents either nothing or an `ARCHITECTURE.md` that lists folders alongside generic advice ("write clean, modular, maintainable code"). Neither tells an agent how to make real architectural decisions in that specific codebase.

To close that gap, I built an open-source multi-agent skill called [architecture-taste](https://github.com/mlescaille/architecture-taste) (installable across Antigravity, Claude Code, Codex, Cursor, and other Agent Skills clients). It inspects one or more existing codebases, asks a handful of calibration questions to separate intentional craft from legacy debt, and outputs a portable `ARCHITECTURE_TASTE.md` plus an optional compact rule under 3 KB for `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.agents/rules/`, Cursor `.mdc`, or GitHub Copilot.

Four rules keep the extracted spec concrete:

1. **The Opposite Test.** Every core principle takes the form **`X` even over `Y`**, where a strong engineer on another team could reasonably defend `Y`. *"Synchronous raw SQLite and native Workers APIs even over ORMs and HTTP frameworks"* passes because plenty of good teams gladly pick an ORM and a router. *"Write readable, well-tested code"* fails because nobody argues for the opposite, so the skill cuts it.
2. **Evidence from code and git archaeology.** READMEs often describe who a team wished they were two years ago. Real taste shows up in dependency manifests, file-size distributions, conspicuous absences (no ORM, no Redux, no barrel files), and git refactor or net-deletion commits. Whatever bothered an author enough to rewrite or tear out is the clearest signal of aesthetic boundaries.
3. **Golden Exemplars paired with Legacy Quarantine.** Coding agents learn fastest by imitating existing files. When a repo has evolved from an older `v1/` pattern to a cleaner `v2/` pattern, an agent grepping the codebase can easily copy `v1/`. Naming **Golden Exemplars** to imitate and **Legacy Quarantine** files to leave alone removes that guesswork.
4. **Anti-Taste guardrails.** Explicitly listing the enterprise boilerplate and default LLM habits a repo refuses to accept stops drift during planning, before a single file is created.

### What extraction looks like on Tanis

To ground the skill in real code, I ran it on [Tanis](https://github.com/mlescaille/tanis), a cell-based federated AML knowledge graph built on Cloudflare Durable Objects, Counting Bloom Filters, and in-browser Oxigraph WASM (full extracted spec in [examples/tanis/ARCHITECTURE_TASTE.md](https://github.com/mlescaille/architecture-taste/blob/main/examples/tanis/ARCHITECTURE_TASTE.md)).

Running recon and forensic sampling surfaced clear architectural taste right away:

- **Dependency restraint:** `apps/edge-api/package.json` carries a single runtime dependency (`zod`). Routing uses native Workers `fetch`, storage uses synchronous Durable Object SQLite, hashing uses Web Crypto `crypto.subtle`, and the AI copilot calls Gemini with raw `fetch` plus a deterministic fallback (`deterministicPlan()`) whenever `GEMINI_API_KEY` is missing or model output fails Zod validation.
- **Deliberate complexity budget:** Eight source files hold the entire edge runtime. Complexity is intentionally concentrated inside `region-cell-do.ts` (atomic SQLite quads, reference-counted 4-bit Counting Bloom Filters, live generation evacuation) and `directory-do.ts` (monotonic version fencing and alarm-coalesced KV publishing), while pure domain modules (`bloom.ts`, `ontology.ts`) stay flat and free of I/O imports.
- **Honest quarantine:** Recon immediately surfaced `apps/web/src/App.tsx` at 728 lines. Rather than glossing over it, the extracted spec puts `App.tsx` under Do-Not-Grow quarantine and directs agents to build new UI views after focused components like `SparqlConsole.tsx` or `BloomTelemetry.tsx`.

### Absorbing what works: proven patterns and when to skip them

If taste grows from how much you have seen that works, an architecture skill should also carry a living catalog of patterns that consistently produce strong software, pointing to exact places where they are used in the wild and in open-source codebases you trust.

`architecture-taste` ships with a growable pattern library ([good-software-patterns.md](https://github.com/mlescaille/architecture-taste/blob/main/skills/architecture-taste/references/good-software-patterns.md)). Every card captures four things: the architectural tension resolved, concrete real-world and repo-level usages, hard-won production traps, and **when to skip it** (when not to use the pattern).

Take the central pattern from [Tanis](https://www.mlescaille.com/writing/tanis/), **Prune at the Edge, Query Locally in WASM**:

- **How it works:** Partition global state into sovereign cells, publish compact versioned membership summaries (6 KB Counting Bloom Filters) to the edge, prune 95%+ of irrelevant partitions in microseconds, hydrate the small working neighborhood once, and run arbitrary follow-up queries locally in an embedded browser WASM engine in under a millisecond.
- **Where it is used:** DuckDB-WASM (range-sliced Parquet queried locally in the browser), local-first sync engines like Linear, ElectricSQL, PowerSync, and Rocicorp Zero (scoped slices replicated into client SQLite-WASM), Linked Data Fragments and Comunica (Bloom filters pruning federated RDF endpoints), and Tanis itself (`bloom.ts`, `directory-do.ts`, `index.ts`, and `oxigraph-client.ts`).
- **Hard-won traps recorded on the card:** Standard Bloom filters cannot handle deletes cleanly (solved via per-cell `entity_refs` ref-counting and never decrementing saturated 4-bit counters), delayed async filter pushes can overwrite newer state (solved via monotonic `(generation, filterEpoch)` fencing), and burst updates hit Cloudflare KV's 1 write/sec per-key limit (solved by coalescing KV publishes behind a 1,100 ms Durable Object Alarm).
- **When to skip it:** Full-dataset global aggregations across millions of records at once, such as whole-network centrality, ML training, or warehouse-wide BI rollups. You cannot shrink an entire global graph into a browser slice, so forcing WASM there breaks the workload.

***Half of architectural taste is recognizing a pattern that works; the other half is knowing when to skip it.***

Writing down **when not to use a pattern** is especially critical for agents. Tell an agent that *Functional Core, Imperative Shell* or *Honest Partial Failure* produces good software without saying when to skip it, and it will wrap a 15-line CRUD handler in ports and adapters or make an authorization check fail open.

### How the skill runs

`architecture-taste` supports five modes:

1. **Extract (Single Repo):** Runs a zero-dependency Python recon script (`arch_recon.py`) to inspect topology, file-size distributions, manifests, test layouts, high-churn files, and refactor/deletion git commits, then samples high-signal files and maps recognized patterns to exact file paths.
2. **Synthesize (Multi-Repo):** Compares two or more admired repositories, separating **Invariant Core Taste** (patterns that hold across different stacks) from domain-scoped choices, language idioms, and unresolved tensions.
3. **Calibrate (Interactive):** Pauses before writing the spec to ask 3 to 6 concrete questions grounded in observed code (*"Older routes in `v1/` do X while `v2/` does Y; should `v1/` be quarantined?"*). This is where your own intuition enters the loop so legacy debt never gets frozen as law.
4. **Taste-Check (Review):** Audits a git diff, PR, RFC, or plan against `ARCHITECTURE_TASTE.md` and the nearest Golden Exemplar across 7 lenses (trade-offs, boundaries, complexity budget, abstraction threshold, LLM slop, pattern fit and when to skip it, and exemplar fidelity), returning exemplar-backed rewrites.
5. **Pattern-Fit & Catalog Growth:** Checks a new system design against where each pattern works and when to skip it, points to working reference implementations, and appends new pattern cards as you discover them in future projects.

### Limits and caveats

Writing taste down makes it legible to agents, and it has clear limits:

- **Your own eye still sets the bar.** Extracting patterns from a codebase only gets you halfway; calibration still depends on a human who has lived with the system and knows which parts are intentional craft and which parts are compromises they regret.
- **Taste evolves as a system scales.** Trade-offs that make a 5,000-line codebase crisp can become bottlenecks at 500,000 lines. When Taste-Check flags a legitimate deviation (`NOTE`), treat it as a prompt to update `ARCHITECTURE_TASTE.md`.
- **Prose guides design; deterministic gates enforce invariants.** A taste spec guides how an agent structures a change before writing code. Security boundaries, schema contracts, and correctness invariants still belong in type checkers, SHACL/Zod validators, and automated tests.

Humans close Ira Glass's Taste Gap by doing enough volume until skill catches up to intuition. With coding agents, volume is suddenly free. Reviving the question we asked back in SOLAR means distilling what has actually held up across real systems, naming where it stops working, and handing that absorbed judgment to both engineers and coding agents before the first PR is written.

The skill, zero-dependency recon script, pattern catalog, unit tests, and full Tanis worked example are open source at [github.com/mlescaille/architecture-taste](https://github.com/mlescaille/architecture-taste) (`npx skills add mlescaille/architecture-taste`).

If you had to hand a coding agent one page explaining your architectural taste before its first PR on your codebase, what is the first trade-off or legacy file you would put on it?
