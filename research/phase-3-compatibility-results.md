# Phase 3: Compatibility test results

**Executed:** 2026-12-07 · **Branch:** `test/opencv-worker-compatibility` · **Harness:** [`spikes/opencv-worker/`](../spikes/opencv-worker/README.md)
**Raw data:** [`spikes/opencv-worker/results/`](../spikes/opencv-worker/results/) (one JSON file per run, plus `summary.md`)

Every PASS below comes from a test that actually ran. Anything not run is marked **NOT RUN**.

## Test environment

| Item | Value |
|---|---|
| OS | Windows 11 Home (10.0.26300) |
| Node.js / npm | 26.13.0 / 11.20.0 |
| Packages (spike only, exact versions, lockfile committed) | vite 8.4.1, typescript 7.0.2, playwright-core 1.65.2 |
| Browsers (installed, driven headless via playwright-core) | Google Chrome 158.0.8127.108, Microsoft Edge 158.0.4370.61 |
| Serving modes | Vite dev server, and Vite production build served with `vite preview` |
| Matrix | 2 modes × 2 browsers × 2 OpenCV versions = **8 runs**, all completed |
| Test images | Synthetic only, generated in code (`src/synthetic.ts`): plain cards labelled "SYNTHETIC SAMPLE" with grey placeholder bars on a noise background |
| COOP/COEP | Not set. `crossOriginIsolated` was `false` in every run |

### OpenCV.js assets

| Version | Source (accessed 2026-12-07) | Bytes | SHA-256 |
|---|---|---|---|
| 4.13.0 | https://docs.opencv.org/4.13.0/opencv.js | 10,964,323 | `63366510248adf3a7eddf3e793dd825404efb7df3749f4d6f8557c7fa4ca8aa0` |
| 5.1.0 | https://docs.opencv.org/5.1.0/opencv.js | 15,855,937 | `efa9e76529df8bf21fd8256be99ee11add2c4ca60a76d76585d58c9cb8ea1f64` |

The GitHub release pages list no checksum asset, so the hashes were recorded on first download (trust on first use). A second run verified both files against the recorded hashes. `npm run fetch-opencv` re-downloads and re-verifies them.

---

## G1: OpenCV.js in a dedicated classic worker: **PASS** (Chromium desktop only)

- **Objective:** load a non-threaded opencv.js with `importScripts` inside a classic dedicated worker, and handle load failure and restart.
- **Procedure:**
  1. The page creates `new Worker(new URL('./worker.ts', import.meta.url))` (classic, no `type: 'module'`).
  2. The worker calls `importScripts('/vendor/opencv/<v>/opencv.js')` and unwraps the global `cv`.
  3. Then it checks `cv.Mat`, reads `getBuildInformation()`, and replies.
  4. Negative test: initialize from a URL that doesn't exist.
  5. Restart test: `terminate()`, then a new worker initializes again.
  6. Stale test: a reply whose request ID was already cancelled must be ignored.
- **Expected:** ready in every run. The bad URL produces a catchable error, not a hang. Restart works. The stale reply is dropped.
- **Actual:**
  - Ready in **8/8** runs. Global `cv` shape: **thenable object** without `cv.Mat` at first. Once settled, `cv.Mat` existed.
  - Build information reports `Parallel framework: none` for both versions, so neither build is threaded.
  - First init: 4.13.0 took 466–992 ms, 5.1.0 took 765–1616 ms. Restart: 4.13.0 took 456–536 ms, 5.1.0 took 676–789 ms.
  - Bad URL: `importScripts` threw **`NetworkError`**, which was caught and returned as an error reply (8/8).
  - Restart passed 8/8. Stale reply dropped 8/8.
- **Status:** **PASS** for Chrome 158 and Edge 158 on Windows, in both dev and production builds.
- **Findings and limitations:**
  - **Vite dev-mode pitfall (found and fixed):** the first attempt failed with `SyntaxError: Unexpected token 'export'`. A top-level `import type` in the worker made Vite's dev server send module syntax to a classic worker. The fix: the worker file has **no top-level `import`/`export`**, and pulls in types with inline `import('./protocol').X`. The production build (`worker.format: 'iife'`) produced a single IIFE with no top-level `import`/`export` (checked).
  - Unwrapping `cv`: wrap the settled value (`then(m => resolve({ m }))`) so the thenable module isn't re-adopted forever. Don't overwrite `onRuntimeInitialized`, because OpenCV's helpers hook it.
  - Don't name a top-level worker variable `cv`. In a classic script it would share the global scope with OpenCV's global `cv`.
  - **NOT RUN:** Safari (macOS/iOS), Firefox, Android Chrome. The worker approach is unproven there.

## G2: Embedded vs separate WebAssembly: **PASS** (both builds embed the WASM)

