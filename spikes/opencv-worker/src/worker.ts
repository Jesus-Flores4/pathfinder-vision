/// <reference lib="webworker" />
// Classic dedicated worker. Loads OpenCV.js with importScripts. Spike only.
// Self-contained on purpose: NO top-level import/export. In Vite dev mode a top-level `import type`
// made the served worker contain `export {}`, which a classic worker rejects (SyntaxError) — Phase 3 finding.
// Types are pulled in with inline import() types, which keep this file a classic script.
type Req = import('./protocol').Req; type Res = import('./protocol').Res; type Quad = import('./protocol').Quad;
type Pt = import('./protocol').Pt; type Quality = import('./protocol').Quality; type ProcessResult = import('./protocol').ProcessResult;
const ctx = self as unknown as DedicatedWorkerGlobalScope;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ocv: any = null;
let wasmMemory: WebAssembly.Memory | null = null;
const instantiateCalls: string[] = [];

// Capture the WebAssembly.Memory and how the module is instantiated (G2 runtime evidence, G5 heap size).
function captureMemory(result: unknown, imports?: WebAssembly.Imports) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const inst: WebAssembly.Instance | undefined = (result as any)?.instance ?? (result instanceof WebAssembly.Instance ? result : undefined);
  for (const v of Object.values(inst?.exports ?? {})) if (v instanceof WebAssembly.Memory) wasmMemory = v;
  for (const mod of Object.values(imports ?? {})) for (const v of Object.values(mod as object)) if (v instanceof WebAssembly.Memory) wasmMemory = v;
}
const origInstantiate = WebAssembly.instantiate.bind(WebAssembly);
const origStreaming = WebAssembly.instantiateStreaming?.bind(WebAssembly);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(WebAssembly as any).instantiate = async (src: any, imports?: WebAssembly.Imports) => {
  instantiateCalls.push(`instantiate(${src instanceof WebAssembly.Module ? 'Module' : src?.constructor?.name ?? typeof src})`);
  const r = await origInstantiate(src, imports); captureMemory(r, imports); return r;
};
if (origStreaming) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (WebAssembly as any).instantiateStreaming = async (src: any, imports?: WebAssembly.Imports) => {
    instantiateCalls.push('instantiateStreaming');
    const r = await origStreaming(src, imports); captureMemory(r, imports); return r;
  };
}

function heapBytes(): number | null { return wasmMemory ? wasmMemory.buffer.byteLength : null; }

async function init(url: string) {
  const t0 = performance.now();
  importScripts(url); // throws NetworkError on load failure
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g: any = ctx as any;
  let c = g.cv; // global defined by opencv.js (UMD root.cv)
  const shape = c instanceof Promise ? 'promise' : typeof c === 'function' ? 'function'
    : c && typeof c.then === 'function' ? 'thenable-object' : typeof c;
  const hadMatImmediately = !!c?.Mat;
  // Wrap the resolved value in an object: an Emscripten module that is itself thenable would
  // otherwise be re-adopted by the Promise machinery forever.
  const settle = (t: { then: (cb: (m: unknown) => void) => unknown }) => new Promise<{ m: unknown }>((res) => { t.then((m) => res({ m })); });
  if (typeof c === 'function' && !c.Mat) c = c();
  if (!c?.Mat && c && typeof c.then === 'function') c = (await settle(c)).m;
  // Last resort: poll for cv.Mat (never overwrite onRuntimeInitialized: OpenCV's helpers hook it).
  for (let i = 0; !c?.Mat && i < 600; i++) await new Promise((r) => setTimeout(r, 50));
  if (!c || !c.Mat) throw new Error('cv.Mat missing after initialization');
  ocv = c;
  const info: string = typeof ocv.getBuildInformation === 'function' ? ocv.getBuildInformation() : '';
  const pick = (re: RegExp) => (info.match(re)?.[1] ?? '').trim();
  return {
    shape, hadMatImmediately, ms: Math.round(performance.now() - t0), instantiateCalls: [...instantiateCalls],
    version: pick(/General configuration for OpenCV ([^\s=]+)/),
    parallelFramework: pick(/Parallel framework:\s*([^\n]+)/),
    heapBytes: heapBytes(),
    crossOriginIsolated: ctx.crossOriginIsolated,
    offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    workerCreateImageBitmap: typeof createImageBitmap === 'function',
  };
}

