// Pure geometry helpers shared by the UI and tests (the worker keeps its own copy, since it can't import).
import type { Pt, Quad } from './protocol';

/** Orders 4 points clockwise (TL, TR, BR, BL): angular order around the centroid, then the rotation closest to
 *  the bounding box corners. Never produces a crossed quad; also used by the worker (kept in sync by hand). */
export function orderCorners(pts: Pt[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  const byAngle = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  const xs = byAngle.map((p) => p.x), ys = byAngle.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const box = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
  let best = 0, bestCost = Infinity;
  for (let r = 0; r < 4; r++) {
    let cost = 0; for (let k = 0; k < 4; k++) cost += d(byAngle[(r + k) % 4], box[k]);
    if (cost < bestCost - 1e-9) { bestCost = cost; best = r; }
  }
  return [0, 1, 2, 3].map((k) => byAngle[(best + k) % 4]) as Quad;
}

/** True if the quad is convex and non-degenerate (all cross products share a sign). */
export function isConvex(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    const s = Math.sign(cross);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** Default manual quad: a rectangle inset 10% from each edge. */
export function defaultQuad(w: number, h: number): Quad {
  const dx = w * 0.1, dy = h * 0.1;
  return [{ x: dx, y: dy }, { x: w - dx, y: dy }, { x: w - dx, y: h - dy }, { x: dx, y: h - dy }];
}

export const clampPt = (p: Pt, w: number, h: number): Pt => ({ x: Math.min(Math.max(p.x, 0), w - 1), y: Math.min(Math.max(p.y, 0), h - 1) });

/**
 * True width/height ratio of the rectangle seen through a perspective quad (Zhang & He, "Whiteboard scanning and
 * image enhancement", 2007). Estimates the camera focal length from the quad, assuming square pixels and the
 * principal point at the image centre, then measures both page directions in camera space.
 * If the focal length can't be recovered (one pair of edges is parallel in the photo, or the estimate is
 * implausible), a typical phone-camera focal length is assumed: 0.6 × the image diagonal (~26 mm equivalent).
 */
export function rectangleAspect(q: Quad, imageW: number, imageH: number): number | null {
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
export function outputSize(q: Quad, maxSide: number, imageW?: number, imageH?: number): { width: number; height: number } {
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
