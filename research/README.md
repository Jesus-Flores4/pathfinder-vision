# Research notes

Technical research for Pathfinder Vision (Phase 2). These notes back the decisions in [`docs/architecture.md`](../docs/architecture.md).

## How these notes are written

- Every finding cites a source URL and the date it was accessed.
- **Confirmed** means the cited source states it directly.
- **Inference** means our reading of what confirmed facts imply. It is labeled as such.
- **Unverified / open question** means no source we could access confirms it. These go to the Phase 3 spikes (see [`docs/development-roadmap.md`](../docs/development-roadmap.md)).
- Nothing here is filled in from memory.

## Notes

| File | Topic |
|---|---|
| [opencv-js.md](opencv-js.md) | OpenCV.js loading, document detection, perspective correction, enhancement, quality signals |
| [wasm-web-workers.md](wasm-web-workers.md) | Workers, transferables, WASM delivery, OpenCV.js in a worker, threads and cross-origin isolation |
| [indexeddb.md](indexeddb.md) | Schema, transactions, deletion, quotas, eviction, persistence |
| [capture-and-input.md](capture-and-input.md) | Camera (`getUserMedia`) errors, file input, image decoding and orientation |
| [netlify.md](netlify.md) | Static deploy, `netlify.toml`, headers, SPA fallback, caching, previews |
| [phase-3-compatibility-results.md](phase-3-compatibility-results.md) | Phase 3 test results (G1–G9) and the OpenCV.js version and loading recommendation |

## Access notes

- **All sources accessed 2026-12-07.**
- **docs.opencv.org** returned HTTP 403 to automated fetches. `docs.opencv.org/4.x/...` redirects to `docs.opencv.org/4.13.0/...`. The OpenCV.js tutorials on that site are generated from Markdown files in the official `opencv/opencv` repository, under `doc/js_tutorials/` on the `4.x` branch. We read those source files instead, and each note cites both the rendered URL and the source file.
- **npmjs.com** returned HTTP 403, so nothing about the third-party `@techstark/opencv-js` package is verified.
- Some long pages (MDN "Using IndexedDB", Netlify config and caching pages) were partly read through a summary of the page. Findings that came only from that part are marked *(summary)*.

## Master source list (accessed 2026-12-07)

### OpenCV
- Usage tutorial: https://docs.opencv.org/4.x/d0/d84/tutorial_js_usage.html, read from source https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_setup/js_usage/js_usage.markdown
- Build tutorial: https://docs.opencv.org/4.x/d4/da1/tutorial_js_setup.html, read from source https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_setup/js_setup/js_setup.markdown
- Core operations: https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_core/js_basic_ops/js_basic_ops.markdown
- Color spaces: https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_imgproc/js_colorspaces/js_colorspaces.markdown
- Smoothing and filtering: https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_imgproc/js_filtering/js_filtering.markdown
- Canny edges: https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_imgproc/js_canny/js_canny.markdown
- Contours, getting started: https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_imgproc/js_contours/js_contours_begin/js_contours_begin.markdown
- Contour features: https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_imgproc/js_contours/js_contour_features/js_contour_features.markdown
- Geometric transformations: https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_imgproc/js_geometric_transformations/js_geometric_transformations.markdown
- Histogram equalization and CLAHE: https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_imgproc/js_histograms/js_histogram_equalization/js_histogram_equalization.markdown
- Image gradients (Laplacian): https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_imgproc/js_gradients/js_gradients.markdown
- Thresholding: https://github.com/opencv/opencv/blob/4.x/doc/js_tutorials/js_imgproc/js_thresholding/js_thresholding.markdown
- Build script: https://github.com/opencv/opencv/blob/4.x/platforms/js/build_js.py
- Loader: https://github.com/opencv/opencv/blob/4.x/modules/js/src/loader.js
- Helpers: https://github.com/opencv/opencv/blob/4.x/modules/js/src/helpers.js
- Releases: https://github.com/opencv/opencv/releases (4.13.0 published 2025-12-31; 5.1.0 published 2026-11-06, the latest release)
- Issue #20064, "Problem with OpenCV.js when load with web worker": https://github.com/opencv/opencv/issues/20064
- Issue #25790, "OpenCV.js does not work from a web worker if WASM threads are enabled": https://github.com/opencv/opencv/issues/25790
- Issue #27805, "OpenCV.js is impossible to use in web workers created with {type: "module"}": https://github.com/opencv/opencv/issues/27805
- Emscripten Embind memory management (linked from the usage tutorial): https://emscripten.org/docs/porting/connecting_cpp_and_javascript/embind.html#memory-management (link recorded, page not read)

### Web platform (MDN, web.dev, Emscripten)
- Using Web Workers: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers
- Worker() constructor: https://developer.mozilla.org/en-US/docs/Web/API/Worker/Worker
- Transferable objects: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects
- importScripts(): https://developer.mozilla.org/en-US/docs/Web/API/WorkerGlobalScope/importScripts
- messageerror event: https://developer.mozilla.org/en-US/docs/Web/API/Worker/messageerror_event
- WebAssembly.instantiateStreaming(): https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static
- SharedArrayBuffer: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer
- crossOriginIsolated: https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated
- OffscreenCanvas: https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas
- createImageBitmap(): https://developer.mozilla.org/en-US/docs/Web/API/Window/createImageBitmap
- Emscripten pthreads: https://emscripten.org/docs/porting/pthreads.html
- web.dev, COOP and COEP: https://web.dev/articles/coop-coep
- Using IndexedDB: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB
- Storage quotas and eviction criteria: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- StorageManager.persist(): https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist
- StorageManager.estimate(): https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/estimate
- IDBObjectStore.delete(): https://developer.mozilla.org/en-US/docs/Web/API/IDBObjectStore/delete
- IDBObjectStore.clear(): https://developer.mozilla.org/en-US/docs/Web/API/IDBObjectStore/clear
- IDBFactory.deleteDatabase(): https://developer.mozilla.org/en-US/docs/Web/API/IDBFactory/deleteDatabase
- web.dev, Storage for the web: https://web.dev/articles/storage-for-the-web
- getUserMedia(): https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
- `<input type="file">`: https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input/file

### Netlify
- Custom headers: https://docs.netlify.com/routing/headers/
- File-based configuration: https://docs.netlify.com/configure-builds/file-based-configuration/
- Rewrites and proxies: https://docs.netlify.com/routing/redirects/rewrites-proxies/
- Caching overview: https://docs.netlify.com/platform/caching/
- Deploy overview: https://docs.netlify.com/site-deploys/overview/