function api(names: string[]) {
  const out: Record<string, string> = {};
  for (const n of names) out[n] = typeof n.split('.').reduce((o, k) => (o == null ? undefined : o[k]), ocv);
  return out;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function orderCorners(pts: Pt[]): Quad {
  const bySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y));
  const byDiff = [...pts].sort((a, b) => a.x - a.y - (b.x - b.y));
  return [bySum[0], byDiff[3], bySum[3], byDiff[0]];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function detect(src: any): { found: boolean; corners: Quad | null; areaFraction: number } {
  const gray = new ocv.Mat(), blur = new ocv.Mat(), edges = new ocv.Mat(), contours = new ocv.MatVector(), hier = new ocv.Mat();
  try {
    ocv.cvtColor(src, gray, ocv.COLOR_RGBA2GRAY);
    ocv.GaussianBlur(gray, blur, new ocv.Size(5, 5), 0);
    ocv.Canny(blur, edges, 50, 150);
    ocv.findContours(edges, contours, hier, ocv.RETR_EXTERNAL, ocv.CHAIN_APPROX_SIMPLE);
    const frame = src.cols * src.rows; let best: Quad | null = null; let bestArea = 0.1 * frame;
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      try {
        const area = ocv.contourArea(c);
        if (area <= bestArea) continue;
        const approx = new ocv.Mat();
        try {
          ocv.approxPolyDP(c, approx, 0.02 * ocv.arcLength(c, true), true);
          if (approx.rows === 4 && ocv.isContourConvex(approx)) {
            const d = approx.data32S; const pts: Pt[] = [];
            for (let k = 0; k < 4; k++) pts.push({ x: d[2 * k], y: d[2 * k + 1] });
            best = orderCorners(pts); bestArea = area;
          }
        } finally { approx.delete(); }
      } finally { c.delete(); }
    }
    return { found: !!best, corners: best, areaFraction: best ? bestArea / frame : 0 };
  } finally { gray.delete(); blur.delete(); edges.delete(); contours.delete(); hier.delete(); }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function warp(src: any, q: Quad, leak: boolean) {
  const w = Math.round(Math.max(dist(q[0], q[1]), dist(q[3], q[2])));
  const h = Math.round(Math.max(dist(q[0], q[3]), dist(q[1], q[2])));
  const s = ocv.matFromArray(4, 1, ocv.CV_32FC2, q.flatMap((p) => [p.x, p.y]));
  const d = ocv.matFromArray(4, 1, ocv.CV_32FC2, [0, 0, w - 1, 0, w - 1, h - 1, 0, h - 1]);
  const M = ocv.getPerspectiveTransform(s, d);
  const out = new ocv.Mat(), gray = new ocv.Mat(), clahe = new ocv.Mat(), bw = new ocv.Mat(), lap = new ocv.Mat();
  const mean = new ocv.Mat(), std = new ocv.Mat();
  try {
    ocv.warpPerspective(src, out, M, new ocv.Size(w, h));
    ocv.cvtColor(out, gray, ocv.COLOR_RGBA2GRAY);
    const cl = new ocv.CLAHE(2.0, new ocv.Size(8, 8));
    try { cl.apply(gray, clahe); } finally { cl.delete(); }
    ocv.adaptiveThreshold(gray, bw, 255, ocv.ADAPTIVE_THRESH_GAUSSIAN_C, ocv.THRESH_BINARY, 15, 10);
    ocv.Laplacian(gray, lap, ocv.CV_64F);
    ocv.meanStdDev(lap, mean, std);
    const lapStd = std.data64F[0];
    ocv.meanStdDev(gray, mean, std);
    let glare = 0; const gd = gray.data; for (let i = 0; i < gd.length; i++) if (gd[i] >= 250) glare++;
    const quality: Quality = { laplacianVariance: lapStd * lapStd, meanGray: mean.data64F[0], stdGray: std.data64F[0], glareFraction: glare / gd.length, width: w, height: h };
    const rgba = new Uint8ClampedArray(out.data); // copy out of the WASM heap before freeing
    if (leak) src.clone(); // G5 control: deliberately never deleted
    return { width: w, height: h, rgba, quality, claheSum: fnv(clahe.data), bwSum: fnv(bw.data) };
  } finally { [s, d, M, out, gray, clahe, bw, lap, mean, std].forEach((m) => m.delete()); }
}

