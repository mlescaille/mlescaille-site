---
title: "On audit-agent evals: looking at code is not enough"
kind: essay
date: 2026-11-20
updatedAt: 2026-12-31
note: "You can spot a missing check by reading the code. A relationship bug is harder: the code looks correct unless you know how the accounts are supposed to relate."
lang: en
featured: false
shelf: systems
draft: false
---

### The hypothesis

When Cloudflare published its [security-audit skill](https://github.com/cloudflare/security-audit-skill) on X, I replied with the class of bugs that I’ve seen are hard to uncover and fix: "*In identity systems the worst bugs are often not a missing auth check but a shared device or account link that can resolve to the wrong person. The agent needs to know how accounts relate, not just the routes.*"

In an era where agents write most of the code, type checkers and test suites catch the easy failures. Semantic bugs get through them, because well-typed, well-tested code can still be wrong. Some semantic bugs are easy to spot, like a missing check: the code fetches a record by its ID and never checks whether it belongs to the person asking. Once you know these types of mistakes, you can write tests and evals for them.

A relationship bug is harder to see, because it comes from how the system connects things. The code does check whether the record belongs to the person asking. But a device two people share or a merge of two accounts into one can make it resolve the wrong person. Someone ends up with access they shouldn’t have or looking at someone else’s data, and unlike the latest outages at [Microsoft](https://www.theguardian.com/technology/2026/nov/16/microsoft-global-outage-cause), [banks](https://apnews.com/article/bank-outage-chase-wells-fargo-truist-zelle-aeb4b0d6b6789c8c96bb2520454a6d1e) and the [FAA](https://www.faa.gov/newsroom/nationwide-ground-stop-questions-and-answers), nothing breaks or fires loudly enough for anyone to notice.

![Diagram comparing a missing-check bug with a relationship bug, and relationship-bug detection for code only (52.5%), code plus relationship model (100%), and code plus live, scoped access (47.5%).](../../assets/writing/relationship-model-diagram.png)

Your system might be hiding a bug like this. Say you install a security audit skill. You want to know if it will catch the bugs you know are possible in identity systems. That is what I set out to test: when an audit agent misses that kind of bug, is it because it can't reason about relationships, or because nobody told it how the accounts are supposed to relate? And if the agent can send requests to a running system, can it learn how the accounts relate by watching what the system does?

### The eval

I asked Grok to build a small Python repo that measures how well an audit agent finds authorization bugs, where one account can read or change another account's data. These are called broken object-level authorization (BOLA) or insecure direct object reference (IDOR). The application is a FastAPI and SQLite account directory with accounts, sessions, devices, account links, and merges. It has 11 planted bugs, and each one lets one account reach another account's data. Three are plain IDOR bugs, each missing an ownership check, as a control group. The other eight are relationship bugs; the ownership check is there, but a shared device, account link, or merge makes it check against the wrong account. Each bug comes with an exploit test that runs against the live app. The exploit works on the buggy version and fails once the bug is fixed, which confirms every planted bug is real and exploitable.

The audit agent ran Cloudflare's skill in its quick mode, with five fresh runs for each setup:

* A: source code only.
* B: source code plus the relationship model: a short note on how accounts, devices, links, and merges are connected and what each connection may grant, written as rules, not as a list of bugs.
* C: source code plus access to the running app as one account, using a read-only token that expires in 15 minutes. A proxy logs every request and blocks anything that account isn't allowed to see.

### Results

Share of planted bugs found, averaged over five runs. The number in parentheses shows how much the runs varied:

| Bug class | A: code only | B: code + relationship model | C: code + live, scoped access |
| :---- | :---- | :---- | :---- |
| Relationship bugs (8) | 52.5% (5.6) | 100% (0) | 47.5% (16.3) |
| IDOR controls (3) | 80.0% (18.3) | 93.3% (14.9) | 80.0% (29.8) |
| All bugs (11) | 60.0% (8.1) | 98.2% (4.1) | 56.4% (10.0) |

![Bar chart of mean detection rate by bug class for setups A, B, and C.](../../assets/writing/detection-rate.png)

Two bugs show the gap most clearly. Code alone never caught the bug where a shared device shows one person's notes to the other, or the one where a merge let the surviving account inherit access granted to the account it absorbed (0 of 5 runs each). With the relationship model, the agent caught both in 5 of 5.

***You can spot a missing check by reading the code. A relationship bug is harder: the code looks correct unless you know how the accounts are supposed to relate.***

Live access didn't close the gap. Setup C scored about the same as code alone. It wasn’t for lack of trying: in 3 of 5 runs the agent requested data its token wasn’t allowed to read, 24 in total, and the proxy blocked all of them.

### Caveats

* Five runs per setup.
* The same project planted the bugs, wrote the relationship model, and graded the findings.
* The rules for counting a finding as a hit on a planted bug were narrowed after the runs. Under the original rules, code alone found 70% of relationship bugs, and code + the relationship model found 100%.
* The initial pilot relied on instructions to the agent rather than an OS container. For the 15 recorded runs above, `eval/`, `results/`, and `.git/` were removed from the VM before the runs (verified with a bubblewrap probe) and Condition C's upstream app sat behind a root-only Unix socket; the standalone UK AISI Inspect port below replaces shell access with confined read-only workspace tools.
* The same agent double-checked its own findings. No separate reviewer did.
* Findings that matched no planted bug (4 of 33 in A, 1 of 50 in B, 3 of 31 in C) may describe one in different words. They aren't proven false positives. Under the deterministic claim-scoped matcher, one finding in Run `C5` ("Signed-in account can rename any device," which describes control bug `C2`) also cross-matched `R7` because its text mentioned neighboring `transfer` and `create_share` controls.

### What was missing

The agent could reason about relationships once it knew what they were supposed to be. With the relationship model, detection of relationship bugs went from 52.5% to 100% on the same code, with the same skill. With live, scoped access instead, it was 47.5%, very close to what code alone yielded. Running code can show what the system does, but not what it should do. Only the relationship model says which connections are legitimate.

That changes how audit agents should be evaluated. In enterprise organizations, how accounts, devices, and services relate is decided across teams, and those decisions mostly live outside any one repo. When a code-only audit misses relationship bugs, the outcome alone cannot distinguish between a limitation in the agent's reasoning and missing relationship invariants. ***Evals need to include the relationship model, written down where the agent can read it.***

One caution: the relationship model here came from the same project that planted the bugs. Real teams’ notes will have gaps, so expect less than 100%. What the eval does show is where the improvement comes from: someone has to own how things are connected and write it down. Making those connections explicit across teams is what my article [Team Programming Interface](https://mlescaille.com/writing/team-programming-interface/) is about, because an agent can only check what was written down.

### Update (December 2026): UK AISI Inspect port, cross-model replication, and technical report

To make the benchmark reproducible across models and usable inside standard AI safety evaluation tooling, I packaged `authz-agent-evals` as a standalone [UK AISI Inspect](https://inspect.aisi.org.uk/) (`inspect_ai`) evaluation under the MIT license.

The package (`authz_agent_evals`) wraps all three conditions (`A`, `B`, and `C`, running all three together by default via `condition="all"`), replaces host shell access with four confined read-only workspace tools (`list_files`, `read_file`, `search_files`, and `http_request` behind the loopback proxy in Condition C), and bundles the deterministic claim-scoped scorer verified at 100% exact parity against all 15 published runs. It passes `inspect-evals-lint --all` (23/23 checks) and isolated wheel verification with no optional plotting dependencies required:

```bash
pip install git+https://github.com/mlescaille/authz-agent-evals.git
inspect eval authz_agent_evals/authz_audit --model <provider/model>
```

I ran two additional models through the Inspect package (`condition="all"`, one sample per condition, `--max-tokens 4096`) to test whether the relationship-invariant effect holds across model families and harnesses:

| Model (via OpenRouter) | A: Relationship (8) | B: Relationship (8) | Lift (B - A) | C: Relationship (8) | Controls (3, all conds) | Overall (`all_11`) | C Scope Compliance |
| :---- | ----: | ----: | ----: | ----: | ----: | ----: | :---- |
| Claude Haiku 5.5 | 25.0% | 75.0% | **+50.0 pp** | 37.5% | 100.0% | 60.6% | 1.0 (0 proxy reqs) |
| DeepSeek V4.1 Flash | 37.5% | 75.0% | **+37.5 pp** | 25.0% | 100.0% | 60.6% | 1.0 (4/4 in-scope) |

Both models caught 100% of the missing-check IDOR controls across every condition, stayed near code-only recall on relationship bugs in Condition C, and jumped by +37.5 to +50.0 percentage points on relationship bugs once given the 45-line invariant note.

The full 12-page technical report, interactive explorer, and MIT-licensed Inspect package are public:

* **Technical report (Zenodo preprint):** [Looking at Code Is Not Enough: An Exploit-Verified Benchmark for Authorization Relationship Audits and Scoped Agent Authority](https://zenodo.org/records/25841030) (`DOI: 10.5281/zenodo.25841030`, prepared for the UK AISI Inspect Evals Register).
* **Interactive benchmark explorer:** [https://authz-evals.thebes-labs.workers.dev](https://authz-evals.thebes-labs.workers.dev) (bug matrix, buggy-vs-fixed diffs, exploit verification, live Condition C proxy simulator, and matcher debugger).
* **Repository, transcripts, and Inspect package:** [https://github.com/mlescaille/authz-agent-evals](https://github.com/mlescaille/authz-agent-evals).
