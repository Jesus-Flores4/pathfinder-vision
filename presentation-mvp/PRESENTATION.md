# Pathfinder Vision: presentation notes

## Before you present (5 minutes)

1. Run `cd presentation-mvp`, then `npm run build && npm run preview`, and open **http://localhost:4180** in Chrome. The production build is the version that was tested. `npm run dev` on port 5180 also works.
2. Wait for the green **"OpenCV.js 4.13.0 ready · Web Worker"** badge at the top right. It takes about 0.5–1 s.
3. Close other tabs. Set browser zoom to 100%, or 90% on a 1366×768 projector.
4. Keep `public/demo/demo-a-clean.jpg` and `demo-b-challenging.jpg` somewhere you can drag them from, in case you want to show drag-and-drop.

## Live demo script (about 2½ minutes)

| Time | Do | Say |
|---|---|---|
| 0:00 | Show the empty app | "Document photos are often taken at an angle, with background clutter and uneven light. Pathfinder Vision turns that into a flat, readable scan, all inside the browser." |
| 0:15 | Click **Sample A · clean** | "This is a synthetic sample form. Nothing here is a real document." |
| 0:20 | Point to the green outline and the outline confidence | "OpenCV converts the photo to grayscale, blurs it, finds edges with Canny, traces contours and approximates them to polygons. It keeps the best convex four-sided shape, which is this outline." |
| 0:40 | Click **Scan document** | "From those four corners we compute a homography and warp the page flat with `warpPerspective`. The output keeps the page's real proportions: we estimate the camera's focal length from the corners, so a page tilted away from the camera doesn't come out squashed." |
| 1:00 | Click **Color**, **Grayscale**, **High contrast** | "Grayscale uses CLAHE, which is local contrast equalisation. High contrast uses an adaptive threshold, which gives a photocopy look and copes with shadows." |
| 1:20 | Click **Download PNG**, then open the file | "The download is the processed pixels, not the original photo." |
| 1:35 | Click **Sample B · challenging** | "This one is harder: a stronger angle, uneven lighting, clutter, and a pen crossing the page edge." Detection should succeed. |
| 1:50 | Drag one corner handle a little, then click **Scan document** | "If detection isn't perfect, or fails completely, you can place the four corners by hand. Coordinates are mapped to the image's own pixels, so this works at any zoom." |
| 2:10 | Point to the badge and the footer | "All of this runs in a Web Worker, so the interface never freezes, and the image never leaves this computer." |
| 2:20 | Close | "It improves how a document looks. It doesn't authenticate documents or decide anything about a case." |

**If automatic detection fails live:** say "this is exactly why there's a manual mode". The app has already placed four handles. Drag them onto the page corners and click **Scan document**.

## Technical talking points

- **Problem:** phone photos of documents have perspective distortion, background clutter, shadows and uneven lighting.
- **Pipeline:**
  1. Grayscale.
  2. Gaussian blur, to reduce noise.
  3. Canny edge detection, with thresholds based on the median brightness. Otsu thresholding is a second strategy.
  4. Morphological closing, to join broken edges.
  5. Contour detection.
  6. Convex hull and `approxPolyDP`, to reduce each contour to a polygon.
  7. Plausibility scoring: area, corner angles, opposite sides and aspect ratio.
  8. Corner ordering.
  9. Homography, with `getPerspectiveTransform` and `warpPerspective`.
  10. Enhancement: CLAHE, or an adaptive threshold.
- **True proportions:** a rectangle seen in perspective gives enough constraints to estimate the camera's focal length (Zhang & He, 2007, "Whiteboard scanning and image enhancement"). From that we recover the page's real width-to-height ratio. On the synthetic sample the output ratio is 1.296, against a true ratio of 1.294.
- **Architecture:** OpenCV.js is a WebAssembly build of OpenCV, about 11 MB. It runs in a classic dedicated Web Worker, so processing never blocks the UI thread. Every request has an ID, so a slow reply can't overwrite a newer image. A worker that hangs is replaced automatically, and every OpenCV matrix is freed explicitly, because WebAssembly memory isn't garbage-collected. These choices come from the Phase 3 compatibility spike.
- **Privacy:** there is no server. The image goes from the file, to a canvas, to the worker, and back to a canvas. Nothing is uploaded.
- **Limitations:** detection can fail with low contrast, glare, occlusion, a page cut off at the image edge, or a busy background. The manual mode covers those cases. The app was tested on desktop Chrome and Edge. It is not OCR and not a verification tool.
- **What's next (the full Pathfinder Vision roadmap):** camera capture, quality scoring, local history in IndexedDB, and offline hosting. None of it is in this MVP.
