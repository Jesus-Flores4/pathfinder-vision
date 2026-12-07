# Netlify research

All sources accessed **2026-12-07**. The full URLs are in [README.md](README.md). Parts of the configuration and caching pages were read through a summary *(summary)*.

## 1. Configuration (`netlify.toml`)

- The `[build]` table takes `base`, `command`, and `publish`.
- *"settings specified in `netlify.toml` override any corresponding settings in the Netlify UI."*
- `[[headers]]` takes `for = "/*"` plus a `[headers.values]` table. Headers can also go in a `_headers` file in the publish directory.
- *"Redirects and headers are GLOBAL for all builds"*, though they can be scoped per context using `_headers`/`_redirects` files.

## 2. Custom headers (Netlify, "Custom headers", last updated 2025-12-01)

- Path matching: `*` matches within a segment, and `:placeholder` matches a whole segment.
- Headers apply only to files Netlify serves itself, not to proxied content or functions.
- Some header names are typically ignored (Content-Encoding, Content-Length, Location, Set-Cookie, Server). **Content-Type is not on that list**, and the page doesn't discuss Content-Type overrides.

## 3. SPA fallback (Netlify, "Rewrites and proxies")

- `/*  /index.html  200` in `_redirects`, or the equivalent `[[redirects]]` block with `status = 200`, serves `index.html` for unknown paths.
- *"By default, you can't shadow a URL that actually exists within the site"*, so real files like `opencv.js` are still served.
- Only needed if the app uses client-side routing.

## 4. Caching (Netlify, "Caching overview")

- *"all new deploys invalidate the cache for the given deploy context by default."*
- Static assets are treated as fresh for up to one year, and shorter `max-age` values are ignored *(summary; the exact default header text was cut off and is unconfirmed)*.
- **Inference:** use content-hashed filenames, or a versioned path for `opencv.js`, so a version bump is always picked up.

## 5. Deploys

- Deploy Previews are built for pull requests by default, at `deploy-preview-N--site.netlify.app`. Branch deploys need to be set up.
- Deploys are atomic: *"No changes go live on your site's public URL before all changes have been uploaded."*
- HTTPS is required for the camera and `persist()`. The deploy overview page we read **didn't state** that sites are served over HTTPS, so that's **unverified from docs** and will be checked on the first preview.

## 6. WASM MIME type

- We found **no Netlify documentation** saying whether `.wasm` is served as `application/wasm`. A forum search wasn't possible with our tools.
- **Plan:**
  - With a single-file OpenCV build, this doesn't apply.
  - With a separate `.wasm` file, add `[[headers]] for = "/*.wasm"` with `Content-Type = "application/wasm"`. Then confirm the response header on a Deploy Preview with `curl -I`. Content-Type isn't on Netlify's ignored list, but whether overriding it works is unverified.

## 7. Headers we will NOT set

- **No COOP/COEP.** The selected non-threaded OpenCV build doesn't need cross-origin isolation (see [wasm-web-workers.md §6](wasm-web-workers.md#6-threads-sharedarraybuffer-coopcoep)).
- Candidate security headers (CSP, `Referrer-Policy`, `Permissions-Policy: camera=(self)`) go in an implementation-phase task. They need their own sourcing before we adopt them.