- **Objective:** find out whether each prebuilt opencv.js embeds its WASM or fetches a separate `.wasm`.
- **Procedure:**
  - Static: `scripts/inspect-opencv.mjs` finds the largest base64 `data:application/octet-stream` URI and checks the decoded magic bytes.
  - Runtime: the worker wraps `WebAssembly.instantiate`/`instantiateStreaming` to record which is called. Playwright records network responses.
- **Expected:** a consistent answer from the static and runtime evidence.
- **Actual:**
  - Static: 4.13.0 embeds about **8.05 MB** of WASM (magic `00 61 73 6d`). 5.1.0 embeds about **11.7 MB**. No `"*.wasm"` filename appears in either file. `SharedArrayBuffer` appears 0 times, and pthread markers appear 0 times.
  - Runtime: only `instantiate(ArrayBuffer)` was called. **0 `.wasm` requests** in all 8 runs. `opencv.js` was served as `text/javascript` by both the Vite dev server and `vite preview`.
  - The UMD wrapper's worker branch is `else if (typeof importScripts === 'function') { root.cv = factory(); }`. That is the corrected form; issue #20064 reported `factory` without the call.
- **Status:** **PASS**.
- **Consequence:** no `application/wasm` MIME configuration is needed on Netlify for these builds. The trade-off: base64 adds about 33% to the download, and the WASM can't be compiled while it streams.

## G3: Pixel transfer between UI and worker: **PASS** (Chromium desktop)

- **Objective:** confirm both planned paths deliver exact pixels and that the sender's copy is released.
- **Procedure:** render a 1280×960 synthetic image and compute an FNV-1a checksum on the main thread.
  - (a) Transfer an `ImageBitmap`. The worker draws it to `OffscreenCanvas` 2D, calls `getImageData`, then `cv.matFromImageData`.
  - (b) Transfer an RGBA `ArrayBuffer`.
  - Both: the worker checksums its input and returns the warped result as a transferred `ArrayBuffer`. The main thread checks the size and checksum.
- **Expected:** checksums match, the sender's object is detached after transfer, and the returned buffer is intact.
- **Actual:** in 8/8 runs, both paths:
  - The input checksum matched (`84989176`).
  - The sender was detached (`ImageBitmap` width/height went to 0, and `ArrayBuffer.byteLength` went to 0).
  - The returned buffer size was `width × height × 4` with a matching checksum.
  - `OffscreenCanvas` and `createImageBitmap` exist in the worker.
- **Status:** **PASS**.
- **Limitation:** the images tested are opaque sRGB canvas output. Uploads with colour profiles or EXIF orientation weren't tested. **NOT RUN** on Safari or Firefox.

## G4: Pipeline API and 4.13.0 vs 5.1.0 comparison: **PASS**

- **Objective:** confirm the functions the pipeline needs exist and behave the same in both builds.
- **Procedure:**
  - Check `typeof` on 29 functions and constants: Mat, MatVector, matFromImageData, matFromArray, cvtColor, GaussianBlur, Canny, findContours, contourArea, arcLength, approxPolyDP, isContourConvex, getPerspectiveTransform, warpPerspective, CLAHE, equalizeHist, adaptiveThreshold, Laplacian, meanStdDev, minAreaRect, and the needed constants.
  - Run the full pipeline (detect, warp, CLAHE, adaptive threshold, quality) on 5 synthetic cases.
  - Pass criteria:
    - Corner error ≤ 6 px.
    - Aspect-ratio error ≤ 3% for the 3 rotated cases (ID-1, TD3, US letter ratios).
    - The no-document image is rejected.
- **Actual:**
  - **No function missing** in either build. `meanStdDev` is available, which was an open question.
  - Max corner error **2.11 px**. Max aspect error **0.16%**. The no-document case was correctly rejected. Same results in all 8 runs.
  - **4.13.0 vs 5.1.0:** corners **identical** (0.00 px difference) and warped sizes identical. Warped pixels are **not bit-identical**, but quality numbers agree closely (Laplacian variance 300.8 vs 300.1 on the ID case). Per-image processing time was similar (about 57–96 ms each).
- **Status:** **PASS** for both versions.
- **Limitations:**
  - The synthetic cases are clean, high-contrast cards. Real photos (clutter, low contrast, shadows, a document touching the frame edge) will be harder. Parameter tuning belongs to Phase 5, still with synthetic or non-sensitive images.
  - The "perspective" case measures aspect only roughly (by design).

## G5: Memory stability: **PASS** (method has known sensitivity limits)

