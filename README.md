# Pathfinder Vision

Browser-based intelligent document scanning and image-quality analysis for immigration paperwork. It is planned as a future module of **Pathfinder AI**. It is powered by OpenCV.js (WebAssembly), Web Workers, and IndexedDB.

> **Status:** Phase 2, research and architecture. No application code yet.

## What it will do

- Capture a document with the device camera, or upload an image
- Detect the document's four corners automatically, with **manual corner adjustment** when detection misses
- Flatten the document with perspective correction, **preserving its aspect ratio** (passports, IDs, certificates)
- Optionally enhance contrast or convert to black and white
- Explain photo-quality issues (blur, glare, lighting, contrast, resolution, framing) in plain language
- Save scans **locally in your browser** with history, delete-one, and delete-all

## What it will not do

- **No authenticity or acceptance checks.** Quality results describe the *photo* only. They do not verify that a document is genuine or valid, or that USCIS or any agency will accept it.
- **No uploads.** Images are processed and stored on your device only. There is no backend and there are no paid AI APIs.
- **Not yet:** OCR, accounts or cloud sync, or Pathfinder AI integration. These are future features.

## Privacy and test data

Only synthetic or non-sensitive sample documents are used in tests, demos, and public assets. Never commit real client documents to this repository.

## Documentation

| Document | Contents |
|---|---|
| [docs/project-requirements.md](docs/project-requirements.md) | Goals, functional and non-functional requirements, out of scope |
| [docs/architecture.md](docs/architecture.md) | Components, worker protocol, pipeline, storage, deployment |
| [docs/development-roadmap.md](docs/development-roadmap.md) | Phases, compatibility gates, open decisions |
| [docs/agent-team.md](docs/agent-team.md) | Atlas, Iris, Forge, Ledger, Sable, Sentinel roles and handoffs |
| [docs/agent-workflow.md](docs/agent-workflow.md) | Delegation, handoff, file-ownership and approval protocol |
| [docs/agent-setup.md](docs/agent-setup.md) | Claude Code subagent configuration (`.claude/agents/`), validation procedure and results |
| [presentation-mvp/README.md](presentation-mvp/README.md) | Standalone presentation MVP: working browser scanner (separate from Phase 4B) |
| [research/](research/README.md) | Sourced technical notes (OpenCV.js, workers/WASM, IndexedDB, capture, Netlify) |

## Planned stack

- OpenCV.js, a pinned, self-hosted, non-threaded build, running in a dedicated Web Worker
- IndexedDB for local scan storage
- Static hosting on Netlify (no COOP/COEP headers needed for the selected build)
- Vite + TypeScript
