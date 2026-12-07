# Pathfinder Vision: Architecture

**Status:** Draft, Phase 2 · **Last updated:** 2026-12-07
Evidence for each decision is in [`research/`](../research/README.md). Decisions marked **(gate)** must be confirmed by the Phase 3 spike before implementation.

## 1. Overview

```
┌──────────────────────── Main thread (UI) ─────────────────────────┐
│ Capture ── camera (getUserMedia) | file upload (validated)        │
│ Review  ── preview, auto corners, manual 4-corner editor          │
│ Results ── processed image, quality report + explanations         │
│ History ── list, delete one, delete all, storage explainer        │
│                                                                   │
│ VisionClient  (requestId map, timeouts, stale/cancel, restart)    │
│ StorageService (IndexedDB wrapper, persist(), estimate())         │
└──────────┬───────────────────────────────────────▲────────────────┘
           │ postMessage({type, requestId, ...})    │ {requestId, ok, result|error}
           │ transfer: ImageBitmap / ArrayBuffer    │ transfer: ArrayBuffer
           ▼                                        │
┌──────────────────── Vision Worker (classic, dedicated) ───────────┐
│ importScripts('/vendor/opencv/<version>/opencv.js')  (gate)       │
│ init: unwrap cv Promise → ready | init-failed                     │
│ detect:  gray → blur → Canny → findContours → approxPolyDP → quad │
│ warp:    getPerspectiveTransform → warpPerspective (aspect-aware) │
│ enhance: CLAHE | equalizeHist | adaptiveThreshold (optional)      │
│ quality: Laplacian variance, brightness, glare, contrast, size,   │
│          coverage → explainable report                            │
│ every Mat freed in finally{}                                      │
└───────────────────────────────────────────────────────────────────┘
           │
           ▼  (main thread writes the results)
┌──────────────────── IndexedDB "pathfinder-vision" v1 ─────────────┐
│ scans (metadata)   images (blobs: original/processed/thumbnail)   │
│ settings                                                          │
└───────────────────────────────────────────────────────────────────┘
Hosting: Netlify static site, HTTPS, no backend, no COOP/COEP.
```

## 2. Key decisions

