// Unit tests for src/geometry.ts (run with: npm test). Node strips the TypeScript types natively (Node >= 22.18).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { orderCorners, isConvex, rectangleAspect, outputSize, defaultQuad } from '../src/geometry.ts';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b} ± ${tol}, got ${a}`);

// Pinhole camera: rotate a W×H rectangle in 3D, place it at distance Z, project with focal f around (u0, v0).
function project(W, H, { rx = 0, ry = 0, rz = 0, Z = 2000, f = 1200, u0 = 800, v0 = 600, tx = 0, ty = 0 }) {
  const rad = (d) => (d * Math.PI) / 180;
  const rot = (p) => {
    let [x, y, z] = p;
    [y, z] = [y * Math.cos(rad(rx)) - z * Math.sin(rad(rx)), y * Math.sin(rad(rx)) + z * Math.cos(rad(rx))];
    [x, z] = [x * Math.cos(rad(ry)) + z * Math.sin(rad(ry)), -x * Math.sin(rad(ry)) + z * Math.cos(rad(ry))];
    [x, y] = [x * Math.cos(rad(rz)) - y * Math.sin(rad(rz)), x * Math.sin(rad(rz)) + y * Math.cos(rad(rz))];
    return [x + tx, y + ty, z + Z];
  };
  return [[-W / 2, -H / 2, 0], [W / 2, -H / 2, 0], [W / 2, H / 2, 0], [-W / 2, H / 2, 0]]
    .map(rot).map(([x, y, z]) => ({ x: u0 + (f * x) / z, y: v0 + (f * y) / z }));
}

test('orderCorners returns TL, TR, BR, BL for any input order and moderate rotations', () => {
  const q = [{ x: 100, y: 100 }, { x: 500, y: 120 }, { x: 480, y: 700 }, { x: 90, y: 680 }];
  for (const perm of [[0, 1, 2, 3], [2, 0, 3, 1], [3, 2, 1, 0], [1, 3, 0, 2]]) assert.deepEqual(orderCorners(perm.map((i) => q[i])), q);
  for (const deg of [-40, -20, 0, 15, 30, 40]) {
    const pts = project(600, 800, { rz: deg, f: 1e9, Z: 1e6 }); // ~orthographic
    const o = orderCorners([pts[2], pts[0], pts[3], pts[1]]);
    assert.ok(isConvex(o), `convex at ${deg}°`);
    assert.ok(o[0].y < o[3].y && o[1].y < o[2].y, `top corners above bottom corners at ${deg}°`);
  }
});

test('orderCorners never produces a crossed quad, even near 45°', () => {
  for (const deg of [44, 45, 46, -45, 89, 135]) {
    const pts = project(600, 800, { rz: deg, f: 1e9, Z: 1e6 });
    assert.ok(isConvex(orderCorners([pts[1], pts[3], pts[0], pts[2]])), `${deg}°`);
  }
});

test('isConvex rejects crossed and degenerate quads', () => {
  assert.equal(isConvex([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }]), false);
  assert.equal(isConvex([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]), false);
  assert.equal(isConvex(defaultQuad(100, 80)), true);
});

test('rectangleAspect recovers the true aspect ratio under strong perspective', () => {
  for (const [W, H] of [[680, 880], [880, 1250], [856, 540], [1000, 1000]]) {
    for (const pose of [{ rx: 25 }, { rx: -30, ry: 20 }, { rx: 35, ry: -25, rz: 12 }, { ry: 40, rz: -8, tx: 150 }]) {
      const q = orderCorners(project(W, H, pose));
      const r = rectangleAspect(q, 1600, 1200);
      assert.ok(r !== null, `estimate for ${W}×${H} ${JSON.stringify(pose)}`);
      near(r, W / H, 0.01 * (W / H), `${W}×${H} ${JSON.stringify(pose)}`);
    }
  }
});

test('rectangleAspect handles the no-perspective case exactly', () => {
  near(rectangleAspect([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }], 1600, 1200), 4 / 3, 1e-9);
});

test('outputSize uses the true ratio, caps the long side, and falls back to edge lengths', () => {
  const q = orderCorners(project(680, 880, { rx: 30, ry: 15 }));
  const s = outputSize(q, 2400, 1600, 1200);
  near(s.height / s.width, 880 / 680, 0.02);
  const big = outputSize([{ x: 0, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 4000 }, { x: 0, y: 4000 }], 2400, 6000, 4000);
  assert.deepEqual(big, { width: 2400, height: 1600 });
  const noImage = outputSize([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 200 }, { x: 0, y: 200 }], 2400);
  assert.deepEqual(noImage, { width: 300, height: 200 });
});

test('the worker\'s inline copy of rectangleAspect/outputSize matches geometry.ts', () => {
  const grab = (src) => src.slice(src.indexOf('/**\n * True width/height ratio'), src.lastIndexOf('return { width: Math.max(1, Math.round(w * s))')).replace(/export function/g, 'function');
  const geo = grab(readFileSync(new URL('../src/geometry.ts', import.meta.url), 'utf8'));
  const wrk = grab(readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8'));
  assert.ok(geo.length > 500);
  assert.equal(wrk, geo);
});

test('rectangleAspect with one pair of parallel edges uses the assumed focal length and stays close', () => {
  // Tilt about one axis only: the focal length can't be recovered; the 0.6 × diagonal assumption is used.
  for (const f of [1000, 1200, 1500]) {
    const r = rectangleAspect(orderCorners(project(680, 880, { rx: 25, f })), 1600, 1200);
    near(r, 680 / 880, 0.06 * (680 / 880), `f=${f}`);
  }
});
