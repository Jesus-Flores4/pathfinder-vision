// Phase 3 compatibility harness. Not production UI. Runs G1, G3–G7 for one OpenCV.js version
// (?v=4.13.0 | ?v=5.1.0) and publishes the results on window.__results for tests/run.mjs.
import { CASES, render } from './synthetic';
import { checksum, type ProcessResult, type Quad, type Req, type Res } from './protocol';

const params = new URLSearchParams(location.search);
const version = params.get('v') ?? '4.13.0';
const opencvUrl = (v: string) => new URL(`${import.meta.env.BASE_URL}vendor/opencv/${v}/opencv.js`, location.href).href;
const log = (s: string) => { const el = document.getElementById('log')!; el.textContent += s + '\n'; };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const results: any = { version, userAgent: navigator.userAgent, startedAt: new Date().toISOString(), tests: {}, errors: [] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(window as any).__results = results;

class Client {
  worker: Worker; pending = new Map<string, { resolve: (v: Res) => void; timer: number }>(); workerErrors: string[] = [];
  // Replies whose request id is no longer pending (cancelled, timed out, or unknown). Recorded, never delivered.
  droppedReplies: { requestId: string; ok: boolean }[] = [];
  seq = 0;
  constructor() {
    // Classic dedicated worker (no { type: 'module' }).
    this.worker = new Worker(new URL('./worker.ts', import.meta.url));
    this.worker.onmessage = (e: MessageEvent<Res>) => {
      const p = this.pending.get(e.data.requestId);
      if (!p) { this.droppedReplies.push({ requestId: e.data.requestId, ok: e.data.ok }); return; } // stale: dropped
      clearTimeout(p.timer); this.pending.delete(e.data.requestId); p.resolve(e.data);
    };
    this.worker.onerror = (e) => {
      this.workerErrors.push(`error: ${e.message}`);
      // Fail fast: a worker-level error means pending requests will never be answered.
      this.settleAll('WorkerError', e.message);
    };
    this.worker.onmessageerror = () => { this.workerErrors.push('messageerror'); };
  }
  // Settle every pending request with an error so no caller waits forever.
  private settleAll(name: string, message: string) {
    for (const [id, p] of this.pending) { clearTimeout(p.timer); p.resolve({ type: 'result', requestId: id, ok: false, error: { name, message } }); }
    this.pending.clear();
  }
  sendWithId(msg: Omit<Req, 'requestId'>, transfer: Transferable[] = [], timeoutMs = 60000): { requestId: string; promise: Promise<Res> } {
    const requestId = `${Date.now().toString(36)}-${++this.seq}`;
    const promise = new Promise<Res>((resolve) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId);
        resolve({ type: 'result', requestId, ok: false, error: { name: 'Timeout', message: `no reply in ${timeoutMs} ms` } });
      }, timeoutMs);
      this.pending.set(requestId, { resolve, timer });
      this.worker.postMessage({ ...msg, requestId } as Req, transfer);
    });
    return { requestId, promise };
  }
  send(msg: Omit<Req, 'requestId'>, transfer: Transferable[] = [], timeoutMs = 60000): Promise<Res> {
    return this.sendWithId(msg, transfer, timeoutMs).promise;
  }
  // Soft cancel: settle the request now with 'Cancelled'; the worker keeps running and its late reply is dropped.
  cancel(requestId: string): boolean {
    const p = this.pending.get(requestId);
    if (!p) return false;
    clearTimeout(p.timer); this.pending.delete(requestId);
    p.resolve({ type: 'result', requestId, ok: false, error: { name: 'Cancelled', message: 'cancelled by caller' } });
    return true;
  }
  // Hard cancel: kill the worker and settle every pending request with 'Cancelled'.
  terminate() { this.worker.terminate(); this.settleAll('Cancelled', 'worker terminated'); }
}

const API = ['Mat', 'MatVector', 'matFromImageData', 'matFromArray', 'cvtColor', 'GaussianBlur', 'Canny', 'findContours',
  'contourArea', 'arcLength', 'approxPolyDP', 'isContourConvex', 'getPerspectiveTransform', 'warpPerspective', 'CLAHE',
  'equalizeHist', 'adaptiveThreshold', 'Laplacian', 'meanStdDev', 'minAreaRect', 'Size', 'getBuildInformation',
  'COLOR_RGBA2GRAY', 'RETR_EXTERNAL', 'CHAIN_APPROX_SIMPLE', 'CV_32FC2', 'CV_64F', 'ADAPTIVE_THRESH_GAUSSIAN_C', 'THRESH_BINARY'];

const maxCornerError = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));

