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
npm test                  # verify-opencv, unit tests, 8 browser runs, summary; exits nonzero on any failure
```

`npm test` runs, in order:
1. `pretest`: `verify-opencv` checks both files against the recorded SHA-256. It never downloads.
2. `test:unit`: Node's built-in test runner on `tests/unit/`. This includes negative tests for checksum mismatches, failed gates and the summarizer's exit code. No browser, no network.
3. `tests/run.mjs`: 8 runs, `{dev, build} x {chrome, msedge} x {4.13.0, 5.1.0}`, written to `results/*.json`. Exits 1 if a run doesn't finish, fails to initialize or hits a harness error.
4. `scripts/summarize.mjs`: writes `results/summary.md` and exits 1 unless every run passes every required automated check (`scripts/lib/gates.mjs`).

`npm run build` also runs `verify-opencv` first (`prebuild`).

Run only part of the matrix with `node tests/run.mjs dev chrome 4.13.0`, then `npm run summarize`. Note that the summary covers every run file in `results/`. For a manual check, run `npm run dev` and open `http://localhost:5173/?v=4.13.0`.

OpenCV.js binaries are **not** committed (`.gitignore`). `fetch-opencv` downloads a missing file to a temporary `*.partial` file and moves it into `public/vendor/` only after its SHA-256 and size match. On a mismatch, nothing is written. A file that is already present is verified, not downloaded again.

## Files

| Path | Purpose |
|---|---|
| `src/worker.ts` | Classic dedicated worker: `importScripts` OpenCV, pipeline, memory test, decode test |
| `src/main.ts` | Harness: request-ID client (soft and hard cancel), runs G1 and G3–G7, publishes `window.__results` |
| `src/synthetic.ts` | Synthetic document images with known corners |
| `src/protocol.ts` | Message types, checksum |
| `tests/run.mjs` | playwright-core runner using the installed Chrome/Edge |
| `tests/unit/` | Node unit tests: asset verification and pass/fail logic, including negative tests |
| `tests/fixtures/passing-run.json` | A real passing run (copied from `results/build-chrome-4.13.0.json`), used by the gate tests |
| `scripts/fetch-opencv.mjs` | Download (temp file, verify, then move) and verify OpenCV.js |
| `scripts/verify-opencv.mjs` | Verify only, never download (`prebuild`, `pretest`) |
| `scripts/lib/assets.mjs` | Hashing, verification and verified-download helpers |
| `scripts/lib/gates.mjs` | Per-run pass/fail checks (no check passes without evidence) |
| `scripts/inspect-opencv.mjs` | Embedded vs separate WASM inspection |
| `scripts/summarize.mjs` | Pass/fail summary from the raw results. Exits 1 on any failure |
| `results/` | Raw JSON per run, plus summaries |
