/// <reference lib="webworker" />
// Classic dedicated worker: loads OpenCV.js 4.13.0 with importScripts and does all image processing
// (document detection, perspective correction, enhancement) off the UI thread.
// No top-level import/export: in Vite dev mode that turns the file into a module, which a classic worker
// rejects (Phase 3 finding). Types come in through inline import() types instead.
type Req = import('./protocol').Req; type Res = import('./protocol').Res; type Quad = import('./protocol').Quad;
type Pt = import('./protocol').Pt; type DetectResult = import('./protocol').DetectResult;
type ScanResult = import('./protocol').ScanResult; type Enhancement = import('./protocol').Enhancement;

const ctx = self as unknown as DedicatedWorkerGlobalScope;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cv: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let source: { imageId: number; mat: any } | null = null;

const DETECT_MAX_SIDE = 1000;   // detection runs on a downscaled copy; corners are mapped back to full size
const OUTPUT_MAX_SIDE = 2400;  // cap on the corrected scan's longest side (memory)

class CodedError extends Error { constructor(public code: string, message: string) { super(message); } }

// ---------- initialisation (Phase 3 pattern) ----------
async function init(url: string) {
  const t0 = performance.now();
  try { importScripts(url); } catch { throw new CodedError('OPENCV_LOAD_FAILED', 'OpenCV.js could not be loaded. Run "npm run setup-opencv" and reload.'); }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let c = (ctx as any).cv;
  // Wrap the resolved module: an Emscripten module is itself thenable and would otherwise be re-adopted forever.
  const settle = (t: { then: (cb: (m: unknown) => void) => unknown }) => new Promise<{ m: unknown }>((res) => { t.then((m) => res({ m })); });
  if (typeof c === 'function' && !c.Mat) c = c();
  if (!c?.Mat && c && typeof c.then === 'function') c = (await settle(c)).m;
  for (let i = 0; !c?.Mat && i < 600; i++) await new Promise((r) => setTimeout(r, 50));
  if (!c?.Mat) throw new CodedError('OPENCV_INIT_FAILED', 'OpenCV.js loaded but did not initialise.');
  cv = c;
  const info: string = typeof cv.getBuildInformation === 'function' ? cv.getBuildInformation() : '';
  const version = (info.match(/General configuration for OpenCV ([^\s=]+)/)?.[1] ?? 'unknown').trim();
  return { version, ms: Math.round(performance.now() - t0) };
}

// ---------- geometry ----------
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
function orderCorners(pts: Pt[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4, cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  const byAngle = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  return bestRotation(byAngle);
}
/** Of the 4 cyclic rotations, the one closest to the bounding box's TL, TR, BR, BL corners. */
function bestRotation(cycle: Pt[]): Quad {
  const xs = cycle.map((p) => p.x), ys = cycle.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const box = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  let best = 0, bestCost = Infinity;
  for (let r = 0; r < 4; r++) {
    let cost = 0; for (let k = 0; k < 4; k++) cost += dist(cycle[(r + k) % 4], box[k]);
    if (cost < bestCost - 1e-9) { bestCost = cost; best = r; }
  }
  return [0, 1, 2, 3].map((k) => cycle[(best + k) % 4]) as Quad;
}
function quadArea(q: Quad) {
  let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a.x * b.y - b.x * a.y; } return Math.abs(s) / 2;
}
/** Interior angles in degrees. */
function angles(q: Quad) {
  return q.map((p, i) => {
    const a = q[(i + 3) % 4], b = q[(i + 1) % 4];
    const v1 = { x: a.x - p.x, y: a.y - p.y }, v2 = { x: b.x - p.x, y: b.y - p.y };
    const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1);
    return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  });
}

type Candidate = { quad: Quad; score: number; areaFraction: number; method: string; fallback: boolean };

