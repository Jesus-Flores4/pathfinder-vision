# Capture and input research

All sources accessed **2026-12-07**. The full URLs are in [README.md](README.md).

## 1. Camera: `navigator.mediaDevices.getUserMedia()` (MDN)

- It is *"only available in secure contexts (HTTPS)"*. MDN counts `localhost` as secure. In an insecure context `navigator.mediaDevices` is `undefined`.
- The promise **may never settle** if the user ignores the prompt, so the UI needs a timeout or hint state.
- `facingMode: "environment"` is a preference ("ideal"). `{ exact: "environment" }` requires the rear camera and fails with `OverconstrainedError` if there isn't one.

| Error | Meaning (MDN) | Planned UI message / action |
|---|---|---|
| `NotAllowedError` | Insecure context, the user denied access, or Permissions Policy blocks it | Explain how to allow camera access, and offer file upload |
| `NotFoundError` | No device matches | "No camera found." Offer file upload |
| `NotReadableError` | Hardware, OS, or browser error, or the camera is in use elsewhere | "Camera is busy or unavailable." Retry or upload |
| `OverconstrainedError` | Constraints can't be met (`error.constraint`) | Retry with looser constraints |
| `AbortError` | Some other problem stopped the device being used | Generic retry |
| `SecurityError` | User media is disabled on the document | Explain it, and offer upload |
| `InvalidStateError` | The document is not fully active | Ask the user to reload |
| `TypeError` | Empty constraints or an insecure context | Developer error, logged |

## 2. File upload: `<input type="file">` (MDN)

- `accept` (for example `image/*`) *"doesn't validate the types of the selected files; it provides hints"*. **Design:** validate the file in code by checking its MIME type, then confirming it decodes, plus a size limit. Reject anything else with a clear message.
- `capture="environment"` hints that the outward-facing camera should be used, and the browser may ignore it.
- The input fires `change` and `cancel` events.

## 3. Decoding and orientation: `createImageBitmap()` (MDN)

- It accepts `Blob`, `ImageData`, `HTMLImageElement`, `HTMLVideoElement`, canvas elements, `OffscreenCanvas`, `VideoFrame`, and `ImageBitmap`.
- `imageOrientation`: `from-image` (the default) applies EXIF orientation. `none` ignores it.
- **Design:** decode uploads with `createImageBitmap(file)`. A decode failure becomes the "unsupported or corrupt image" error. Which formats decode (for example HEIC from iPhones) depends on the browser and is **unverified**, so the Phase 3 spike will test it.
