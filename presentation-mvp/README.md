# Pathfinder Vision: presentation MVP

A browser-only document scanner with on-device OCR and an immigration document preparation prototype, built for a presentation. It is separate from the full Pathfinder Vision roadmap and doesn't replace Phase 4B.

- **Document Scanner:** upload a photo of a document. The app finds the page, corrects the perspective, improves readability, and lets you download the result as a PNG. Processing uses OpenCV.js 4.13.0 in a classic Web Worker.
- **Text extraction (OCR):** reads the text of the scanned page with Tesseract (tesseract.js 7.0.0), in English or English + Spanish, in its own Web Worker.
- **Immigration Applications:** choose Form I-130 or Form I-485, see example supporting documents, add documents through the scanner and OCR, review and confirm the extracted details, and prepare a printable **Application Information Draft**. It lists each confirmed value next to the official form item where it belongs.
- **Test Documents:** browse a synthetic test-document package, when one is installed (see below).

Everything runs in the browser. Images, recognized text and entered details are never uploaded or stored; they live in the tab's memory until the tab is reloaded or closed, or the user clears them.

This is a prototype. It is not legal advice and not a USCIS service. It does not file or submit anything, decide eligibility, or verify that a document is genuine.

## Run it

Requirements: Node.js 22.18 or later, and desktop Chrome or Edge.

```bash
cd presentation-mvp
npm install            # pinned in package-lock.json: tesseract.js 7.0.0; dev only: vite 8.4.1, typescript 7.0.2, @tesseract.js-data/eng and /spa 1.0.0
npm run setup-opencv   # copies OpenCV.js 4.13.0 from the Phase 3 spike, or downloads it; verifies the SHA-256
npm run dev            # http://localhost:5180
```

To run the production build:

```bash
npm run build && npm run preview   # http://localhost:4180
```

`npm run dev` and `npm run build` first run `scripts/setup-ocr.mjs`, which copies the OCR engine and language data from `node_modules` into `public/vendor/tesseract/7.0.0/` (git-ignored). No network access is needed for that step.

### Deploy to Netlify

`netlify.toml` in this folder holds the build settings. When you create the site:

| Netlify setting | Value |
|---|---|
| Branch to deploy | the branch that contains `presentation-mvp/` (not `main`, which doesn't have it yet) |
| Base directory | `presentation-mvp` (required, so Netlify finds this folder's `netlify.toml` and `package.json`) |
| Build command | `npm run setup-opencv && npm run build` (from `netlify.toml`) |
| Publish directory | `dist`, relative to the base directory, so `presentation-mvp/dist` (from `netlify.toml`) |
| Node.js | 22 (`NODE_VERSION` in `netlify.toml`) |

During the build, OpenCV.js is downloaded from `docs.opencv.org` and checked against its SHA-256. If the download or the check fails, the build fails, and Netlify keeps the previous deploy live. The OCR assets come from the npm packages installed by Netlify (`prebuild` copies them). At runtime the site loads OpenCV.js, the OCR engine and its language data from its own origin and makes no other requests. No custom headers are needed: COOP/COEP and SPA redirects are deliberately left out.

OpenCV.js (about 11 MB) is not committed. `npm run setup-opencv` checks it against the hash in `opencv-asset.json`, and `dev` and `build` refuse to start if it is missing or the hash doesn't match.

**Everything in `public/` is published.** Only official blank forms and clearly synthetic sample files belong there, never real records.

## How the scanner works

| Step | Where | What |
|---|---|---|
| Upload | UI thread | Accepts JPEG and PNG only, up to 30 MB. Decodes with `createImageBitmap(..., { imageOrientation: 'from-image' })`, so EXIF rotation is applied. Photos larger than 3000 px are scaled down once, keeping the aspect ratio. Files that can't be decoded are rejected with a message. |
| Detect | Worker | Works on a copy scaled to 1000 px: grayscale, Gaussian blur, then three edge and threshold strategies (Canny with median-based thresholds, fixed Canny 30/90, Otsu in both polarities). Then morphology, `findContours`, convex hull, and `approxPolyDP` at several epsilons until a convex quadrilateral appears. Candidates are checked for plausibility (area, corner angles of 45–135°, opposite sides, aspect ratio, not the whole frame) and scored. A `minAreaRect` fallback is marked low confidence. Corners are mapped back to full resolution. |
| Adjust | UI thread | An SVG overlay with four draggable handles (TL, TR, BR, BL), also movable with the arrow keys. The SVG uses the image's pixel size as its viewBox, so handle positions are always image-pixel coordinates. |
| Scan | Worker | `getPerspectiveTransform` and `warpPerspective`. The output aspect ratio comes from the corners using the Zhang–He rectangle method, which estimates the camera focal length. That keeps documents tilted away from the camera from looking squashed. The output is capped at 2400 px. |
| Enhance | Worker | Color; Grayscale (CLAHE); or High contrast (CLAHE, median blur, then an adaptive Gaussian threshold with a block size scaled to the page). |
| Download | UI thread | `canvas.toBlob('image/png')` on the processed result canvas. |

Messages carry request IDs and an image ID, so a late reply for an old image is ignored. Every request has a timeout. A worker that gets stuck is replaced, and the image is sent to the new worker again. Every OpenCV `Mat` is freed in a `finally` block.

## OCR, review and the draft

The pipeline keeps four layers separate:

| Layer | File | What |
|---|---|---|
| OCR output | `src/ocr.ts` | tesseract.js reads the **scanned** canvas (the original photo is not changed). LSTM engine, `best_int` English and Spanish models, served from this site, no IndexedDB cache. The engine starts on first use; start-up and recognition each have a 120 s timeout, failures are shown with a retry button. |
| Candidate fields | `src/extract.ts` | Label-driven extraction from the word boxes: known English and Spanish labels (for example "Date of birth", "Fecha de nacimiento", "Primer apellido", "Padre") and the value on the same line, in the next cell, or directly below. A field whose label isn't found is reported missing; nothing is guessed. Fields: full name, given names, surnames, date of birth, place and country of birth, father's and mother's names, marriage date, spouse's name. |
| Reviewed data | `src/intake.ts` | Every value starts as "needs review", shows its source document and OCR confidence, and can be edited. Only values the user confirms reach the draft. If documents for the same person disagree (different dates, different names, a missing surname), both values are shown and the user chooses; differences only in accents, letter case or date format are not flagged. |
| Form mapping and draft | `src/forms.ts`, `src/intake.ts` | Each field maps to the item on the official form (for example I-130 Part 4, Item 8; I-485 Part 1, Item 3). The item numbers were read from the PDFs in `public/forms/`. The draft can be printed (or saved as PDF from the print dialog) or downloaded as text. |

### Official forms

`public/forms/i-130.pdf` (edition 04/01/24, 12 pages) and `public/forms/i-485.pdf` (edition 09/18/26, 24 pages) are unmodified copies of the official blank PDFs supplied by the project owner. Their SHA-256 hashes are recorded in `src/forms.ts`, and the app re-checks them in the browser before offering the link. Both PDFs contain AcroForm fields and an `/Encrypt` dictionary (USCIS editing restrictions). **The app does not fill or modify them**; filling would need a PDF library and testing against these exact files. If a PDF is missing, the app shows "Form PDF not yet installed" and the rest of the workflow still works. Check uscis.gov for the current edition before filing anything.

### Synthetic test documents

The Test Documents tab reads `public/test-documents/manifest.json`. No package is installed in this build; the tab says so and shows where to put one. To add one, copy only fictional, clearly marked files into `public/test-documents/` and describe them:

```json
{
  "synthetic": true,
  "notice": "All people and documents in this package are fictional.",
  "people": [
    {
      "id": "person-1",
      "name": "Fictional Name",
      "description": "optional",
      "documents": [
        { "title": "Birth certificate", "file": "person-1/birth-certificate.png", "docType": "birth-certificate" }
      ]
    }
  ]
}
```

`synthetic` must be `true`, or nothing is shown. `file` is relative to `test-documents/`. PNG and JPEG files open in the scanner; PDFs are offered as links. `docType` is optional: one of `birth-certificate`, `marriage-certificate`, `petitioner-status`, `relationship-evidence`, `passport-bio`, `entry-evidence`, `category-evidence`.

## Tests

- `npm test`: 20 unit tests. 8 cover the scanner geometry (corner ordering, convexity, aspect ratio from simulated pinhole projections, and that the worker's copy matches `geometry.ts`). 12 cover field extraction on synthetic layouts, date parsing, and the cross-document comparison rules.
- `npm run typecheck`, `npm run build`.
- Browser workflows, run with Playwright against the production build and kept outside the repository: a 31-check scanner regression suite and a 59-check intake suite (I-130 and I-485 workflow, OCR in English and Spanish, OCR failure and retry, review, conflicts, draft, missing-PDF and test-package variants, same-origin network check). Both were run in Chrome and Edge.

## Demo images

`public/demo/` contains two synthetic photos, rendered from `demo-src/synthetic-document.html` (`node demo-src/render-demos.mjs <path to playwright-core/index.mjs>`). Every name and number in them is invented, and each page is stamped "SAMPLE – NOT A REAL DOCUMENT". Don't add real documents.

## Limitations

- **Detection** can fail with low contrast between page and background, heavy glare, occlusion, a page cut off at the image edge, or a busy background. In those cases the app says so and opens manual corner mode. It never invents a result.
- **Aspect ratio:** the estimate assumes square pixels and a centred principal point. When the focal length can't be recovered, it assumes a typical phone lens.
- **OCR** is reliable on clean printed text and much weaker on handwriting, stamps, security backgrounds, low resolution or heavy glare. Field extraction only works for labelled layouts it knows; unknown layouts give the recognized text with few or no candidate fields. Passport machine-readable zones are not parsed.
- **Not fully offline:** the OCR engine and language data (about 4 MB for the engine plus 3 MB English, 2 MB Spanish) are downloaded from this website the first time text is extracted, then come from the browser's HTTP cache.
- **Forms:** the draft lists item references; it does not fill the official PDFs. Only the fields listed in `src/forms.ts` are mapped, a small subset of each form.
- **Memory only:** data stays in the tab's memory until reload, close, "Clear application data" or the scanner's Reset (which clears the recognized text). There is no saving or history.
- **Browsers:** tested on desktop Chrome and Edge only. Safari and mobile were not tested.
- **Not a verification or legal tool:** the app improves how a photo looks and reads its text. It doesn't verify, authenticate or approve any document, establish eligibility, give legal advice, or submit anything to USCIS.