/** Plausibility checks and a 0..1 score for a candidate quad in detection-image coordinates. */
function evaluate(quad: Quad, contourArea: number, w: number, h: number, method: string, fallback: boolean): Candidate | null {
  const area = quadArea(quad); const frame = w * h; const areaFraction = area / frame;
  if (areaFraction < 0.12 || areaFraction > 0.985) return null;              // too small, or the whole frame
  const ang = angles(quad);
  if (ang.some((a) => a < 45 || a > 135)) return null;                       // implausible corner geometry
  const sides = quad.map((p, i) => dist(p, quad[(i + 1) % 4]));
  if (Math.min(...sides) < 0.08 * Math.max(w, h)) return null;              // sliver
  const sideScore = Math.min(Math.min(sides[0], sides[2]) / Math.max(sides[0], sides[2]), Math.min(sides[1], sides[3]) / Math.max(sides[1], sides[3]));
  if (sideScore < 0.5) return null;                                          // opposite sides too different
  const aspect = Math.max(sides[0] + sides[2], sides[1] + sides[3]) / Math.min(sides[0] + sides[2], sides[1] + sides[3]);
  if (aspect > 4) return null;                                               // implausibly long and thin
  // Reject quads whose corners all sit on the frame border (usually the photo edge, not a document).
  const m = 0.01 * Math.max(w, h);
  const onBorder = quad.filter((p) => p.x <= m || p.y <= m || p.x >= w - 1 - m || p.y >= h - 1 - m).length;
  if (onBorder === 4) return null;
  const rectangularity = Math.min(1, contourArea / area);                     // how well the contour fills the quad
  const angleScore = 1 - ang.reduce((s, a) => s + Math.abs(90 - a), 0) / (4 * 50); // 1 = all right angles
  const sizeScore = Math.min(1, areaFraction / 0.35);
  const raw = 0.3 * rectangularity + 0.3 * angleScore + 0.2 * sideScore + 0.2 * sizeScore - (onBorder >= 2 ? 0.1 : 0);
  const score = Math.max(0, fallback ? raw * 0.6 : raw);
  return { quad, score, areaFraction, method, fallback };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function candidatesFromBinary(bin: any, w: number, h: number, method: string, out: Candidate[]) {
  const contours = new cv.MatVector(), hier = new cv.Mat();
  try {
    cv.findContours(bin, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    const list: { i: number; area: number }[] = [];
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      try { const a = cv.contourArea(c); if (a >= 0.1 * w * h) list.push({ i, area: a }); } finally { c.delete(); }
    }
    list.sort((a, b) => b.area - a.area);
    for (const { i, area } of list.slice(0, 8)) {
      const c = contours.get(i); const hull = new cv.Mat();
      try {
        cv.convexHull(c, hull, false, true);
        const peri = cv.arcLength(hull, true);
        let found = false;
        for (const eps of [0.015, 0.02, 0.03, 0.045, 0.06]) {
          const approx = new cv.Mat();
          try {
            cv.approxPolyDP(hull, approx, eps * peri, true);
            if (approx.rows === 4 && cv.isContourConvex(approx)) {
              const d = approx.data32S; const pts: Pt[] = [];
              for (let k = 0; k < 4; k++) pts.push({ x: d[2 * k], y: d[2 * k + 1] });
              const cand = evaluate(orderCorners(pts), area, w, h, method, false);
              if (cand) { out.push(cand); found = true; break; }
            }
          } finally { approx.delete(); }
        }
        if (!found) {
          // Fallback: minimum-area rectangle around the contour. Marked as a fallback (lower confidence).
          const rect = cv.minAreaRect(c);
          const pts = cv.RotatedRect.points(rect) as Pt[];
          const cand = evaluate(orderCorners(pts.map((p) => ({ x: p.x, y: p.y }))), area, w, h, `${method}+minAreaRect`, true);
          if (cand) out.push(cand);
        }
      } finally { hull.delete(); c.delete(); }
    }
  } finally { contours.delete(); hier.delete(); }
}

function median(gray: Uint8Array) {
  const hist = new Uint32Array(256); for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  let acc = 0; const half = gray.length / 2;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= half) return v; }
  return 127;
}

