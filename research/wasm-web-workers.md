# WebAssembly and Web Workers research

All sources accessed **2026-12-07**. The full URLs are in [README.md](README.md).

## 1. Dedicated workers (MDN, "Using Web Workers" and the "Worker() constructor")

- *"a dedicated worker is only accessible from the script that first spawned it."*
- Messages are sent with `postMessage()` and received in `onmessage`. *"The data is copied rather than shared."*
- `terminate()`: *"The worker thread is killed immediately."*
- When a runtime error happens in the worker, the `error` event (an `ErrorEvent` with `message`, `filename`, `lineno`) fires on the Worker object.
- `messageerror` fires *"when it receives a message that can't be deserialized"* (MDN, messageerror event).
- `Worker(url, { type })`: `type` is `"classic"` or `"module"`, and *"The default is classic."* Module workers use `import`, are fetched using CORS, and must be served as `text/javascript`. Classic workers use `importScripts()`.

## 2. importScripts (MDN)

- It *"synchronously imports one or more scripts into the scope of a classic worker"*.
- *"the method cannot be used in module workers"*. Calling it there throws `TypeError`.
- It throws `NetworkError` if the script is not served with a JavaScript MIME type.

## 3. Transferables (MDN)

- The transferable types include `ArrayBuffer`, `ImageBitmap`, `OffscreenCanvas`, `VideoFrame`, and `MessagePort`. MDN says the list *"may not be exhaustive"*.
- Typed arrays are *"serializable, but not transferable"*, but their underlying `ArrayBuffer` can be transferred.
- *"Following a transfer, the original object is no longer usable."*
- **Design:** transfer `ImageBitmap` objects or `ArrayBuffer`s to and from the worker to avoid copying them. The sender must not touch a buffer after sending it.

## 4. OpenCV.js inside a dedicated worker

| Finding | Status | Source |
|---|---|---|
| No official worker sample was found. `samples/js` on `4.x` returned 404 | Confirmed (not found) | github.com/opencv/opencv |
| build_js.py contains no `MODULARIZE`, `EXPORT_NAME` or `ENVIRONMENT` flags, and the word "worker" does not appear | Confirmed | build_js.py |
| #20064: the reporter found the UMD wrapper's worker branch assigned `root.cv = factory` instead of `factory()`. The issue is closed (milestone 3.4.16), and the maintainer pointed to PR #15371 and `make_umd.py` | Confirmed (issue text) | Issue #20064 |
| #25790 (open since 2024-06-20): a `--threads` build fails in a worker (`importScripts()`, then `await cv` gives a MIME type error). It works with threads disabled and works on a normal page | Confirmed (issue text) | Issue #25790 |
| #27805 (closed as a duplicate): the 4.12.0 `opencv.js` can't be used from a `{type: "module"}` worker. `importScripts` isn't allowed there, and `import` fails on CORS and because `this` is undefined | Confirmed (issue text) | Issue #27805 |
| A **non-threaded** build loaded with `importScripts` in a **classic** dedicated worker works on current browsers | **Tested 2026-12-07: works on Chrome 158 and Edge 158 (Windows)** for 4.13.0 and 5.1.0. Safari, Firefox and mobile not run | [phase-3-compatibility-results.md](phase-3-compatibility-results.md) |

**Selected approach (still to be confirmed by the spike):**

1. Use a **classic** dedicated worker (`new Worker(url)`), not a module worker, because of #27805.
2. Self-host the **same-origin, non-threaded** `opencv.js`, because of #25790. Load it with `importScripts`.
3. Unwrap `cv` with the tutorial's Promise check, and wait for the runtime before announcing that the worker is ready.
4. Build Mats with `cv.matFromImageData`. Get `ImageData` inside the worker from a transferred `ImageBitmap` via an `OffscreenCanvas` 2D context. If that fails, send an `ArrayBuffer` of RGBA pixels from the main thread instead.

**Spike acceptance criteria:** the worker reports ready, then runs grayscale, Canny, findContours, and warpPerspective on a synthetic image. It must do this in the latest Chrome, Edge, Firefox, and Safari (desktop), plus Android Chrome and iOS Safari, with no unfreed Mats. Record the results in this file.

Unverified sub-points for the spike:
- MDN's OffscreenCanvas page says it is available in workers, but it doesn't name the `'2d'` context explicitly; it links to `OffscreenCanvasRenderingContext2D`.
- MDN's createImageBitmap page lists `WorkerGlobalScope.createImageBitmap()` as a related page but doesn't state worker support in the text we read.

## 5. WASM delivery and MIME type

- MDN (instantiateStreaming): *"If the response has an incorrect MIME type (instead of application/wasm), the promise rejects with a TypeError."* and *".wasm files should be returned with an application/wasm MIME type by the server."*
- With a single-file build there is no separate `.wasm` request (see [opencv-js.md §9](opencv-js.md#9-build-options-if-we-build-our-own)).
- With a separate `.wasm` file, we must confirm the hosting serves `application/wasm`. See [netlify.md](netlify.md).

## 6. Threads, SharedArrayBuffer, COOP/COEP

- SharedArrayBuffer requires that *"your document must be in a secure context and cross-origin isolated."* (MDN)
- Cross-origin isolation needs `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (or `credentialless`). You can check it with `crossOriginIsolated`. (MDN, crossOriginIsolated)
- Emscripten pthreads: *"Pthreads code will not work in deployed environment unless these headers are correctly set."* That same page also says pthreads *"will currently only work in the Firefox Nightly channel"*, which looks outdated.
- web.dev (last updated 2022-06-21): these headers *"block loading of resources or iframes which haven't opted into being loaded by cross-origin documents"*. Every resource then needs CORP or CORS.
- **Decision:** the selected approach is non-threaded, so **COOP/COEP will not be enabled**. That matches requirement 8. Revisit only if a threaded build is adopted later, and #25790 currently blocks threaded builds in workers.

## 7. Request IDs, stale results, cancellation (design based on the facts above)

- Every request carries a unique `requestId`, and every reply echoes it. The main thread keeps a map of pending requests, each with a timeout.
- **Stale results:** live preview frames use "latest wins". The main thread sends at most one frame at a time and ignores replies whose `requestId` is no longer current.
- **Cancellation:** a worker runs synchronous WASM calls, so it can't be interrupted mid-call. *Soft cancel* marks the request stale and drops its result. *Hard cancel* (for a stuck job or a timeout) calls `terminate()`, which *"kills"* the thread immediately, rejects every pending request, and starts a fresh worker. Restarting means loading OpenCV again, which costs time.
- **Errors:** handle `error`, `messageerror`, and initialization failure or timeout. Each surfaces as a typed error with a user-facing message and a retry option.