- **Methodology:**
  1. **Heap size:** the worker captures the `WebAssembly.Memory` by wrapping `WebAssembly.instantiate`, and records `memory.buffer.byteLength` every 10 jobs.
  2. **Allocation-address probe:** after every 10 jobs, allocate a 1×1 `cv.Mat`, record `mat.data.byteOffset`, and free it. With no leak, freed memory is reused and the address stays the same.
  3. **Positive control:** a second run of 50 jobs deliberately leaks one full-size Mat (`src.clone()`, about 4.9 MB) per job. This shows whether the method can detect a leak at all.
  4. Workload: **200** full pipeline jobs (detect, warp, CLAHE, threshold, quality) on a 1280×960 synthetic image, with every Mat/MatVector freed in `finally`.
- **Expected:** heap size and probe address flat across the 200 jobs, with 0 failures, and the control shows growth.
- **Actual (8/8 runs):** heap **128 MiB → 128 MiB**, probe address **unchanged** (Δ 0 bytes; for example 7,087,808 for 4.13.0), **0 failures**. 200 jobs took about 11.5–12.4 s (4.13.0) and 13.8–14.6 s (5.1.0). The leak control grew the heap **128 → 256 MiB** within 30 jobs.
- **Status:** **PASS**.
- **Limitations:**
  - The WASM heap only grows, and in coarse steps, so the heap-size signal can't see leaks smaller than the free headroom. In the leak control the probe address did *not* rise steadily, so the probe is supporting evidence only.
  - Not measured: JS-heap growth (no cross-origin isolation, so `measureUserAgentSpecificMemory` is unavailable), memory on phones, and long sessions with live camera frames.
  - Both builds start with a **128 MiB** WASM heap, which matters on memory-limited iOS devices. That needs testing.

## G6: IndexedDB Blob storage, delete one, delete all: **PASS** (Chromium desktop)

- **Procedure:**
  1. Database with `scans` and `images` stores (`scanId` index).
  2. Save 2 scans, each with a PNG and a JPEG Blob, in one readwrite transaction.
  3. Read back and compare bytes.
  4. Delete one scan and its images in one transaction.
  5. `clear()` both stores.
  6. `deleteDatabase`.
  7. Call `persisted()`, `persist()`, and `estimate()`.
- **Actual (8/8):**
  - Blobs came back as `Blob` with the right MIME type and **byte-identical** content.
  - After delete-one: 1 scan and 2 images left. After delete-all: 0 and 0.
  - `persist()` returned **`false`** in headless automation, and `estimate()` reported a quota of 10 GiB with usage 0.
- **Status:** **PASS** for Chrome and Edge.
- **Limitations:**
  - **NOT RUN** on iOS Safari, which is where the roadmap flagged the risk. Not tested: QuotaExceededError, upgrade blocked by another tab, private mode.
  - The `persist()` result in a headless profile doesn't predict real user profiles.

## G7: Upload format decoding: **PARTIAL**

- **Procedure:**
  - Encode a synthetic image with `OffscreenCanvas.convertToBlob` as PNG, JPEG, WebP, and AVIF. Record which type was actually produced.
  - Decode each with `createImageBitmap` on the main thread **and** in the worker.
  - Also try invalid inputs: a truncated PNG, random bytes labelled `image/jpeg`, and a text file.
- **Actual (8/8):**
  - **PNG, JPEG, WebP** encoded and decoded on the main thread and in the worker.
  - **AVIF:** Chromium's canvas encoder fell back to PNG, so AVIF *decoding* was **not tested** (no synthetic AVIF sample).
  - All three invalid inputs were rejected on both threads with `InvalidStateError: The source image could not be decoded.`
  - **HEIC: NOT RUN.** No synthetic HEIC sample can be made with the approved tooling.
- **Status:** **PASS** for PNG, JPEG, WebP and for rejecting invalid input. **NOT RUN** for AVIF and HEIC. HEIC matters because iPhone cameras often save in it. It needs a non-sensitive HEIC sample tested on real devices.

## G8: Netlify preview: **NOT RUN**

Netlify deployment was explicitly deferred. Still open: HTTPS, worker init on the deployed site, camera permission, and response headers. Thanks to G2, a `.wasm` MIME check is no longer needed for these builds. We still need to confirm `opencv.js` is served as JavaScript, because `importScripts` throws `NetworkError` for a non-JS MIME type (MDN).

## G9: Preset document dimensions: **PARTIAL** (research)

All sources accessed 2026-12-07. The ICAO PDFs were downloaded and their text extracted locally with Python's standard library.