function detect(): DetectResult {
  const t0 = performance.now();
  if (!source) throw new CodedError('NO_IMAGE', 'No image loaded.');
  const src = source.mat;
  const scale = Math.min(1, DETECT_MAX_SIDE / Math.max(src.cols, src.rows));
  const small = new cv.Mat(), gray = new cv.Mat(), blur = new cv.Mat(), edges = new cv.Mat(), closed = new cv.Mat(), bin = new cv.Mat();
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
  const cands: Candidate[] = [];
  try {
    cv.resize(src, small, new cv.Size(Math.round(src.cols * scale), Math.round(src.rows * scale)), 0, 0, cv.INTER_AREA);
    const w = small.cols, h = small.rows;
    cv.cvtColor(small, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);
    // Strategy 1: Canny with thresholds from the median brightness, then close gaps in the edges.
    const med = median(blur.data);
    const lo = Math.max(10, 0.66 * med);
    cv.Canny(blur, edges, lo, Math.min(255, Math.max(lo + 30, 1.33 * med)));
    cv.morphologyEx(edges, closed, cv.MORPH_CLOSE, kernel, new cv.Point(-1, -1), 2);
    candidatesFromBinary(closed, w, h, 'canny-auto', cands);
    // Strategy 2: fixed, lower Canny thresholds (catches faint page edges), close and dilate.
    cv.Canny(blur, edges, 30, 90);
    cv.morphologyEx(edges, closed, cv.MORPH_CLOSE, kernel);
    cv.dilate(closed, closed, kernel, new cv.Point(-1, -1), 1);
    candidatesFromBinary(closed, w, h, 'canny-fixed', cands);
    // Strategy 3: Otsu threshold (bright page on a darker background), both polarities.
    cv.threshold(blur, bin, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    cv.morphologyEx(bin, closed, cv.MORPH_OPEN, kernel, new cv.Point(-1, -1), 2);
    candidatesFromBinary(closed, w, h, 'otsu', cands);
    cv.bitwise_not(closed, bin);
    candidatesFromBinary(bin, w, h, 'otsu-inverted', cands);
  } finally { [small, gray, blur, edges, closed, bin, kernel].forEach((m) => m.delete()); }

  const ms = Math.round(performance.now() - t0);
  if (!cands.length) return { found: false, reason: 'No document-shaped outline was found.', ms };
  // Prefer real quadrilaterals; among them, the best score, then the larger area.
  cands.sort((a, b) => Number(a.fallback) - Number(b.fallback) || b.score - a.score || b.areaFraction - a.areaFraction);
  const best = cands[0];
  if (best.score < 0.3) return { found: false, reason: 'Only weak document outlines were found.', ms };
  const W = source.mat.cols, H = source.mat.rows;
  const corners = best.quad.map((p) => ({ x: Math.min(Math.max(p.x / scale, 0), W - 1), y: Math.min(Math.max(p.y / scale, 0), H - 1) })) as Quad;
  const confidence = Math.round(best.score * 100) / 100;
  return { found: true, corners, confidence, lowConfidence: best.fallback || confidence < 0.5, method: best.method, areaFraction: Math.round(best.areaFraction * 1000) / 1000, ms };
}

// ---------- perspective correction and enhancement ----------
// Copied from geometry.ts (the classic worker can't import it); tests/geometry.test.mjs covers that copy.
/**
 * True width/height ratio of the rectangle seen through a perspective quad (Zhang & He, "Whiteboard scanning and
 * image enhancement", 2007). Estimates the camera focal length from the quad, assuming square pixels and the
 * principal point at the image centre, then measures both page directions in camera space.
 * If the focal length can't be recovered (one pair of edges is parallel in the photo, or the estimate is
 * implausible), a typical phone-camera focal length is assumed: 0.6 × the image diagonal (~26 mm equivalent).
 */
function rectangleAspect(q: Quad, imageW: number, imageH: number): number | null {
  const u0 = imageW / 2, v0 = imageH / 2;
  const m1 = [q[0].x, q[0].y, 1], m2 = [q[1].x, q[1].y, 1], m3 = [q[3].x, q[3].y, 1], m4 = [q[2].x, q[2].y, 1]; // TL, TR, BL, BR
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  if (!isFinite(k2) || !isFinite(k3)) return null;
  const n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 * m2[2] - m1[2]];
  const n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 * m3[2] - m1[2]];
  const scale = Math.max(imageW, imageH);
  const fAssumed = 0.6 * Math.hypot(imageW, imageH);
  // How strongly each side direction is foreshortened (0 = parallel edges in the photo, no vanishing point).
  const p2 = Math.abs(n2[2]) * scale / Math.hypot(n2[0], n2[1]), p3 = Math.abs(n3[2]) * scale / Math.hypot(n3[0], n3[1]);
  let f = fAssumed;
  if (p2 > 1e-3 && p3 > 1e-3) {
    const f2 = -((n2[0] * n3[0] - (n2[0] * n3[2] + n2[2] * n3[0]) * u0 + n2[2] * n3[2] * u0 * u0)
      + (n2[1] * n3[1] - (n2[1] * n3[2] + n2[2] * n3[1]) * v0 + n2[2] * n3[2] * v0 * v0)) / (n2[2] * n3[2]);
    const est = f2 > 0 ? Math.sqrt(f2) : NaN;
    if (est >= 0.3 * scale && est <= 20 * scale) f = est; // else outside any normal camera's field of view
  }
  const f2 = f * f;
  const len2 = (n: number[]) => ((n[0] - u0 * n[2]) ** 2 + (n[1] - v0 * n[2]) ** 2) / f2 + n[2] ** 2;
  const r = Math.sqrt(len2(n2) / len2(n3));
  return isFinite(r) && r > 0 ? r : null;
}

/** Output size for the warp: the true aspect ratio when it can be estimated (else the edge-length ratio),
 *  sized from the longest edges, capped so the longest side is at most maxSide. */
