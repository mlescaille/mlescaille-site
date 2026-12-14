---
title: "Post-quantum inter-agent authorization at the edge"
kind: explorable
date: 2026-12-14
note: "Why agent-to-tool mandates break down once agents call other agents across trust domains, what broke when deploying hybrid ML-DSA-65 + Ed25519 across five Cloudflare Workers, and how A2A token exchange composes with an external tool checkpoint."
description: "An architecture experiment building a post-quantum Inter-Agent (A2A) Auth Broker on five isolated Cloudflare Workers using RFC 8693 Token Exchange, RFC 9449 DPoP, hybrid FIPS 204 ML-DSA-65 + Ed25519 signatures, Durable Object atomic replay and cascade revocation, and an external agent-license tool checkpoint."
lang: en
topics:
  - security
  - ai-agents
  - post-quantum
  - cloudflare-workers
  - distributed-systems
  - authorization
featured: false
shelf: systems
draft: false
---

Earlier, I built [agent-license](https://github.com/mlescaille/agent-town), a prototype for agent-to-tool authorization. A user signs a mandate, an issuer mints a scoped license, and an external checkpoint verifies the license plus a per-call justification before forwarding the call to a tool API.

That model holds up when one agent calls one tool. Once an orchestrator delegates to a partner research agent in another trust domain, and that partner delegates to a high-privilege executor, the threat model changes completely. Passing a single bearer credential down a multi-hop graph creates a classic confused deputy problem: any compromised agent in the middle can replay that token directly against another peer, escalate beyond its domain ceiling, or keep running after an operator tries to cut off the transaction.

To test what a real inter-agent authorization layer requires in production, I built [a2a-auth-broker](https://a2a-broker.thebes-labs.workers.dev): five isolated Cloudflare Workers implementing RFC 8693 Token Exchange, RFC 9449 DPoP sender-constraining, hybrid post-quantum `MLDSA65-Ed25519` signatures by default, linearizable Durable Object replay and revocation state, and an external `agent-license` checkpoint at the terminal tool boundary.

Three things stood out from building and deploying it live:

1. **Agent-to-agent delegation and agent-to-tool mandate enforcement belong at separate boundaries that compose cleanly.**
2. **Deploying post-quantum signatures on edge infrastructure exposes real limits in secret stores, HTTP header budgets, and cross-worker routing.**
3. **Eventual consistency breaks replay protection and kill switches, so linearizable state belongs on the critical path.**

### 1. Separating inter-agent brokering from terminal tool checkpoints

The first design decision was keeping `a2a-auth-broker` separate from `agent-license` ([ADR-001](https://github.com/mlescaille/a2a-auth-broker/blob/main/docs/adr/001-dedicated-a2a-auth-broker.md)) and letting the two layers compose across five isolated Cloudflare Workers:

- **`a2a-broker` (Authority Worker):** Handles RFC 8693 token exchange (`POST /oauth/token`), live discovery of enrolled peers via `/.well-known/agent-card.json` and `/.well-known/jwks.json`, two-stage policy evaluation, signed OAuth Token Status Lists (`GET /statuslist`), synchronous introspection (`POST /oauth/introspect`), cascade revocation (`POST /oauth/revoke`), and the A2A-to-license bridge (`POST /v1/licenses/bridge`).
- **`a2a-agent-orchestrator` (`acme.internal`):** Receives the initial user root grant (`sub: user:alice`, `hop: 0`) and exchanges it for a narrowed hop-1 token scoped strictly to `Partner Researcher`.
- **`a2a-agent-researcher` (`partner-research.external`):** Lives in an external partner trust domain where write scopes are forbidden. It verifies incoming calls locally against the signed Token Status List, then exchanges its hop-1 token for a further narrowed hop-2 token (`report.summarize` on `reports:q4`) targeting `Executor`.
- **`a2a-agent-executor` (`acme.internal`, high privilege):** Verifies incoming hop-2 calls with synchronous `/oauth/introspect` so an operator kill switch takes effect with zero cache window. Before running any tool, it bridges its verified A2A token into an `agent-license+jwt`, signs a fresh `agent-justification+jwt`, and calls the external checkpoint.
- **`a2a-tool-checkpoint` (External `agent-license` PEP):** Runs in its own Worker isolate outside `Executor`, serving `POST /v1/invoke` and an OpenID AuthZEN 1.0 discovery document (`/.well-known/authzen-configuration`). It validates all seven structural checks from `agent-license`, enforces atomic `justification.jti` replay and `budget.max_calls` ceilings, evaluates the three mandate policies (`permit-bound-call`, `forbid-agent-initiated-writes`, `forbid-direct-request-inexact`), and only then executes the terminal tool.

![Five isolated Cloudflare Workers split into two authorization boundaries: inter-agent RFC 8693 token exchange with DPoP across internal and external trust domains, and an external agent-license tool checkpoint with OpenID AuthZEN 1.0](../../assets/writing/a2a-broker-two-boundaries.svg)

<p class="caption">Boundary 1 governs per-hop inter-agent delegation across trust domains. Boundary 2 enforces user mandates, per-call justifications, and call budgets outside the executing agent.</p>

Every hop in Boundary 1 binds the issued token to one target peer (`aud`) and to the calling agent's public key thumbprint (`cnf.jkt`). Every HTTP request carries a single-use RFC 9449 `DPoP` proof binding the HTTP method (`htm`), canonical target URL (`htu`), token hash (`ath`), and a fresh `jti`.

Policy evaluation splits into two stages ([ADR-006](https://github.com/mlescaille/a2a-auth-broker/blob/main/docs/adr/006-declarative-policy-engine-and-graph-invariants.md)):

1. **Hard programmatic invariants in TypeScript:** Always run first and can never be overridden by a policy edit. They enforce `parent.aud == caller`, monotonic scope attenuation (no added actions or widened resource wildcards), expiry ceilings (`exp <= parent.exp`), acyclic RFC 8693 `act` chains, maximum hop depth, and minimum post-quantum crypto tiers per trust domain.
2. **Declarative graph rules in D1:** Default-deny, explicit-forbid-wins rules over caller, target, trust domain, and requested scopes, returning OpenID AuthZEN 1.0 responses with exact `matched_permits`, `matched_forbids`, and `invariants_checked` traces.

### 2. Three real edge constraints when deploying post-quantum auth

Using post-quantum cryptography by default sounds straightforward on paper. Deploying hybrid **NIST FIPS 204 ML-DSA-65 + RFC 8032 Ed25519** (`MLDSA65-Ed25519`, fail-closed dual verification over a domain-separated signing input) across five live Cloudflare Workers surfaced three concrete platform constraints immediately.

![Three real Cloudflare Workers constraints discovered while deploying hybrid MLDSA65-Ed25519 post-quantum auth: Worker secret 5.1 KB limit solved by 164 B FIPS 204 seed form, HTTP header budget 14.2 KB inline vs 10.7 KB kid_jku, and Error 1042 same-account workers.dev subrequest restriction solved via Service Bindings preserving canonical DPoP htu URLs](../../assets/writing/a2a-broker-pqc-edge-constraints.svg)

<p class="caption">Three production constraints surfaced during live Cloudflare deployment and documented in ADR-003 and ADR-008.</p>

#### Secret stores reject expanded ML-DSA-65 private keys (Cloudflare error `10054`)

An expanded ML-DSA-65 secret key is 4,032 raw bytes, and pairing it with the 1,952-byte public key plus Ed25519 fields produces an 8.3 KB JSON key bundle. On the first deployment pass, `wrangler secret put` rejected it immediately with Cloudflare API error `10054`: **8.3 kB exceeds the 5.1 kB per-secret binding limit**.

NIST FIPS 204 Section 5.1 defines `ML-DSA.KeyGen_internal` deterministically from a 32-byte root seed (`ξ`). Switching each Worker secret to a compact seed object (`PQH-SEED`: 32-byte Ed25519 seed plus 32-byte ML-DSA-65 `ξ` seed) shrank the secret from **8.3 KB to 164 bytes** (3% of Cloudflare's limit, 50x smaller). On isolate cold start, `hydrateAgentKeySetFromSecret()` expands the full keypair in under a millisecond and caches it in isolate memory ([ADR-003](https://github.com/mlescaille/a2a-auth-broker/blob/main/docs/adr/003-hybrid-post-quantum-mldsa65-ed25519.md)).

#### Post-quantum signatures are 52x larger in HTTP headers

A hybrid `MLDSA65-Ed25519` signature is 3,375 framed bytes (~4.5 KB base64url), compared to 64 bytes for Ed25519. Because RFC 9449 DPoP normally embeds the full public `jwk` inside the `DPoP` header alongside the `Authorization: DPoP` token, header size becomes a first-order architectural constraint.

Measured live on Cloudflare Workers (which allow 16 KB per individual header and 32 KB total request headers):

| Algorithm profile | `Authorization: DPoP` | `DPoP` (`inline_jwk`) | `DPoP` (`kid_jku`) | Combined (`inline_jwk`) | Combined (`kid_jku`) |
| --- | --- | --- | --- | --- | --- |
| **`MLDSA65-Ed25519` (Default)** | **5,682 B** | **8,525 B** | **4,993 B** | **14,207 B** | **10,675 B** |
| `ML-DSA-65` (Pure FIPS 204) | 5,586 B | 8,333 B | 4,897 B | 13,919 B | 10,483 B |
| `EdDSA` (Classical baseline) | 1,255 B | 602 B | 566 B | 1,857 B | 1,821 B |

Both `MLDSA65-Ed25519` modes fit comfortably inside Cloudflare's limits. Supporting `kid_jku` mode (referencing the peer's already-pinned JWKS rather than inlining the 2.6 KB public key on every proof) cuts 3.5 KB per hop for proxies with tighter 8 KB per-header defaults. Paired with Cloudflare's automatic **TLS 1.3 `X25519MLKEM768`** transport key exchange, every hop is post-quantum at both the transport and application layers.

#### Same-account `*.workers.dev` subrequests hit Error `1042`

Once all five Workers were deployed and serving `/.well-known/jwks.json` publicly over HTTPS, Worker-to-Worker `fetch()` calls between `*.thebes-labs.workers.dev` subdomains failed with Cloudflare's same-account subrequest restriction (Error `1042`).

Routing bound peers through **Cloudflare Service Bindings** (`createServiceRoutedFetch()` in `packages/core/src/peer.ts`) solved this while keeping all five Workers in strictly separate isolates with zero shared secrets. Every `Request` still carries its exact canonical `https://<peer>.thebes-labs.workers.dev/...` URL, so RFC 9449 DPoP `htu` validation matches byte-for-byte, and external domains fall back to normal public `fetch()` automatically ([ADR-008](https://github.com/mlescaille/a2a-auth-broker/blob/main/docs/adr/008-multi-worker-topology-and-hash-chained-audit-log.md)).

### 3. Linearizable security state, tiered revocation, and nine live attacks

Putting a DPoP replay cache or revocation list in an eventually consistent store leaves a window where an attacker can replay the same proof simultaneously at two edge locations. All security state that requires strict ordering lives inside one SQLite-backed Durable Object (`BrokerCoordinatorDO`, [ADR-007](https://github.com/mlescaille/a2a-auth-broker/blob/main/docs/adr/007-durable-object-replay-revocation-and-status-lists.md)):

- **Atomic single-use `jti` replay guard** for both DPoP proofs and `agent-justification+jwt` tokens, with a Durable Object Alarm pruning expired entries.
- **Transaction-wide (`txn`) cascade revocation:** Calling `POST /oauth/revoke` with a `txn` immediately invalidates every token across the entire delegation tree and flips their bits in the signed **OAuth Token Status List** (`draft-ietf-oauth-status-list`).
- **Tiered revocation checking:** `Partner Researcher` verifies revocation locally against the compressed, `MLDSA65-Ed25519`-signed Status List for low latency, while high-privilege `Executor` calls `POST /oauth/introspect` synchronously for a zero-millisecond revocation window.
- **Atomic `max_calls` call budgets** for `agent-license` checkpoints, fixing the in-memory budget limit documented in `agent-town`'s roadmap.
- **Linearized SHA-256 audit hash chain in D1:** Every grant, exchange, policy denial, replay catch, revocation, and checkpoint decision gets a monotonic sequence number and links to `prev_hash`, with an `MLDSA65-Ed25519` signed checkpoint replayable via `GET /api/audit/verify`.

To prove these defenses hold against real network traffic rather than only unit mocks, the live Web Console includes a **9-scenario Attack Lab** that fires real malicious requests across all five deployed Workers:

| # | Live attack scenario | Target | Observed defense |
| --- | --- | --- | --- |
| 1 | Confused deputy (`aud=researcher` forwarded to `Executor`) | `Executor` | `403 audience_mismatch` |
| 2 | Stolen access token signed with a rogue ephemeral key | `Partner Researcher` | `401 dpop_jkt_mismatch` |
| 3 | Same signed DPoP `jti` sent twice | `Partner Researcher` + DO | `401 dpop_replay_detected` |
| 4 | External partner requests `records.write` | `Broker` | `403 scope_widening_denied` |
| 5 | Delegation cycle (`Orchestrator -> Researcher -> Orchestrator`) | `Broker` | `403 delegation_cycle_denied` |
| 6 | Mid-chain `txn` kill switch before `Executor` runs | `Executor` + `/statuslist` | `401 token_revoked` + bit `1` |
| 7 | Flip 1 byte in ML-DSA-65 half + classical `EdDSA` downgrade | `Researcher` + `Broker` | `hybrid_signature_invalid` + `crypto_downgrade_denied` |
| 8 | `user_goal` license paired with `basis=user_request` lie | `Tool Checkpoint` | `403 justification_mismatch` |
| 9 | `agent_initiated` write verb + exceeding `max_calls=1` budget | `Tool Checkpoint` + DO | `forbid-agent-initiated-writes` + `budget_exceeded` |

Every check also runs in GitHub Actions CI (`20/20` Vitest unit and Worker HTTP integration tests, strict TypeScript across all six workspaces, and an ADR bundle freshness gate).

### Trade-offs and honest limits

Documenting every decision in [nine ADRs](https://github.com/mlescaille/a2a-auth-broker/blob/main/docs/adr/README.md) made the remaining boundaries explicit:

- **DPoP does not sign the HTTP request body:** RFC 9449 binds the method, URL, and access token hash, leaving payload integrity to TLS 1.3 `X25519MLKEM768`. High-stakes write endpoints that cross untrusted proxies should pair DPoP with RFC 9421 HTTP Message Signatures (`Content-Digest`).
- **Single Durable Object write serialization:** One `BrokerCoordinatorDO` per realm handles thousands of requests per second comfortably for a showcase or mid-sized deployment. At hyperscale, `dpop_jtis` should shard by `hash(jti) % N` and revocation state should shard by `txn`.
- **Audit checkpoint witnessing:** Because the broker holds the checkpoint signing key, a compromised broker with D1 write access could rewrite audit history from genesis unless an external transparency witness pins older signed checkpoints.

### Explore it yourself

The live console (styled with `linear.app`'s `DESIGN.md`), interactive 10-step architecture diagram, 9-scenario Attack Lab, Edge PQ benchmark, and all nine ADRs run live on Cloudflare Workers:

- Live workbench: [a2a-broker.thebes-labs.workers.dev](https://a2a-broker.thebes-labs.workers.dev)
- Source code and ADRs (`001` through `009`): [github.com/mlescaille/a2a-auth-broker](https://github.com/mlescaille/a2a-auth-broker)
- Companion agent-to-tool mandate spec: [github.com/mlescaille/agent-town](https://github.com/mlescaille/agent-town)
