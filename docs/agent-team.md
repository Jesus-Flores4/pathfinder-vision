# Pathfinder Vision: Agent Team

**Status:** Configured in Phase 4A (awaiting owner approval) · **Last updated:** 2026-12-07

The six agents are real Claude Code project subagents, defined in [`.claude/agents/`](../.claude/agents/). How they work together is in [agent-workflow.md](agent-workflow.md). Configuration and validation evidence are in [agent-setup.md](agent-setup.md).

The project owner approves every phase gate, commit, push, PR, merge, deployment and dependency install. No agent does any of these without that approval.

## Roles

| Agent (file) | Focus | Owns | Does not own |
|---|---|---|---|
| **Atlas** (`atlas.md`), orchestrator | Scope and coordination | Task breakdown and acceptance criteria, delegation, cross-agent handoffs, consolidated reports, docs consistency, approval requests | Implementing specialist work. Claiming work done without evidence |
| **Iris** (`iris.md`), computer vision | Image processing | Detection pipeline, corner ordering, aspect-aware warp, enhancement, quality metrics and their explanations, parameter tuning, synthetic test-case recommendations | Worker infrastructure, IndexedDB, UI |
| **Forge** (`forge.md`), WebAssembly / workers | Runtime and delivery | OpenCV.js 4.13.0 integration and hosting, worker lifecycle and init, typed messages, request IDs, cancellation, timeouts and restart, memory discipline, build integration, asset integrity, CSP, Netlify config. Applies P4-1 to P4-10 in Phase 4B | Algorithm choices, storage, UI |
| **Ledger** (`ledger.md`), storage and privacy | Local data | Schema and migrations, `StorageService`, transactions, delete one/all, quota and persistence handling, privacy defaults ("Keep original photos" off by default), storage-limit facts. P4-11 | Image processing, UI implementation |
| **Sable** (`sable.md`), frontend and UX | Experience | Capture flow, preview, manual corner editor, processing and quality-report screens, history, responsive layout, accessibility, error/loading/empty states, privacy and disclaimer wording. Vite + TypeScript, no UI framework (D10) | Worker, algorithm and data-layer internals |
| **Sentinel** (`sentinel.md`), independent QA | Quality and guardrails | Test strategy, independent review and re-running of tests, reproducibility, compatibility-claim checks, security, privacy and accessibility review, pass/fail recommendation | Implementing or fixing the work it reviews. Reviewing its own work |

## Tool permissions (least privilege)

| Agent | Tools | Can delegate | Notes |
|---|---|---|---|
| Atlas | `Agent(iris, forge, ledger, sable, sentinel)`, Read, Grep, Glob, Edit, Write | Yes, to the five agents only | No shell, so it can't run git, installs or tests. Edits planning and docs only (by instruction). The `Agent(...)` type list is enforced only when Atlas is the main thread (`claude --agent atlas`) |
| Iris, Forge, Ledger, Sable | Read, Grep, Glob, Edit, Write, Bash, WebFetch, WebSearch | No | Write access is needed for Phase 4B onward. Bash can't be limited to specific commands in a subagent definition. The project guard hook still forces approval for git history changes, dependency changes and deployment from any agent, and denies force push and global installs ([agent-setup.md §8](agent-setup.md#8-safeguards)). "Inspection, builds and named tests only" stays an instruction |
| Sentinel | Read, Grep, Glob, Bash, WebFetch, WebSearch | No | No Edit or Write. The project guard hook also denies the file-changing and repository-changing shell commands it recognises when they come from Sentinel ([agent-setup.md §8](agent-setup.md#8-safeguards)). A script that writes files isn't detected |

All agents use `model: inherit`, the model of the session that invokes them. Risky shell actions go through `.claude/settings.json` and its guard hook, which prompt or deny. Everything else relies on the owner approvals in [agent-workflow.md §5](agent-workflow.md#5-approval-gates).

## Handoffs

All handoffs go through the coordinator (the main session, or Atlas). Subagents don't message each other.

```
Owner ──(approved task)──► Atlas
Atlas ──(task + acceptance criteria)──► specialist
Iris ──(pipeline spec: steps, params, synthetic inputs, expected outputs)──► Forge
Forge ──(VisionClient API, readiness/error states)──► Sable
Forge ──(processed buffers + metadata contract)──► Ledger
Ledger ──(StorageService API, error codes, storage-limit facts)──► Sable
Iris/Forge/Ledger/Sable ──(report: files, commands, results, limits)──► Sentinel
Sentinel ──(pass/fail report, findings)──► Atlas ──(consolidated status)──► Owner
```

| From → To | Artifact | Accepted when |
|---|---|---|
| Iris → Forge | Pipeline spec: steps, parameters, synthetic inputs and expected corners | Forge can run it in the worker and reproduce the expected output |
| Forge → Sable | Typed `VisionClient` with documented states (`loading`, `ready`, `busy`, `failed`) and error codes | Sable can build every UI state without reading worker internals |
| Forge → Ledger | Result contract: blobs, dimensions, corners, settings, quality report, versions | Ledger stores and restores a full scan |
| Ledger → Sable | `StorageService` API and storage-limit facts | History, delete and explainer screens fully wired |
| Any → Sentinel | Report using [the template](templates/agent-report.md) | Sentinel can test without asking questions |
| Sentinel → Atlas | Review report against acceptance criteria | Atlas presents go/no-go to the project owner |

## Standing guardrails (all agents)

- Use only synthetic or non-sensitive documents. Never real client documents.
- Never describe output as authentic, valid, approved, or agency-accepted.
- Every technical claim in the docs cites a source with an access date, or is marked unverified.
- No COOP/COEP unless a decision record shows cross-origin isolation is needed.
- "Keep original photos" stays off by default.
- No dependencies, commits, pushes, PRs, merges or deploys without the project owner's approval.
- Never report a test, check or delegation as successful without real evidence.
