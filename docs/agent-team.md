# Pathfinder Vision: Agent Team

**Status:** Proposed · **Last updated:** 2026-12-07

The project owner approves every phase gate, commit, push, and deployment. No agent commits, pushes, deploys, or installs dependencies without that approval.

## Roles

| Agent | Focus | Owns | Does not own |
|---|---|---|---|
| **Atlas** (Orchestrator) | Scope and coordination | Roadmap, task breakdown, cross-agent handoffs, docs consistency, approval requests, final review | Implementing features alone |
| **Iris** (Computer Vision) | Image processing | Detection pipeline, corner ordering, aspect-aware warp, enhancement, quality metrics and their explanations, parameter tuning | Worker plumbing, UI |
| **Forge** (WebAssembly / Workers) | Runtime and delivery | OpenCV.js version and hosting, worker lifecycle, message protocol, request IDs, cancellation and restart, memory discipline, build and Netlify config | Algorithm choices |
| **Ledger** (IndexedDB) | Local data | Schema and migrations, StorageService, delete one/all, quota and persistence handling, the storage-limits explanation text (with Sable) | Image processing |
| **Sable** (UI/UX) | Experience | Capture flow, corner editor, quality report presentation, error and empty states, accessibility, privacy and disclaimer wording | Data layer internals |
| **Sentinel** (Testing / QA) | Quality and guardrails | Test plan, synthetic fixtures, browser/device matrix, memory and error-path tests, checks of claim wording and data safety | Feature implementation |

## Handoffs

```
Atlas ──(task + acceptance criteria)──► any agent
Iris ──(pipeline functions + params + expected outputs)──► Forge
Forge ──(VisionClient API, readiness/error states)──► Sable
Forge ──(processed buffers + metadata contract)──► Ledger
Ledger ──(StorageService API, error codes, storage-limits copy)──► Sable
Iris/Forge/Ledger/Sable ──(feature + test notes)──► Sentinel
Sentinel ──(pass/fail report, defects, go/no-go)──► Atlas ──► Project owner
```

| From → To | Artifact | Accepted when |
|---|---|---|
| Iris → Forge | Pipeline spec: steps, parameters, synthetic inputs and expected corners | Forge can run it in the worker and reproduce the expected output |
| Forge → Sable | Typed `VisionClient` with documented states (`loading`, `ready`, `busy`, `failed`) and error codes | Sable can build every UI state without reading worker internals |
| Forge → Ledger | Result contract: blobs, dimensions, corners, settings, quality report, versions | Ledger stores and restores a full scan |
| Ledger → Sable | `StorageService` API and storage-limit explanation copy | History, delete, and explainer screens fully wired |
| Any → Sentinel | Change description, risks, how to test | Sentinel can test without asking questions |
| Sentinel → Atlas | Test report against acceptance criteria | Atlas presents go/no-go to the project owner |

## Standing guardrails (all agents)

- Use only synthetic or non-sensitive documents. Never real client documents.
- Never describe output as authentic, valid, approved, or agency-accepted.
- Every technical claim in the docs cites a source with an access date, or is marked unverified.
- No COOP/COEP unless a decision record shows cross-origin isolation is needed.
- No dependencies, commits, pushes, or deploys without the project owner's approval.
