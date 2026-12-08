# Pathfinder Vision: Development Roadmap

**Status:** Draft · **Last updated:** 2026-12-07
Every phase ends with an approval gate from the project owner. Nothing is committed, pushed, or deployed without approval.

| Phase | Name | Lead | Exit criteria |
|---|---|---|---|
| 1 | Repository setup | Atlas | ✅ Repository cloned locally |
| 2 | Research and architecture | Atlas | Sourced research, requirements, architecture, roadmap, and agent-team docs approved |
| 3 | Technical spikes (compatibility gates) | Forge | All gates below pass, or the architecture is revised. **Status (2026-12-07):** G1–G6 pass on Chrome/Edge desktop; G7 and G9 partial; G8 and mobile/Safari/Firefox not run. See [results](../research/phase-3-compatibility-results.md) |
| 4A | Agent setup (prerequisite to 4B) | Atlas | Six Claude Code project subagents defined, discovered and invoked read-only, with results recorded. Delegation, handoff and approval protocol documented. See [agent-setup.md](agent-setup.md). No production code |
| 4B | Scaffold and worker foundation (the original Phase 4) | Forge | Build tooling, worker plus OpenCV init, message protocol, error catalog. Must meet P4-1 to P4-11 below |
| 5 | Detection, correction, manual corners | Iris + Sable | Auto detect, corner editor, aspect-aware warp on the synthetic set |
| 6 | Quality and enhancement | Iris | Explainable quality report, enhancement options, thresholds calibrated |
| 7 | Storage and history | Ledger + Sable | Save, history, delete one/all, storage explainer, quota handling |
| 8 | Hardening and QA | Sentinel | Cross-browser matrix, memory checks, accessibility, error-path tests |
| 9 | Deployment | Forge + Atlas | Netlify preview verified, then production after approval |
| Future | OCR, backend, Pathfinder AI | n/a | Separate planning |

## Phase 3: Technical spikes (throwaway code on a spike branch, nothing merged)

| Gate | Question | Pass criteria |
|---|---|---|
| G1 | Does a **non-threaded** opencv.js (4.13.0, and 5.1.0) load with `importScripts` in a **classic dedicated worker**? | `ready` posted on the latest Chrome, Edge, Firefox, Safari, Android Chrome, and iOS Safari |
| G2 | Is the prebuilt opencv.js single-file (WASM embedded), or does it need a separate `.wasm`? | File inspected and the network panel shows the requests made |
| G3 | Can the worker get `ImageData` from an `ImageBitmap` via an `OffscreenCanvas` 2D context? | Works on all targets, or the `ArrayBuffer` fallback is chosen |
| G4 | Do the pipeline functions used (cvtColor, GaussianBlur, Canny, findContours, approxPolyDP, getPerspectiveTransform, warpPerspective, CLAHE, Laplacian) exist and behave the same in the chosen build? | Synthetic image processed end to end |
| G5 | Is memory stable? | 200 repeated jobs with no steady growth in WASM heap size |
| G6 | Do Blobs round-trip in IndexedDB on all targets? | Write, read, and delete verified, including on iOS Safari |
| G7 | Which upload formats decode (JPEG, PNG, WebP, HEIC)? | Documented support matrix, with a clear message for unsupported formats |
| G8 | Netlify preview: HTTPS, worker init, WASM MIME type (if needed), camera access | `curl -I` and device checks recorded |
| G9 | Preset dimensions for passport page, ID card, letter/certificate | Cited from official standards |

Spike results go into the matching `research/*.md` file with dates.

## Phase 4 requirements carried from the Phase 3 review (PR #1)

The Phase 3 harness is reference code only. Phase 4B (the original Phase 4) builds a fresh worker foundation and must meet these requirements, which came out of the PR #1 code review. IDs match the review findings. The P4 IDs are unchanged by the split into 4A and 4B. Owners: Forge for P4-1 to P4-10, Ledger for P4-11, and Sentinel reviews all of them.

| ID | Requirement | Why |
|---|---|---|
| P4-1 (M3) | OpenCV init has a worker-side timeout, and reports runtime aborts as a typed init error. | In the harness, the thenable settle has no failure path: an abort during init leaves the worker waiting until the page-level timeout. |
| P4-2 (M4) | The worker queues requests until init completes. A second `init` is a no-op that returns the existing state. Unknown message types get an error reply. | The harness rejects requests sent during init, re-runs `importScripts` on a second init, and never answers unknown types. |
| P4-3 (M5) | Every `Mat`/`MatVector` is created inside the `try` whose `finally` frees it, or is registered with a scope helper that frees all of them. Add a test that forces an exception mid-pipeline and checks memory afterwards. | In the harness, Mats created before `try` leak if a later step throws. G5 never exercised the error path. |
| P4-4 (M8) | Test the `ImageBitmap` transfer path with transparency, wide-gamut/colour-profiled images and EXIF orientation. Set `createImageBitmap` options (`imageOrientation`, `premultiplyAlpha`, `colorSpaceConversion`) explicitly. | G3's byte-exact result covers only opaque, sRGB, canvas-made images. |
| P4-5 (H2) | Hard cancel (`terminate()`) and soft cancel both settle every affected pending request with a typed `Cancelled` error. | Fixed in the harness. Carry the tested behaviour into the production client. |
| P4-6 (L1) | Close a transferred `ImageBitmap` on every path, including errors. | The harness closes it only on success. |
| P4-7 (L2) | A `messageerror` fails pending requests, like `error`. | The harness only logs it. |
| P4-8 (L8) | The worker loads only an allowlisted, versioned same-origin OpenCV URL. Production sets a CSP with `worker-src`/`script-src` limited to self. | The harness worker will `importScripts` any URL it is sent. |
| P4-9 (M7) | The production build verifies the OpenCV.js SHA-256 before bundling (as the spike's `prebuild` now does). | Keeps the served file identical to the recorded one. |
| P4-10 (L7) | Lint (ESLint) and type-check all code, including scripts and config. CI runs unit tests and fails on a nonzero exit. | The harness has `eslint-disable` comments with no ESLint installed, and unchecked `.mjs` scripts. |
| P4-11 (L4) | Storage tests check that the records which should survive a delete are still intact, not only the counts. Cover `QuotaExceededError`, transaction abort rollback, blocked upgrade and private mode (FR-6). | G6 compared counts only and tested no error paths. |

## Decisions (project owner, 2026-12-07)

1. Tooling: **Vite + TypeScript**.
2. OpenCV version: **provisionally OpenCV.js 4.13.0** (prebuilt, single-file, non-threaded, self-hosted, loaded with `importScripts` in a dedicated classic worker), based on Phase 3 results (2026-12-07). Final once G1, G3, G6 and G7 are repeated on Safari (macOS/iOS), Firefox and Android Chrome, and G8 runs on a Netlify preview. 5.1.0 stays the evaluated alternative.
3. "Keep original photos": **off by default**.
4. PWA/offline: **deferred until after the final exam**.
5. Git workflow: **feature branches and pull requests**.
