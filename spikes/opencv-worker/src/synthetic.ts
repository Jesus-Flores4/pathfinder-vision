// Synthetic test images only. No real documents. Each "document" is a plain card with
// placeholder grey bars and the label "SYNTHETIC SAMPLE", drawn on a noisy background.
import type { Pt, Quad } from './protocol';

export type SynthCase = {
  id: string; description: string; width: number; height: number;
  corners: Quad | null;       // ground truth (tl, tr, br, bl), null = no document
  trueAspect: number | null;  // width / height of the flat document
  aspectCheck: boolean;       // false for strong perspective (aspect is approximate by design)
};

function rng(seed: number) { return () => ((seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296); }

function rotatedRect(cx: number, cy: number, w: number, h: number, deg: number): Quad {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const p = (dx: number, dy: number): Pt => ({ x: cx + dx * c - dy * s, y: cy + dx * s + dy * c });
  return [p(-w / 2, -h / 2), p(w / 2, -h / 2), p(w / 2, h / 2), p(-w / 2, h / 2)];
}

const W = 1280, H = 960;
// Aspect ratios: ID-1/TD1 85.6 x 53.98 mm and TD3 data page 125 x 88 mm (ICAO Doc 9303 Parts 5 and 4,
// 8th ed. 2021); US letter 8.5 x 11 in (USCIS filing guidance). See research/phase-3-compatibility-results.md (G9).
export const CASES: SynthCase[] = [
  { id: 'id-card-rotated', description: 'ID-1 ratio card, rotated 7°', width: W, height: H,
    corners: rotatedRect(640, 480, 856 * 0.9, 539.8 * 0.9, 7), trueAspect: 85.6 / 53.98, aspectCheck: true },
  { id: 'passport-rotated', description: 'TD3 data-page ratio, rotated -5°', width: W, height: H,
    corners: rotatedRect(620, 470, 750, 528, -5), trueAspect: 125 / 88, aspectCheck: true },
  { id: 'letter-portrait', description: 'US letter ratio, portrait, rotated 3°', width: W, height: H,
    corners: rotatedRect(640, 480, 8.5 * 72, 11 * 72, 3), trueAspect: 8.5 / 11, aspectCheck: true },
  { id: 'perspective', description: 'Letter-like sheet under strong perspective', width: W, height: H,
    corners: [{ x: 420, y: 140 }, { x: 900, y: 170 }, { x: 1010, y: 860 }, { x: 290, y: 820 }], trueAspect: null, aspectCheck: false },
  { id: 'no-document', description: 'Background noise only, no document', width: W, height: H,
    corners: null, trueAspect: null, aspectCheck: false },
];

function lerp(a: Pt, b: Pt, t: number): Pt { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
function bilinear(q: Quad, u: number, v: number): Pt { return lerp(lerp(q[0], q[1], u), lerp(q[3], q[2], u), v); }

export function render(c: SynthCase, seed = 1234): ImageData {
  const canvas = new OffscreenCanvas(c.width, c.height);
  const g = canvas.getContext('2d')!;
  const r = rng(seed);
  // Background: dark wood-like gradient plus noise.
  const grad = g.createLinearGradient(0, 0, c.width, c.height);
  grad.addColorStop(0, '#4a3b2e'); grad.addColorStop(1, '#2b221b');
  g.fillStyle = grad; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 6000; i++) {
    const v = Math.floor(r() * 60);
    g.fillStyle = `rgba(${v + 40},${v + 30},${v + 20},0.5)`;
    g.fillRect(r() * c.width, r() * c.height, 2 + r() * 3, 1 + r() * 2);
  }
  if (c.corners) {
    const q = c.corners;
    g.beginPath(); g.moveTo(q[0].x, q[0].y); for (const p of q.slice(1)) g.lineTo(p.x, p.y); g.closePath();
    g.fillStyle = '#f1efe6'; g.fill();
    // Placeholder "text" bars.
    g.fillStyle = '#8a8a8a';
    for (let row = 0; row < 7; row++) {
      const v0 = 0.18 + row * 0.1, v1 = v0 + 0.035, u0 = 0.08, u1 = row === 0 ? 0.6 : 0.92 - (row % 3) * 0.12;
      const a = bilinear(q, u0, v0), b = bilinear(q, u1, v0), d = bilinear(q, u1, v1), e = bilinear(q, u0, v1);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(d.x, d.y); g.lineTo(e.x, e.y); g.closePath(); g.fill();
    }
    const lbl = bilinear(q, 0.08, 0.1);
    g.fillStyle = '#b03030'; g.font = '20px sans-serif'; g.fillText('SYNTHETIC SAMPLE', lbl.x, lbl.y);
  }
  return g.getImageData(0, 0, c.width, c.height);
}
