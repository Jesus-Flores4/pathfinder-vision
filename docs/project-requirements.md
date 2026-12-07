# Pathfinder Vision: Project Requirements

**Status:** Draft, Phase 2 (research and architecture) · **Last updated:** 2026-12-07

## 1. Purpose

Pathfinder Vision is a browser-based document scanner for immigration paperwork, planned as a future module of Pathfinder AI. It turns a phone photo or uploaded image of a document into a clean, flat, well-framed scan, and explains any photo-quality problems in plain language.

## 2. Users

- **Primary:** people preparing immigration paperwork who need clear digital copies of documents such as passports, IDs, and certificates.
- **Secondary:** advisors or volunteers helping them. Later, Pathfinder AI as a consumer of processed scans.

## 3. Scope principles

| Principle | Requirement |
|---|---|
| Browser only | Runs fully client-side as a static web app |
| No paid inference | No paid AI/vision APIs. All processing runs locally with OpenCV.js (WebAssembly) |
| Private by default | Images never leave the device. No backend in this phase |
| Honest claims | Quality checks are **photo-quality hints**. The app **never** claims a document is authentic, valid, or acceptable to USCIS or any other agency |
| Safe test data | Only synthetic or non-sensitive documents in tests, demos, screenshots, and public assets |

## 4. Functional requirements

### FR-1 Capture
- FR-1.1 Live camera capture via `getUserMedia`, preferring the rear camera.
- FR-1.2 Image file upload as a fallback, always available.
- FR-1.3 Validate uploads in code (type, decodability, size limit). The `accept` attribute is only a hint.

### FR-2 Document detection and correction
- FR-2.1 **Automatic** detection of the document boundary (four corners).
- FR-2.2 **Manual four-corner adjustment**, available always and shown automatically when detection fails or the user rejects it.
- FR-2.3 Perspective correction to a flat, top-down image.
- FR-2.4 **Preserve aspect ratio.** By default the output size comes from the measured corner geometry. Optional presets (passport page, ID card, certificate/letter) force a known ratio. The preset dimensions must be cited from official standards before they are built.
- FR-2.5 Support different document sizes and orientations (portrait and landscape).

### FR-3 Enhancement
- FR-3.1 Optional grayscale and contrast enhancement (for example CLAHE) and an optional black-and-white mode (adaptive threshold).
- FR-3.2 Enhancement never overwrites the original. The settings used are recorded.

### FR-4 Image-quality feedback
- FR-4.1 Measure sharpness, brightness, glare, contrast, resolution, and coverage.
- FR-4.2 **Explainable:** each result shows the measured value, the threshold, a pass/warn status, and a plain-language reason.
- FR-4.3 A visible disclaimer: *"These checks describe photo quality only. They do not verify authenticity or guarantee acceptance by any agency."*

### FR-5 Local storage and history
- FR-5.1 Save scans in IndexedDB on the device: the **processed image**, the **original image only if the user turns on "Keep original photos"** (off by default), a thumbnail, the quality report, the processing settings, the corners used, and the detection method (auto/manual).
- FR-5.2 A history view listing past scans.
- FR-5.3 **Delete one** scan, removing its metadata and all its images together.
- FR-5.4 **Delete all** scans, with confirmation.
- FR-5.5 A clear explanation of local storage limits: device-only, can be cleared by the browser or user, private mode, the Safari 7-day rule, and approximate usage/quota. Request persistent storage and report the result honestly.
- FR-5.6 Export or download a processed image.

### FR-6 Error handling
Every failure gives a specific message and a recovery path:

| Area | Cases |
|---|---|
| Camera | Permission denied, no camera, camera busy, constraints not met, insecure context, prompt ignored |
| Files | Unsupported type, corrupt or undecodable, too large |
| OpenCV.js | Script load failure, runtime initialization failure or timeout |
| Worker | `error`, `messageerror`, crash/unresponsive (timeout, then restart), stale results |
| IndexedDB | Open/upgrade blocked, `QuotaExceededError`, transaction abort, storage unavailable (for example some private modes) |

## 5. Non-functional requirements

- **NFR-1 Responsiveness:** image processing runs in a dedicated Web Worker. The UI thread never blocks on OpenCV.
- **NFR-2 Worker protocol:** every request has a `requestId`. Stale results are discarded. Cancellation is safe (see architecture §5).
- **NFR-3 Memory:** every OpenCV `Mat`/`MatVector` is freed. A long session must not grow memory without limit.
- **NFR-4 Compatibility:** current Chrome, Edge, Firefox, and Safari on desktop, plus Android Chrome and iOS Safari. Confirmed by the Phase 3 spike before implementation.
- **NFR-5 Security headers:** **no COOP/COEP** unless the chosen implementation needs cross-origin isolation (the current choice doesn't).
- **NFR-6 Accessibility:** keyboard-operable corner adjustment, sufficient contrast, screen-reader labels, and messages that don't rely on color alone.
- **NFR-7 Offline-tolerant:** after the first load, processing needs no network. Full offline/PWA support is a later option.

## 6. Out of scope (future)

- OCR or text extraction
- Backend, accounts, cloud sync, sharing
- Pathfinder AI integration
- Authenticity, fraud, or validity checks of any kind
- Paid inference APIs

## 7. Acceptance for this phase (Phase 2)

- Sourced research notes in `research/`, each with URLs and access dates
- Architecture, requirements, roadmap, and agent-team docs reviewed and approved by the project owner
- Open risks listed with an owner and a plan to resolve them