async function step<T>(name: string, fn: () => Promise<T>) {
  log(`▶ ${name}`);
  try { results.tests[name] = await fn(); log(`  done`); }
  catch (e) { results.tests[name] = { harnessError: String(e) }; results.errors.push(`${name}: ${e}`); log(`  harness error: ${e}`); }
}

async function run() {
  const client = new Client();

  await step('G1_init', async () => {
    const r = await client.send({ type: 'init', url: opencvUrl(version) } as Omit<Req, 'requestId'>, [], 90000);
    return { ...r, workerErrors: [...client.workerErrors] };
  });
  const initOk = results.tests.G1_init?.ok === true;

  await step('G1_init_failure_path', async () => {
    const bad = new Client();
    const r = await bad.send({ type: 'init', url: opencvUrl('does-not-exist') } as Omit<Req, 'requestId'>, [], 30000);
    bad.terminate();
    return { ...r, workerErrors: bad.workerErrors };
  });

  if (!initOk) { results.done = true; return; }

  await step('G4_api', async () => (await client.send({ type: 'api', names: API } as Omit<Req, 'requestId'>)));

  await step('G3_transfer', async () => {
    const img = render(CASES[0]);
    const expected = checksum(img.data);
    // (a) ImageBitmap transfer → OffscreenCanvas 2D in worker
    const bmp = await createImageBitmap(img);
    const pa = client.send({ type: 'process', mode: 'bitmap', bitmap: bmp } as Omit<Req, 'requestId'>, [bmp]);
    const bitmapDetached = bmp.width === 0 && bmp.height === 0;
    const ra = await pa;
    // (b) ArrayBuffer transfer
    const buf = img.data.slice().buffer;
    const pb = client.send({ type: 'process', mode: 'buffer', buffer: buf, width: img.width, height: img.height } as Omit<Req, 'requestId'>, [buf]);
    const bufferDetached = buf.byteLength === 0;
    const rb = await pb;
    const summarize = (r: Res, detached: boolean) => {
      if (!r.ok) return { ok: false, error: r.error, senderDetached: detached };
      const p = r.result as ProcessResult;
      const back = p.warped ? new Uint8ClampedArray(p.warped.buffer) : null;
      return {
        ok: true, senderDetached: detached, pixelSource: p.pixelSource,
        inputChecksumMatches: p.inputChecksum === expected, workerChecksum: p.inputChecksum, mainChecksum: expected,
        returnBytes: back?.byteLength ?? null, returnExpectedBytes: p.warped ? p.warped.width * p.warped.height * 4 : null,
        returnChecksumMatches: back ? checksum(back) === p.warped!.checksum : null,
      };
    };
    return { bitmap: summarize(ra, bitmapDetached), buffer: summarize(rb, bufferDetached) };
  });

  await step('G4_pipeline', async () => {
    const out: Record<string, unknown> = {};
    for (const c of CASES) {
      const img = render(c);
      const buf = img.data.slice().buffer;
      const r = await client.send({ type: 'process', mode: 'buffer', buffer: buf, width: img.width, height: img.height } as Omit<Req, 'requestId'>, [buf]);
      if (!r.ok) { out[c.id] = { ok: false, error: r.error }; continue; }
      const p = r.result as ProcessResult;
      const measuredAspect = p.warped ? p.warped.width / p.warped.height : null;
      out[c.id] = {
        ok: true, expectFound: !!c.corners, found: p.found, corners: p.corners,
        maxCornerErrorPx: c.corners && p.corners ? +maxCornerError(c.corners, p.corners).toFixed(2) : null,
        trueAspect: c.trueAspect, measuredAspect: measuredAspect && +measuredAspect.toFixed(4),
        aspectErrorPct: c.aspectCheck && measuredAspect && c.trueAspect ? +((Math.abs(measuredAspect - c.trueAspect) / c.trueAspect) * 100).toFixed(2) : null,
        warpedSize: p.warped ? [p.warped.width, p.warped.height] : null, warpedChecksum: p.warped?.checksum ?? null,
        claheChecksum: p.claheChecksum, adaptiveChecksum: p.adaptiveChecksum, quality: p.quality, ms: +p.ms.toFixed(1),
      };
    }
    return out;
  });

  await step('G5_memory', async () => {
    const img = render(CASES[0]);
    const runMem = async (iterations: number, leak: boolean) => {
      const buf = img.data.slice().buffer;
      return client.send({ type: 'mem', iterations, sampleEvery: 10, leak, width: img.width, height: img.height, buffer: buf } as Omit<Req, 'requestId'>, [buf], 600000);
    };
    const normal = await runMem(200, false);
    const leakControl = await runMem(50, true); // deliberately leaks one full-size Mat per iteration
    return { normal, leakControl };
  });

  // H1: genuine stale-reply test. A is cancelled right after it is sent, B is sent after it.
  // The worker processes both in order, so A's real (completed) reply must arrive and be dropped, and B must be delivered.
  await step('G1_stale_reply', async () => {
    const img = render(CASES[0]);
    const mk = () => img.data.slice().buffer;
    const bufA = mk(); const bufB = mk();
    const a = client.sendWithId({ type: 'process', mode: 'buffer', buffer: bufA, width: img.width, height: img.height } as Omit<Req, 'requestId'>, [bufA], 30000);
    const cancelled = client.cancel(a.requestId);
    const ra = await a.promise;
    const b = client.sendWithId({ type: 'process', mode: 'buffer', buffer: bufB, width: img.width, height: img.height } as Omit<Req, 'requestId'>, [bufB], 30000);
    const rb = await b.promise;
    // A's reply normally arrives before B's; allow up to 5 s in case it does not.
    const t0 = performance.now();
    let lateA = client.droppedReplies.find((d) => d.requestId === a.requestId);
    while (!lateA && performance.now() - t0 < 5000) { await new Promise((r) => setTimeout(r, 50)); lateA = client.droppedReplies.find((d) => d.requestId === a.requestId); }
    return {
      cancelReturned: cancelled,
      aSettledAs: ra.ok ? 'result' : ra.error.name,
      aLateReplyArrived: !!lateA, aLateReplyWorkerOk: lateA?.ok ?? null, aLateReplyDropped: !!lateA,
      bDelivered: rb.requestId === b.requestId, bOk: rb.ok, bFound: rb.ok ? (rb.result as ProcessResult).found : null,
      bDropped: client.droppedReplies.some((d) => d.requestId === b.requestId),
      droppedReplies: client.droppedReplies.length,
    };
  });

  // H2: hard cancel. A long job is in flight when terminate() is called; its promise must settle with 'Cancelled'.
  await step('G1_hard_cancel', async () => {
    const img = render(CASES[0]); const buf = img.data.slice().buffer;
    const long = client.sendWithId({ type: 'mem', iterations: 5000, sampleEvery: 1000, leak: false, width: img.width, height: img.height, buffer: buf } as Omit<Req, 'requestId'>, [buf], 600000);
    await new Promise((r) => setTimeout(r, 300)); // let the worker start the job
    const pendingAtTerminate = client.pending.size;
    const t0 = performance.now();
    client.terminate();
    const r = await Promise.race([long.promise, new Promise<null>((res) => setTimeout(() => res(null), 2000))]);
    return {
      pendingAtTerminate, allSettled: r !== null, settledAs: r === null ? 'not settled within 2 s' : r.ok ? 'result' : r.error.name,
      settleMs: Math.round(performance.now() - t0), pendingAfter: client.pending.size,
    };
  });

  await step('G1_restart_after_terminate', async () => {
    const t0 = performance.now();
    const fresh = new Client();
    const r = await fresh.send({ type: 'init', url: opencvUrl(version) } as Omit<Req, 'requestId'>, [], 90000);
    const ms = performance.now() - t0;
    fresh.terminate();
    return { ok: r.ok, ms: Math.round(ms), error: r.ok ? null : r.error };
  });

  await step('G6_indexeddb', async () => g6());
  await step('G7_decode', async () => g7(version));
  results.finishedAt = new Date().toISOString();
  results.done = true;
  log('ALL DONE');
}

