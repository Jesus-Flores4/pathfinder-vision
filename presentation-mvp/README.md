# Pathfinder Vision: presentation MVP

A browser-only document scanner, built as an emergency presentation MVP. It is separate from the full Pathfinder Vision roadmap and doesn't replace Phase 4B. Upload a photo of a document. The app finds the page, corrects the perspective, improves readability, and lets you download the result as a PNG. All processing happens locally with OpenCV.js 4.13.0 in a classic Web Worker. Images are never uploaded.

## Run it

Requirements: Node.js 22.18 or later, and desktop Chrome or Edge.

```bash
cd presentation-mvp
npm install            # vite 8.4.1 and typescript 7.0.2 (dev only), pinned in package-lock.json
npm run setup-opencv   # copies OpenCV.js 4.13.0 from the Phase 3 spike, or downloads it; verifies the SHA-256
npm run dev            # http://localhost:5180
```

To run the production build:

```bash
npm run build && npm run preview   # http://localhost:4180
```

### Deploy to Netlify

`netlify.toml` in this folder holds the build settings. When you create the site:

| Netlify setting | Value |
|---|---|
| Branch to deploy | the branch that contains `presentation-mvp/` (not `main`, which doesn't have it yet) |
| Base directory | `presentation-mvp` (required, so Netlify finds this folder's `netlify.toml` and `package.json`) |
| Build command | `npm run setup-opencv && npm run build` (from `netlify.toml`) |
| Publish directory | `dist`, relative to the base directory, so `presentation-mvp/dist` (from `netlify.toml`) |
| Node.js | 22 (`NODE_VERSION` in `netlify.toml`) |

During the build, OpenCV.js is downloaded from `docs.opencv.org` and checked against its SHA-256. If the download or the check fails, the build fails, and Netlify keeps the previous deploy live. At runtime the site loads OpenCV.js from its own origin and makes no external requests. No custom headers are needed: COOP/COEP and SPA redirects are deliberately left out.

OpenCV.js (about 11 MB) is not committed. `npm run setup-opencv` checks it against the hash in `opencv-asset.json`, and `dev` and `build` refuse to start if it is missing or the hash doesn't match.

## How it works

| Step | Where | What |
|---|---|---|
| Upload | UI thread | Accepts JPEG and PNG only, up to 30 MB. Decodes with `createImageBitmap(..., { imageOrientation: 'from-image' })`, so EXIF rotation is applied. Photos larger than 3000 px are scaled down once, keeping the aspect ratio. Files that can't be decoded are rejected with a message. |
| Detect | Worker | Works on a copy scaled to 1000 px: grayscale, Gaussian blur, then three edge and threshold strategies (Canny with median-based thresholds, fixed Canny 30/90, Otsu in both polarities). Then morphology, `findContours`, convex hull, and `approxPolyDP` at several epsilons until a convex quadrilateral appears. Candidates are checked for plausibility (area, corner angles of 45–135°, opposite sides, aspect ratio, not the whole frame) and scored. A `minAreaRect` fallback is marked low confidence. Corners are mapped back to full resolution. |
| Adjust | UI thread | An SVG overlay with four draggable handles (TL, TR, BR, BL), also movable with the arrow keys. The SVG uses the image's pixel size as its viewBox, so handle positions are always image-pixel coordinates. |
| Scan | Worker | `getPerspectiveTransform` and `warpPerspective`. The output aspect ratio comes from the corners using the Zhang–He rectangle method, which estimates the camera focal length. That keeps documents tilted away from the camera from looking squashed. The output is capped at 2400 px. |
| Enhance | Worker | Color; Grayscale (CLAHE); or High contrast (CLAHE, median blur, then an adaptive Gaussian threshold with a block size scaled to the page). |
| Download | UI thread | `canvas.toBlob('image/png')` on the processed result canvas. |

Messages carry request IDs and an image ID, so a late reply for an old image is ignored. Every request has a timeout. A worker that gets stuck is replaced, and the image is sent to the new worker again. Every OpenCV `Mat` is freed in a `finally` block.

## Tests

- `npm test`: 8 unit tests for the geometry. They cover corner ordering, convexity, and recovering the aspect ratio from simulated pinhole-camera projections. One test also checks that the worker's copy of the aspect code matches `geometry.ts`.
- `npm run typecheck`, `npm run build`.
- Browser workflow, run with Playwright and kept outside the repository: 26 checks, run against the dev server and the production build in Chrome and Edge. See the final report for results.

## Demo images

`public/demo/` contains two synthetic photos, rendered from `demo-src/synthetic-document.html` (`node demo-src/render-demos.mjs <path to playwright-core/index.mjs>`). Every name and number in them is invented, and each page is stamped "SAMPLE – NOT A REAL DOCUMENT". Don't add real documents.

## Limitations

- **Detection** can fail with low contrast between page and background, heavy glare, occlusion, a page cut off at the image edge, or a busy background. In those cases the app says so and opens manual corner mode. It never invents a result.
- **Aspect ratio:** the estimate assumes square pixels and a centred principal point. When the focal length can't be recovered, it assumes a typical phone lens.
- **Browsers:** tested on desktop Chrome and Edge only. Safari and mobile were not tested.
- **Scope:** no OCR, storage, history or accounts.
- **Not a verification tool:** the app improves how a photo looks. It doesn't verify, authenticate or approve any document.