function fnv(b: Uint8Array | Uint8ClampedArray) { let h = 2166136261 >>> 0; for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 16777619) >>> 0; } return h; }

function imageDataFromBitmap(bmp: ImageBitmap): ImageData {
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext('2d');
  if (!g) throw new Error('OffscreenCanvas 2d context unavailable in worker');
  g.drawImage(bmp, 0, 0); bmp.close();
  return g.getImageData(0, 0, c.width, c.height);
}

function processImage(img: ImageData, source: ProcessResult['pixelSource'], leak = false): ProcessResult {
  const t0 = performance.now();
  const src = ocv.matFromImageData(img);
  try {
    const det = detect(src);
    let warped: ProcessResult['warped'] = null; let quality = null; let claheChecksum = null; let adaptiveChecksum = null;
    if (det.corners) {
      const w = warp(src, det.corners, leak);
      warped = { width: w.width, height: w.height, checksum: fnv(w.rgba), buffer: w.rgba.buffer as ArrayBuffer };
      quality = w.quality; claheChecksum = w.claheSum; adaptiveChecksum = w.bwSum;
    }
    return { inputChecksum: fnv(img.data), inputWidth: img.width, inputHeight: img.height, pixelSource: source, ...det, warped, claheChecksum, adaptiveChecksum, quality, ms: performance.now() - t0 };
  } finally { src.delete(); }
}

function reply(res: Res, transfer: Transferable[] = []) { ctx.postMessage(res, transfer); }

ctx.onmessage = async (ev: MessageEvent<Req>) => {
  const m = ev.data;
  try {
    if (m.type === 'init') return reply({ type: 'result', requestId: m.requestId, ok: true, result: await init(m.url) });
    if (!ocv) throw new Error('OpenCV not initialized');
    if (m.type === 'api') return reply({ type: 'result', requestId: m.requestId, ok: true, result: api(m.names) });
    if (m.type === 'process') {
      const img = m.mode === 'bitmap' ? imageDataFromBitmap(m.bitmap) : new ImageData(new Uint8ClampedArray(m.buffer), m.width, m.height);
      const r = processImage(img, m.mode === 'bitmap' ? 'offscreen-canvas-2d' : 'array-buffer');
      return reply({ type: 'result', requestId: m.requestId, ok: true, result: r }, r.warped ? [r.warped.buffer] : []);
    }
    if (m.type === 'mem') {
      const img = new ImageData(new Uint8ClampedArray(m.buffer), m.width, m.height);
      // probeOffset: heap address of a fresh small allocation. With no leak, freed chunks are reused and the
      // address stays put; leaked allocations push it upward. Finer-grained than heap size, still a heuristic.
      const probe = () => { const p = new ocv.Mat(1, 1, ocv.CV_8UC1); try { return p.data.byteOffset as number; } finally { p.delete(); } };
      const samples: { iteration: number; heapBytes: number | null; probeOffset: number }[] = [{ iteration: 0, heapBytes: heapBytes(), probeOffset: probe() }];
      const t0 = performance.now(); let failures = 0;
      for (let i = 1; i <= m.iterations; i++) {
        try { processImage(img, 'array-buffer', m.leak); } catch { failures++; }
        if (i % m.sampleEvery === 0) samples.push({ iteration: i, heapBytes: heapBytes(), probeOffset: probe() });
      }
      return reply({ type: 'result', requestId: m.requestId, ok: true, result: { samples, failures, ms: performance.now() - t0 } });
    }
    if (m.type === 'decode') {
      const bmp = await createImageBitmap(m.blob);
      const r = { width: bmp.width, height: bmp.height }; bmp.close();
      return reply({ type: 'result', requestId: m.requestId, ok: true, result: r });
    }
  } catch (e) {
    const err = e as Error;
    reply({ type: 'result', requestId: m.requestId, ok: false, error: { name: err?.name ?? 'Error', message: String(err?.message ?? e) } });
  }
};