| # | Decision | Why | Evidence |
|---|---|---|---|
| D1 | All processing in a **classic dedicated worker** | Keeps the UI responsive. Module workers can't load the current opencv.js (#27805) | wasm-web-workers §1, §4 |
| D2 | **Self-hosted, pinned, non-threaded** opencv.js (4.13.0 to start, 5.1.0 evaluated) **(gate)** | Threaded builds fail in workers (#25790) and would need COOP/COEP. Self-hosting avoids runtime dependence on docs.opencv.org | opencv-js §1, §9; wasm-web-workers §4, §6 |
| D3 | **No COOP/COEP** | Not needed without SharedArrayBuffer/threads. Turning them on would require CORP/CORS on every resource | wasm-web-workers §6 |
| D4 | Mats from `cv.matFromImageData`, no `imread`/`imshow` in the worker | Those helpers rely on the DOM | opencv-js §4 |
| D5 | Images move as **transferables** | Avoids copying large frames. The sender must not reuse a buffer after sending it | wasm-web-workers §3 |
| D6 | Auto detection **plus manual corners** | No auto method is reliable on every background or lighting condition | Requirement FR-2 |
| D7 | Output size **from corner geometry**, or from a **cited preset** | Keeps aspect ratio across passports, IDs, and certificates | opencv-js §6 |
| D8 | IndexedDB with metadata **separate** from blobs. All of one scan's writes and deletes happen in one transaction | Fast history list, no orphaned images | indexeddb §3, §5 |
| D9 | Quality = **explainable heuristics**, never authenticity | Honest claims requirement | opencv-js §8 |
| D10 | **Vite + TypeScript**, no UI framework at first (decided 2026-12-07) | Small static bundle, typed worker messages | Project owner decision |

## 3. Components

| Component | Thread | Responsibility |
|---|---|---|
| `CaptureController` | Main | Camera lifecycle (start/stop tracks), file input, validation, decoding to `ImageBitmap` |
| `CornerEditor` | Main | Shows the detected quad. Drag handles, keyboard nudging, reset to auto, confirm |
| `VisionClient` | Main | Typed wrapper around the worker: request IDs, timeouts, cancellation, restart, readiness state |
| `vision.worker` | Worker | Loads OpenCV and runs `detect`, `warp`, `enhance`, `quality` |
| `QualityReport` | Main | Renders measured value, threshold, status, and explanation, plus the disclaimer |
| `StorageService` | Main | IndexedDB open/upgrade, CRUD, delete one/all, `persist()`, `estimate()`, error mapping |
| `HistoryView` | Main | List, open, export, delete, storage explainer |
| `ErrorCatalog` | Shared | Maps every error code to a user message and a recovery action |

Planned code layout (to be created in Phase 4, not now):

```
src/
  app/            UI views and controllers
  vision/         VisionClient, message types, worker entry, pipeline steps
  storage/        StorageService, schema, migrations
  shared/         ErrorCatalog, types, constants
public/vendor/opencv/<version>/opencv.js
tests/fixtures/synthetic/   generated test documents only
```

## 4. Processing pipeline (worker)

1. **Input:** an `ImageBitmap`, drawn to an `OffscreenCanvas` to get `ImageData` **(gate)**. The fallback is an RGBA `ArrayBuffer` sent from the main thread. Then `cv.matFromImageData`.
2. **Downscale for detection** (for example a long edge of about 1000 px) to keep live frames fast. Corners are scaled back to full resolution.
3. **Detect:** `cvtColor` to gray, then `GaussianBlur`, then `Canny`, then `findContours` (`CHAIN_APPROX_SIMPLE`). Sort by `contourArea`, then `approxPolyDP(epsilon = k·arcLength)`, and keep the first **convex 4-point** result above a minimum area. Otherwise return `{ found: false }`.
4. **Order corners** as top-left, top-right, bottom-right, bottom-left.
5. **Warp** at full resolution: `getPerspectiveTransform` then `warpPerspective`. `dsize` is the larger of the top/bottom widths by the larger of the left/right heights, or a preset ratio.
6. **Enhance** (optional): CLAHE, equalizeHist, or adaptive threshold, using the recorded settings.
7. **Quality:** computed on the warped image (see §6).
8. **Output:** pixel buffers (transferred) plus corners, settings, and the quality report. The main thread encodes them to Blob (JPEG/PNG).
9. **Cleanup:** every Mat/MatVector is deleted in `finally`.

The parameters (kernel sizes, Canny thresholds, `k`, minimum area, quality thresholds) are **not sourced**. They are tuned on the synthetic set and recorded in code with their rationale.

## 5. Worker message protocol

```ts
// Main → Worker
type Request =
  | { type: 'init'; requestId: string }
  | { type: 'detect'; requestId: string; frame: ImageBitmap; live: boolean }
  | { type: 'process'; requestId: string; image: ImageBitmap; corners?: Quad;
      preset?: DocPreset; enhance: EnhanceSettings }
  | { type: 'cancel'; requestId: string };

// Worker → Main
type Response =
  | { type: 'ready'; opencvVersion: string }
  | { type: 'result'; requestId: string; ok: true; result: unknown }
  | { type: 'result'; requestId: string; ok: false; error: { code: ErrorCode; detail?: string } };
```

Rules:
- **Readiness:** no job is sent before `ready`. An init timeout produces `OPENCV_INIT_TIMEOUT`, and the user can retry.
- **Request IDs:** generated per request. Replies with unknown or stale IDs are **dropped**.
- **Live frames (latest wins):** at most one `detect` in flight. Newer frames replace older ones that haven't been sent yet.
- **Soft cancel:** mark the ID cancelled. The worker skips work that hasn't started, and the client discards any late result. A WASM call that is already running can't be interrupted.
- **Hard cancel / timeout:** `worker.terminate()`, reject all pending requests with `WORKER_RESTARTED`, spawn a new worker, run `init` again.
- **Failures:** `error` produces `WORKER_ERROR`, `messageerror` produces `WORKER_MESSAGE_ERROR`, and a crash detected by timeout produces a restart. After repeated init failures, show "Processing unavailable in this browser" with a link to the compatibility notes.

## 6. Quality report (explainable, non-authoritative)

```ts
type QualityCheck = {
  id: 'sharpness' | 'brightness' | 'glare' | 'contrast' | 'resolution' | 'coverage';
  value: number; threshold: number | [number, number];
  status: 'ok' | 'warn';
  explanation: string;   // e.g. "Edges look soft (sharpness 42, target ≥ 100). Hold steady and refocus."
};
```

The UI shows each check with its numbers and the fixed disclaimer. Wording never uses "valid", "authentic", "approved", "accepted", or "USCIS-ready".

## 7. Storage design

The schema is in [research/indexeddb.md §5](../research/indexeddb.md#5-proposed-schema-design).

- **Originals:** a "Keep original photos" setting, **off by default** (decided 2026-12-07). When it's off, only the processed image and thumbnail are saved, and corners can't be re-adjusted after saving. The setting explains this trade-off.
- **Writes:** one readwrite transaction across `scans` and `images`. On `QuotaExceededError`, the transaction aborts cleanly and the user is offered to delete old scans or save without the original.
- **Delete one:** one transaction deletes the scan record and its images (by the `scanId` index).
- **Delete all:** `clear()` on `scans` and `images` in one transaction, with a confirmation dialog.
- **Upgrades:** `onupgradeneeded` runs versioned migrations. On `versionchange` the old tab closes its connection. If the upgrade is blocked, ask the user to close other tabs.
- **Persistence:** call `navigator.storage.persist()` from the main thread (it isn't available in workers) after the first save, and show the result. `estimate()` is displayed as approximate.

## 8. Deployment

- A Netlify static site. `netlify.toml` sets `[build]` (command and publish directory).
- `opencv.js` is served from a **versioned path** so cache invalidation is explicit.
- If a separate `.wasm` file is used, set `Content-Type: application/wasm` explicitly and confirm it with `curl -I` on a Deploy Preview.
- **No COOP/COEP headers.** Add an SPA fallback only if client-side routing is introduced.
- Verify on the first Deploy Preview: HTTPS, camera access, worker init, WASM MIME type.

## 9. Future extension points (interfaces only, not built)

- **OCR:** an `ocr` message type on a separate worker, consuming processed images.
- **Backend/sync:** a `RemoteStore` behind `StorageService`, opt-in only.
- **Pathfinder AI:** export `{ processedBlob, metadata, qualityReport }` through a stable module API.
