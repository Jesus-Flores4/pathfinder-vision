# Pathfinder Vision: presentation notes

## Before you present (5 minutes)

1. Run `cd presentation-mvp`, then `npm run build && npm run preview`, and open **http://localhost:4180** in Chrome. The production build is the version that was tested. `npm run dev` on port 5180 also works.
2. Wait for the green **"OpenCV.js 4.13.0 ready · Web Worker"** badge at the top right. It takes about 0.5–1 s.
   On the live site, also run one text extraction before presenting (Document Scanner → Sample A → Scan document → Extract text). The first run downloads the OCR engine and language data; after that they come from the browser cache.
3. Close other tabs. Set browser zoom to 100%, or 90% on a 1366×768 projector.
4. Keep `public/demo/demo-a-clean.jpg` and `demo-b-challenging.jpg` somewhere you can drag them from, in case you want to show drag-and-drop.

## Part 1: scanner demo (about 2½ minutes)

Open the **Document Scanner** tab first.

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

## Part 2: immigration application demo (about 4 minutes)

| Time | Do | Say |
|---|---|---|
| 0:00 | **Home** tab | "Pathfinder Vision turns phone photos of documents into clean scans, reads their text on the device, and helps organize the details a form asks for." |
| 0:20 | **Immigration Applications** | "Family-based immigration forms ask for details that are spread across supporting documents: birth certificates, marriage certificates, passports. Typing them by hand is slow and error-prone. This is a preparation prototype, not legal advice, and it never submits anything to USCIS." |
| 0:40 | Choose **Form I-130** | "The user picks the application. We show example supporting documents. They are illustrative, not a complete checklist; real requirements depend on the case. The official blank PDF is here, checked as an unmodified copy." |
| 1:00 | Whose document: **Beneficiary**, type: **Birth certificate**, **Choose a photo** (or **Sample A** from the scanner) | "The photo opens in the scanner we just saw: edge detection, perspective correction, enhancement." |
| 1:20 | **Scan document**, then **Extract text**, language **English + Spanish** | "OCR runs on the straightened scan with Tesseract in a Web Worker. Spanish matters for documents such as Mexican birth records. The text never leaves this computer." |
| 1:50 | Point to **Candidate fields**, click **Add to application** | "We look for known labels, in English and Spanish, and take the value next to or below them. These are candidates, not facts." |
| 2:10 | **Verify information**: correct one value, **Confirm** a few | "OCR makes mistakes, and names and dates matter. Nothing is used until a person checks it against the document and confirms it. Missing fields stay missing; we don't invent values." |
| 2:40 | (If two documents were added) point to **Documents disagree** | "When two documents disagree, for example two different birth dates, we show both and let the person decide. Differences in accents or capital letters are normal and are not flagged." |
| 3:00 | **Prepare draft** | "Each confirmed value is listed next to the item on the official form where it belongs, for example Part 4, Item 8 for the beneficiary's date of birth, with the date converted to mm/dd/yyyy. It can be printed or downloaded. It is clearly marked as not an official form." |
| 3:30 | Close | "What remains future work: filling the official PDF directly, more document types and fields, passport machine-readable zones, and testing on phones and Safari." |

**If OCR is slow or fails live:** the status line shows the stage and any error, and **Extract text again** retries. You can also type the values in the review table by hand; the draft works the same way.

**Implemented vs. planned (say this plainly if asked):**

- Implemented: scanning, English and Spanish OCR, label-based field extraction, human review with confirmation, cross-document conflict warnings, I-130 and I-485 checklists, item references for the mapped fields, printable and text draft, official blank PDFs.
- Not implemented: filling the official PDFs, submission to USCIS (never planned), eligibility decisions (never planned), saving or accounts, the synthetic five-person test package (the Test Documents tab is ready for it but no package is installed).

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
- **Privacy:** there is no server. The image goes from the file, to a canvas, to the worker, and back to a canvas. OCR reads that canvas in a second worker. Nothing is uploaded, and nothing is stored: reloading the tab clears everything.
- **OCR:** Tesseract's LSTM engine compiled to WebAssembly (tesseract.js 7.0.0), with the English and Spanish `best_int` models, all served by this site. Field extraction groups recognized words into rows and columns by their positions, finds known labels, and takes the value beside or below each label.
- **Limitations:** detection can fail with low contrast, glare, occlusion, a page cut off at the image edge, or a busy background. The manual mode covers those cases. The app was tested on desktop Chrome and Edge. OCR works best on clean printed text; handwriting, stamps and glare reduce accuracy. It is not a verification tool.
- **What's next (the full Pathfinder Vision roadmap):** camera capture, quality scoring, local history in IndexedDB, and offline hosting. None of it is in this MVP. For the intake prototype: filling the official PDFs, more document types and form fields, and passport MRZ reading.