function outputSize(q: Quad, maxSide: number, imageW?: number, imageH?: number): { width: number; height: number } {
  const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
  let w = Math.max(d(q[0], q[1]), d(q[3], q[2]));
  let h = Math.max(d(q[0], q[3]), d(q[1], q[2]));
  const edgeRatio = w / h;
  const r = imageW && imageH ? rectangleAspect(q, imageW, imageH) : null;
  // Trust the estimate only if it is within a factor of 2 of the plain edge ratio (guards against bad corners).
  if (r && r / edgeRatio < 2 && edgeRatio / r < 2) { if (r >= edgeRatio) h = w / r; else w = h * r; }
  const s = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

function scan(corners: Quad, enhancement: Enhancement): ScanResult {
  const t0 = performance.now();
  if (!source) throw new CodedError('NO_IMAGE', 'No image loaded.');
  const q = orderCorners(corners.map((p) => ({ x: Math.min(Math.max(p.x, 0), source!.mat.cols - 1), y: Math.min(Math.max(p.y, 0), source!.mat.rows - 1) })));
  if (Math.max(dist(q[0], q[1]), dist(q[3], q[2])) < 20 || Math.max(dist(q[0], q[3]), dist(q[1], q[2])) < 20)
    throw new CodedError('BAD_CORNERS', 'The selected corners are too close together.');
  const { width: w, height: h } = outputSize(q, OUTPUT_MAX_SIDE, source.mat.cols, source.mat.rows);
  const warped = new cv.Mat(), gray = new cv.Mat(), eq = new cv.Mat(), tmp = new cv.Mat(), out = new cv.Mat();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let srcPts: any = null, dstPts: any = null, M: any = null;
  try {
    srcPts = cv.matFromArray(4, 1, cv.CV_32FC2, q.flatMap((p) => [p.x, p.y]));
    dstPts = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w - 1, 0, w - 1, h - 1, 0, h - 1]);
    M = cv.getPerspectiveTransform(srcPts, dstPts);
    cv.warpPerspective(source.mat, warped, M, new cv.Size(w, h), cv.INTER_LINEAR, cv.BORDER_REPLICATE, new cv.Scalar());
    if (enhancement === 'color') {
      warped.copyTo(out);
    } else {
      cv.cvtColor(warped, gray, cv.COLOR_RGBA2GRAY);
      // Local contrast equalisation (CLAHE) evens out shadows and uneven lighting.
      const clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
      try { clahe.apply(gray, eq); } finally { clahe.delete(); }
      if (enhancement === 'gray') {
        eq.copyTo(tmp);
      } else {
        // High contrast: adaptive threshold, block size scaled to the page size (odd, 15..101).
        let block = Math.min(101, Math.max(15, Math.round(Math.min(w, h) / 30))); if (block % 2 === 0) block += 1;
        cv.medianBlur(eq, out, 3);
        cv.adaptiveThreshold(out, tmp, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, block, 10);
      }
      cv.cvtColor(tmp, out, cv.COLOR_GRAY2RGBA);
    }
    const rgba = new Uint8ClampedArray(out.data); // copy out of the WASM heap before the Mats are freed
    return { width: w, height: h, buffer: rgba.buffer as ArrayBuffer, ms: Math.round(performance.now() - t0) };
  } finally { [srcPts, dstPts, M, warped, gray, eq, tmp, out].forEach((m) => m?.delete()); }
}

// ---------- messaging ----------
function reply(res: Res, transfer: Transferable[] = []) { ctx.postMessage(res, transfer); }

ctx.onmessage = async (ev: MessageEvent<Req>) => {
  const m = ev.data;
  try {
    if (m.type === 'init') return reply({ id: m.id, ok: true, result: await init(m.url) });
    if (!cv) throw new CodedError('NOT_READY', 'OpenCV is not initialised yet.');
    if (m.type === 'setImage') {
      const img = new ImageData(new Uint8ClampedArray(m.buffer), m.width, m.height);
      const mat = cv.matFromImageData(img);
      source?.mat.delete();
      source = { imageId: m.imageId, mat };
      return reply({ id: m.id, ok: true, result: { width: m.width, height: m.height } });
    }
    if (!source || source.imageId !== m.imageId) throw new CodedError('STALE_IMAGE', 'The image changed; please try again.');
    if (m.type === 'detect') return reply({ id: m.id, ok: true, result: detect() });
    if (m.type === 'scan') { const r = scan(m.corners, m.enhancement); return reply({ id: m.id, ok: true, result: r }, [r.buffer]); }
  } catch (e) {
    const err = e as Error & { code?: string };
    // OpenCV.js throws plain numbers (pointers to C++ exceptions) for internal errors.
    const message = typeof e === 'number' ? 'OpenCV could not process this image.' : String(err?.message ?? e);
    // Anything that isn't one of our own CodedErrors is unexpected: the UI replaces the worker (ENGINE_ERROR).
    reply({ id: m.id, ok: false, error: { code: err instanceof CodedError ? err.code : 'ENGINE_ERROR', message } });
  }
};
