# Phase 3 compatibility spike: OpenCV.js in a classic Web Worker

Throwaway proof-of-concept code. **Not production code, no UI, no scanner features.** Synthetic test images only.
Results: [`research/phase-3-compatibility-results.md`](../../research/phase-3-compatibility-results.md).

## Reproduce

Requires Node ≥ 22.12 and a local Google Chrome and/or Microsoft Edge. No browser downloads, nothing installed globally.

```sh
cd spikes/opencv-worker
npm ci                    # vite 8.4.1, typescript 7.0.2, playwright-core 1.65.2 (exact, from package-lock.json)
npm run fetch-opencv      # downloads opencv.js 4.13.0 + 5.1.0 from docs.opencv.org, verifies SHA-256 (opencv-assets.json)
npm run inspect-opencv    # G2 static inspection -> results/g2-static.json
npm run typecheck
npm test                  # 8 runs: {dev, build} x {chrome, msedge} x {4.13.0, 5.1.0} -> results/*.json
node scripts/summarize.mjs  # -> results/summary.md
```

Filters: `npm test -- dev chrome 4.13.0`. Manual check: `npm run dev`, then open `http://localhost:5173/?v=4.13.0`.

OpenCV.js binaries are **not** committed (`.gitignore`). The fetch script re-downloads them, and it fails if a file's SHA-256 doesn't match the recorded value.

## Files

| Path | Purpose |
|---|---|
| `src/worker.ts` | Classic dedicated worker: `importScripts` OpenCV, pipeline, memory test, decode test |
| `src/main.ts` | Harness: request-ID client, runs G1 and G3–G7, publishes `window.__results` |
| `src/synthetic.ts` | Synthetic document images with known corners |
| `src/protocol.ts` | Message types, checksum |
| `tests/run.mjs` | playwright-core runner using the installed Chrome/Edge |
| `scripts/fetch-opencv.mjs` | Download and verify OpenCV.js |
| `scripts/inspect-opencv.mjs` | Embedded vs separate WASM inspection |
| `scripts/summarize.mjs` | Pass/fail summary from the raw results |
| `results/` | Raw JSON per run, plus summaries |
