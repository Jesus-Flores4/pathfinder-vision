# OpenCV.js research

All sources accessed **2026-12-07**. The rendered pages on docs.opencv.org refused automated fetches (HTTP 403), so the content below comes from the tutorial source Markdown on the `opencv/opencv` `4.x` branch. The full URLs are in [README.md](README.md).

## 1. Versions and distribution

| Finding | Status | Source |
|---|---|---|
| `docs.opencv.org/4.x/...` redirects to `docs.opencv.org/4.13.0/...` | Confirmed (HTTP redirect seen) | docs.opencv.org |
| OpenCV 4.13.0 was published 2025-12-31. OpenCV 5.1.0 was published 2026-11-06 and is the latest release | Confirmed | GitHub Releases API, `opencv/opencv` |
| The 5.x branch still has the JS usage tutorial and `platforms/js/build_js.py` | Confirmed (both files return HTTP 200 on `5.x`) | raw.githubusercontent.com, `opencv/opencv/5.x` |
| You can get `opencv.js` from `opencv-{VERSION}-docs.zip` in each release, from `https://docs.opencv.org/{VERSION}/opencv.js`, or by building it yourself | Confirmed | js_usage.markdown |
| Release assets include `opencv-4.13.0-docs.zip` and `opencv-5.1.0-docs.zip`. Neither release has a standalone `opencv.js` asset | Confirmed | GitHub Releases API |
| Whether the prebuilt `opencv.js` in the docs zip is a single file with the WASM embedded | **Unverified**, check in the Phase 3 spike | n/a |
| Whether the 5.x JS API differs from 4.x for the functions listed below | **Unverified**, check in the Phase 3 spike | n/a |

**Recommendation:** pin one exact version and **self-host** it from our own origin. Don't load it from docs.opencv.org at runtime. Start the spike with **4.13.0**, which the docs currently point to, and evaluate **5.1.0** alongside it.

## 2. Loading and the `cv` object

From js_usage.markdown:

- Load it with `<script src="opencv.js">`, or asynchronously with `async` plus an `onload` callback.
- Quote: *"The promise-typed `cv` object should be unwrap with `await` operator."*
- The tutorial's pattern: `cv = (cv instanceof Promise) ? await cv : cv;`
- It also shows Emscripten's `Module.onRuntimeInitialized()` callback as a ready signal.
- **Inference:** our loader must handle both a Promise-typed `cv` and a plain object, because the tutorial code checks for both.

