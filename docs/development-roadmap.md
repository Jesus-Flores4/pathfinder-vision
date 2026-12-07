# Pathfinder Vision: Development Roadmap

**Status:** Draft · **Last updated:** 2026-12-07
Every phase ends with an approval gate from the project owner. Nothing is committed, pushed, or deployed without approval.

| Phase | Name | Lead | Exit criteria |
|---|---|---|---|
| 1 | Repository setup | Atlas | ✅ Repository cloned locally |
| 2 | Research and architecture | Atlas | Sourced research, requirements, architecture, roadmap, and agent-team docs approved |
| 3 | Technical spikes (compatibility gates) | Forge | All gates below pass, or the architecture is revised. **Status (2026-12-07):** G1–G6 pass on Chrome/Edge desktop; G7 and G9 partial; G8 and mobile/Safari/Firefox not run. See [results](../research/phase-3-compatibility-results.md) |
| 4 | Scaffold and worker foundation | Forge | Build tooling, worker plus OpenCV init, message protocol, error catalog |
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

## Decisions (project owner, 2026-12-07)

1. Tooling: **Vite + TypeScript**.
2. OpenCV version: **provisionally OpenCV.js 4.13.0** (prebuilt, single-file, non-threaded, self-hosted, loaded with `importScripts` in a dedicated classic worker), based on Phase 3 results (2026-12-07). Final once G1, G3, G6 and G7 are repeated on Safari (macOS/iOS), Firefox and Android Chrome, and G8 runs on a Netlify preview. 5.1.0 stays the evaluated alternative.
3. "Keep original photos": **off by default**.
4. PWA/offline: **deferred until after the final exam**.
5. Git workflow: **feature branches and pull requests**.