| Preset | Dimensions | Source | Status |
|---|---|---|---|
| Passport data page (TD3) | **125.00 mm wide × 88.00 mm high** ("125.00 mm (4.921 in) wide by 88.00 mm (3.465 in) high"). Figure tolerance ±0.75 mm | ICAO Doc 9303 Part 4, 8th ed. 2021, §2.2 "MRP Data Page Nominal Dimensions", https://icao.int/sites/default/files/publications/DocSeries/9303_p4_cons_en.pdf | **Confirmed** |
| ID card (TD1 / ID-1) | **85.6 mm × 53.98 mm**, figure labels "85.6 +/- 0.75" and "53.98 +/- 0.75" | ICAO Doc 9303 Part 5, 8th ed. 2021, https://icao.int/sites/default/files/publications/DocSeries/9303_p5_cons_en.pdf | **Confirmed** (from figure labels; the body-text paragraph didn't extract cleanly) |
| US letter (forms and copies) | **8½ × 11 in**: "All forms and supporting documents submitted must be single-sided, standard 8½ x 11-inch letter-size pages." | USCIS, Tips for Filing Forms by Mail, https://www.uscis.gov/forms/filing-guidance/tips-for-filing-forms-by-mail | **Confirmed** |
| A4 (ISO 216) | 210 × 297 mm (not confirmed) | iso.org returned HTTP 403 | **Unverified** |
| Birth, marriage, naturalization certificates | No single standard size found | n/a | Use the corner-geometry aspect ratio (the default). No preset |

Search results mention ICAO work toward a 9th edition of Doc 9303 Part 5 (an October 2025 technical report). Whether it has been published is **unverified**. The 8th edition figures above are what we use.

---

## Overall gate status

| Gate | Result | Scope actually tested |
|---|---|---|
| G1 | PASS | Chrome 158 and Edge 158 (Windows), dev and build |
| G2 | PASS | Both builds, static and runtime |
| G3 | PASS | Chrome and Edge |
| G4 | PASS | Chrome and Edge, both versions |
| G5 | PASS | Chrome and Edge, 200 jobs, with positive control |
| G6 | PASS | Chrome and Edge |
| G7 | PARTIAL | PNG, JPEG, WebP, invalid input. AVIF and HEIC not run |
| G8 | NOT RUN | Deferred by project owner |
| G9 | PARTIAL | TD3, TD1, US letter confirmed. A4 unverified |

## Recommendation

**OpenCV.js version: 4.13.0 for now**, with a decision checkpoint after mobile/Safari testing.

| Factor | 4.13.0 | 5.1.0 |
|---|---|---|
| Download (single file) | 10.5 MiB | 15.1 MiB (+45%) |
| First init (desktop) | 466–992 ms | 765–1616 ms |
| 200-job memory run | 11.5–12.4 s | 13.8–14.6 s |
| API coverage for our pipeline | Complete | Complete |
| Pipeline results | Same corners and sizes | Same corners and sizes |
| Maturity | Current docs target (`4.x` → 4.13.0) | New major release, published 2026-11-06 |

For this pipeline, 5.1.0 gave no functional benefit and cost more to download, initialize, and process. That matters most on phones, which this test didn't cover.

**Worker-loading strategy (confirmed on Chromium desktop):**
1. A self-hosted, pinned, **single-file, non-threaded** `opencv.js` at a versioned path (`/vendor/opencv/4.13.0/opencv.js`), checked against the recorded SHA-256.
2. A **classic dedicated worker** created with `new Worker(new URL('./worker.ts', import.meta.url))`, with Vite `worker.format: 'iife'`. The worker source has **no top-level `import`/`export`**.
3. `importScripts(absoluteUrl)` inside `try`. `NetworkError` maps to a user-facing "processing unavailable, retry" message.
4. Unwrap the thenable `cv` with the wrapped-settle pattern. Don't overwrite `onRuntimeInitialized`. Use a timeout.
5. Input as `ImageBitmap` (transferred), drawn via `OffscreenCanvas` 2D, then `cv.matFromImageData`. Keep the `ArrayBuffer` path as a tested fallback.
6. Every Mat freed in `finally`. Request IDs with fail-fast on worker `error`. `terminate()` and re-init for a hard cancel (about 0.5 s on desktop).
7. **No COOP/COEP**, and no `.wasm` MIME configuration needed.

## Unresolved compatibility issues

1. **Safari (macOS/iOS), Firefox, Android Chrome: NOT RUN.** G1, G3, G6, and G7 must be repeated on real devices before the strategy and version are final.
2. **HEIC (and AVIF) decoding** is untested and needs non-sensitive samples on real devices.
3. **Mobile memory:** a 128 MiB starting heap plus the base64 WASM in JS (about 8 MB decoded for 4.13.0) could be too much for older iPhones. Memory behaviour during live camera frames hasn't been measured.
4. **G8 (Netlify):** HTTPS, the `opencv.js` content type, worker init, and camera access on the deployed site are all unverified.
5. **G5 sensitivity:** the method misses small leaks below the heap headroom. Production code should keep `finally` cleanup plus a periodic check of the probe address in long sessions.
6. **Real-photo detection quality:** the synthetic cards are easy. Tuning and fallback-to-manual behaviour need harder synthetic or non-sensitive test images in Phase 5.
7. **A4 dimensions** are unverified, and the publication status of the ICAO 9th edition is unknown.