Loading inside a worker is covered in [wasm-web-workers.md](wasm-web-workers.md#4-opencvjs-inside-a-dedicated-worker).

## 3. Memory management (confirmed)

- js_usage.markdown: *"You have to call delete method of cv.Mat to free memory allocated in Emscripten's heap."* It links to Emscripten's Embind memory-management docs.
- js_basic_ops.markdown: *"Don't forget to delete cv.Mat, cv.MatVector and cnt(the Mat you get from MatVector) when you don't want to use them any more."*
- **Design rule:** every `cv.Mat`, `cv.MatVector`, and any Mat taken out of a MatVector must be deleted. Wrap each processing step in `try { … } finally { delete all }`.

## 4. Getting pixels in without the DOM

- `cv.matFromImageData(imgData)` and `cv.matFromArray(rows, cols, type, array)` exist (js_basic_ops.markdown).
- `cv.imread` and `cv.imshow` in helpers.js use `document.getElementById` and `HTMLImageElement`. helpers.js also checks for `OffscreenCanvas` inside imread.
- **Inference:** a worker should build Mats with `cv.matFromImageData` and return pixels as raw `ImageData`/buffers rather than relying on `imread`/`imshow`.

## 5. Document boundary detection

These are the documented functions and signatures (4.x tutorials):

| Step | Function | Source file |
|---|---|---|
| Grayscale | `cv.cvtColor(src, dst, code, dstCn = 0)` | js_colorspaces |
| Noise reduction | `cv.GaussianBlur(src, dst, ksize, sigmaX, sigmaY = 0, borderType)`, `cv.medianBlur(src, dst, ksize)`, `cv.bilateralFilter(src, dst, d, sigmaColor, sigmaSpace, borderType)` | js_filtering |
| Edges | `cv.Canny(image, edges, threshold1, threshold2, apertureSize = 3, L2gradient = false)` | js_canny |
| Contours | `cv.findContours(image, contours, hierarchy, mode, method, offset)` | js_contours_begin |
| Contour simplification | `cv.CHAIN_APPROX_SIMPLE` *"removes all redundant points and compresses the contour"* | js_contours_begin |
| Area and perimeter | `cv.contourArea(contour, oriented = false)`, `cv.arcLength(curve, closed)` | js_contour_features |
| Polygon fit | `cv.approxPolyDP(curve, approxCurve, epsilon, closed)`. *"epsilon … is the maximum distance between the original curve and its approximation."* | js_contour_features |
| Convexity | `cv.isContourConvex(cnt)`, `cv.convexHull(...)` | js_contour_features |
| Fallback box | `cv.minAreaRect(points)`, `cv.boundingRect(points)` | js_contour_features |

**Proposed approach (inference, combining the documented functions):** grayscale, then blur, then Canny, then `findContours`. Sort the contours by area. For each large one, run `approxPolyDP` with epsilon set to a fraction of `arcLength`, and accept the first result that is convex with 4 points. If none qualifies, return "not detected" so the UI opens manual corner placement. The parameters (blur kernel, Canny thresholds, epsilon fraction, minimum area) are **not** given by any source for documents. We will tune them on the synthetic test set.

## 6. Perspective correction

- `cv.getPerspectiveTransform(src, dst)` and `cv.warpPerspective(src, dst, M, dsize, flags = cv.INTER_LINEAR, borderMode = cv.BORDER_CONSTANT, borderValue)` (js_geometric_transformations).
- **Aspect ratio (inference / design):** the output size `dsize` is our choice. By default it comes from the measured corner distances: the larger of the top and bottom edge lengths for width, and the larger of the left and right edge lengths for height. That keeps the document's proportions as photographed, and it's an approximation under strong perspective. Optional **document-type presets** (ID card, passport page, letter-size certificate) can force a known ratio. Their official dimensions have **not yet been sourced** and must be cited (for example from ISO/IEC 7810 or ICAO Doc 9303) before the presets are built.

## 7. Enhancement

- `cv.equalizeHist(src, dst)` (js_histogram_equalization).
- `cv.CLAHE(clipLimit = 40, tileGridSize = new cv.Size(8, 8))` (js_histogram_equalization).
- `cv.threshold(src, dst, thresh, maxval, type)` and `cv.adaptiveThreshold(src, dst, maxValue, adaptiveMethod, thresholdType, blockSize, C)` (js_thresholding).
- **Design:** enhancement is optional and non-destructive. The settings used are recorded with each scan, and the original is kept when the user allows it.

## 8. Blur and image-quality signals

- `cv.Laplacian(src, dst, ddepth, ksize = 1, scale = 1, delta = 0, borderType)` and `cv.Sobel(...)` are documented (js_gradients).
- **Variance of the Laplacian** is a common sharpness heuristic. The OpenCV tutorials we read **do not** describe it as a blur metric. We'll present it as a heuristic and calibrate it ourselves. No thresholds come from a source.
- Per-pixel access is documented (`mat.data`, `mat.ucharPtr`, js_basic_ops), so we can compute mean, standard deviation, and the share of near-saturated pixels directly.
- We didn't find `cv.meanStdDev` in the tutorials we read. Whether it's available in the prebuilt build is **unverified**.

**Planned quality signals.** Every signal reports its measured value, its threshold, and a plain-language reason.

| Signal | Measure | Plain-language explanation |
|---|---|---|
| Sharpness | Variance of the Laplacian on grayscale | "Edges look soft; the photo may be blurry." |
| Brightness | Mean gray level | "Image looks too dark/too bright." |
| Glare | Share of pixels near maximum brightness | "Bright spots may hide text." |
| Contrast | Standard deviation of gray levels | "Low contrast between text and background." |
| Resolution | Output pixel dimensions | "Output is small; details may be lost." |
| Coverage | Document area divided by frame area | "Document fills only part of the photo." |

These are **photo-quality hints only**. They are not checks of authenticity, validity, or whether USCIS or any agency would accept the document.

## 9. Build options (if we build our own)

From js_setup.markdown and build_js.py:

- The default build is WebAssembly. Adding `--disable_single_file` *"will reduce total size by writing the WebAssembly code to a dedicated `.wasm` file which the generated JavaScript file will automatically load."* Without that flag, build_js.py adds `-s SINGLE_FILE=1`, which embeds the WASM in the JS file.
- `--threads` adds `-s USE_PTHREADS=1 -s PTHREAD_POOL_SIZE=4`. The tutorial says you need to *"enable the `WebAssembly threads support` feature first with your browser"*.
- `--simd` adds `-msimd128`. The tutorial calls it *"experimental"*.
- `--build_loader` produces `loader.js`, which picks the asm, wasm, simd, threads, or threadsSimd build. loader.js uses `document.createElement('script')`. **Inference:** it won't work inside a worker as written.
- The tutorial names Emscripten 6.0.9 in its example steps and says to add `-DCMAKE_CXX_STANDARD=17` for Emscripten 4.0.20 or later.

**Recommendation:** use a **non-threaded** build, either single-file or with a separate `.wasm` file. That avoids SharedArrayBuffer and therefore COOP/COEP (see [wasm-web-workers.md](wasm-web-workers.md)).