// ---------- G6: IndexedDB blob round-trip, delete one, delete all ----------
function req<T>(r: IDBRequest<T>) { return new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function txDone(t: IDBTransaction) { return new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); }

async function g6() {
  const name = `spike-g6-${Date.now()}`;
  const open = indexedDB.open(name, 1);
  open.onupgradeneeded = () => {
    const db = open.result;
    db.createObjectStore('scans', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
    db.createObjectStore('images', { keyPath: 'id' }).createIndex('scanId', 'scanId');
  };
  const db = await req(open);
  const canvas = new OffscreenCanvas(640, 480); canvas.getContext('2d')!.putImageData(render({ ...CASES[1], width: 640, height: 480, corners: null }), 0, 0);
  const png = await canvas.convertToBlob({ type: 'image/png' });
  const jpg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

  const save = async (scanId: string) => {
    const t = db.transaction(['scans', 'images'], 'readwrite');
    t.objectStore('scans').put({ id: scanId, createdAt: Date.now(), settings: { enhance: 'clahe' } });
    t.objectStore('images').put({ id: `${scanId}-p`, scanId, kind: 'processed', blob: png });
    t.objectStore('images').put({ id: `${scanId}-t`, scanId, kind: 'thumbnail', blob: jpg });
    await txDone(t);
  };
  await save('a'); await save('b');
  const t1 = db.transaction('images', 'readonly');
  const back = await req(t1.objectStore('images').get('a-p'));
  const backJ = await req(t1.objectStore('images').get('a-t'));
  const roundTrip = {
    pngIsBlob: back.blob instanceof Blob, pngType: back.blob.type, pngBytesEqual: same(await bytes(back.blob), await bytes(png)),
    jpgType: backJ.blob.type, jpgBytesEqual: same(await bytes(backJ.blob), await bytes(jpg)), pngSize: png.size, jpgSize: jpg.size,
  };
  // Delete one: scan + its images in one transaction.
  const t2 = db.transaction(['scans', 'images'], 'readwrite');
  t2.objectStore('scans').delete('a');
  const keys = await req(t2.objectStore('images').index('scanId').getAllKeys('a'));
  for (const k of keys) t2.objectStore('images').delete(k);
  await txDone(t2);
  const t3 = db.transaction(['scans', 'images'], 'readonly');
  const afterDeleteOne = { scans: await req(t3.objectStore('scans').count()), images: await req(t3.objectStore('images').count()) };
  // Delete all.
  const t4 = db.transaction(['scans', 'images'], 'readwrite');
  t4.objectStore('scans').clear(); t4.objectStore('images').clear();
  await txDone(t4);
  const t5 = db.transaction(['scans', 'images'], 'readonly');
  const afterDeleteAll = { scans: await req(t5.objectStore('scans').count()), images: await req(t5.objectStore('images').count()) };
  db.close();
  await req(indexedDB.deleteDatabase(name));
  let persisted: unknown = 'unavailable', persistRequest: unknown = 'unavailable', estimate: unknown = 'unavailable';
  try { persisted = await navigator.storage.persisted(); } catch (e) { persisted = String(e); }
  try { persistRequest = await navigator.storage.persist(); } catch (e) { persistRequest = String(e); }
  try { const e = await navigator.storage.estimate(); estimate = { usage: e.usage, quota: e.quota }; } catch (e) { estimate = String(e); }
  return { roundTrip, afterDeleteOne, afterDeleteAll, persisted, persistRequest, estimate };
}

// ---------- G7: which upload formats decode ----------
async function g7(v: string) {
  const canvas = new OffscreenCanvas(320, 240); canvas.getContext('2d')!.putImageData(render({ ...CASES[0], width: 320, height: 240, corners: null }), 0, 0);
  const out: Record<string, unknown> = {};
  const worker = new Client();
  const wInit = await worker.send({ type: 'init', url: opencvUrl(v) } as Omit<Req, 'requestId'>, [], 90000);
  const tryDecode = async (label: string, blob: Blob, extra: Record<string, unknown> = {}) => {
    let main: unknown, inWorker: unknown;
    try { const b = await createImageBitmap(blob); main = { ok: true, width: b.width, height: b.height }; b.close(); }
    catch (e) { main = { ok: false, error: `${(e as Error).name}: ${(e as Error).message}` }; }
    if (wInit.ok) { const r = await worker.send({ type: 'decode', blob } as Omit<Req, 'requestId'>); inWorker = r.ok ? { ok: true, ...(r.result as object) } : { ok: false, error: `${r.error.name}: ${r.error.message}` }; }
    out[label] = { ...extra, blobType: blob.type, size: blob.size, main, worker: inWorker };
  };
  for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/avif']) {
    const b = await canvas.convertToBlob({ type });
    // convertToBlob falls back to PNG for unsupported encoders; record what was actually produced.
    await tryDecode(type, b, { requestedType: type, encoderProducedRequestedType: b.type === type });
  }
  const png = await canvas.convertToBlob({ type: 'image/png' });
  const half = new Blob([(await png.arrayBuffer()).slice(0, Math.floor(png.size / 2))], { type: 'image/png' });
  await tryDecode('truncated-png', half);
  const noise = new Uint8Array(4096); crypto.getRandomValues(noise);
  await tryDecode('random-bytes-labelled-jpeg', new Blob([noise], { type: 'image/jpeg' }));
  await tryDecode('text-file', new Blob(['not an image'], { type: 'text/plain' }));
  worker.terminate();
  out['image/heic'] = { notTested: 'No synthetic HEIC sample can be produced with the approved tooling (browsers cannot encode HEIC via canvas).' };
  return out;
}

run().catch((e) => { results.errors.push(String(e)); results.done = true; });
