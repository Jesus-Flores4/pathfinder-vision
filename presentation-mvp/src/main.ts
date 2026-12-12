// Pathfinder Vision presentation MVP: UI thread.
// Handles file selection, previews, corner editing, status and download. All OpenCV work happens in worker.ts.
import './styles.css';
import type { DetectResult, Enhancement, InitResult, Quad, Req, Res, ScanResult } from './protocol';
import { defaultQuad, isConvex, orderCorners } from './geometry';
import { CornerEditor } from './corner-editor';
import { initIntake } from './intake';

const OPENCV_URL = new URL(`${import.meta.env.BASE_URL}vendor/opencv/4.13.0/opencv.js`, location.href).href;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_SOURCE_SIDE = 3000; // larger photos are downscaled once, keeping the aspect ratio
const ACCEPTED = ['image/jpeg', 'image/png'];
const INIT_TIMEOUT_MS = 60_000;
const OP_TIMEOUT_MS = 45_000;

class UserError extends Error {}

// ---------- worker client: request IDs, timeouts, restart ----------
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: number };
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
type ReqBody = DistributiveOmit<Req, 'id'>;

class VisionClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  ready: Promise<InitResult> = new Promise(() => undefined); // replaced by start()
  /** imageId the worker currently holds (null after a restart). */
  loadedImageId: number | null = null;
  /** Called when the worker must be replaced (operation timeout, crash, fatal OpenCV error). Not called during init. */
  onFatal: () => void = () => undefined;
  private initializing = false;

  start() {
    this.worker?.terminate();
    this.failAll(new Error('The image engine was restarted.'));
    this.loadedImageId = null;
    const w = new Worker(new URL('./worker.ts', import.meta.url)); // classic worker (vite worker.format = 'iife')
    this.worker = w;
    w.onmessage = (ev: MessageEvent<Res>) => {
      const p = this.pending.get(ev.data.id); if (!p) return; // stale or timed-out request: ignore
      this.pending.delete(ev.data.id); clearTimeout(p.timer);
      if (ev.data.ok) { p.resolve(ev.data.result); return; }
      const { code, message } = ev.data.error;
      p.reject(code === 'ENGINE_ERROR' || code.startsWith('OPENCV') ? new Error(message) : new UserError(message));
      // An unexpected OpenCV error may leave the WebAssembly module broken: start a fresh worker.
      if (code === 'ENGINE_ERROR' && !this.initializing) queueMicrotask(() => this.onFatal());
    };
    w.onerror = (ev) => {
      ev.preventDefault();
      this.failAll(new Error('The image engine stopped unexpectedly.'));
      if (!this.initializing) this.onFatal();
    };
    this.initializing = true;
    this.ready = this.call<InitResult>({ type: 'init', url: OPENCV_URL }, [], INIT_TIMEOUT_MS, true);
    this.ready.then(() => { this.initializing = false; }, () => { this.initializing = false; });
    return this.ready;
  }

  call<T>(body: ReqBody, transfer: Transferable[] = [], timeoutMs = OP_TIMEOUT_MS, isInit = false): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        if (isInit) { reject(new Error('OpenCV took too long to start.')); return; } // no automatic retry loop
        reject(new Error('Processing took too long. The image engine is restarting; please try again.'));
        this.onFatal(); // a stuck worker can't be interrupted, so replace it
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.worker!.postMessage({ ...body, id } as Req, transfer);
    });
  }

  private failAll(e: Error) {
    for (const [id, p] of this.pending) { clearTimeout(p.timer); p.reject(e); this.pending.delete(id); }
  }
}

// ---------- DOM ----------
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fileInput = $<HTMLInputElement>('file');
const dropzone = $('dropzone');
const uploadCard = $('upload');
const workspace = $('workspace');
const statusEl = $('status'); const statusText = $('status-text');
const engineEl = $('engine'); const engineText = $('engine-text');
const originalCanvas = $<HTMLCanvasElement>('original');
const resultCanvas = $<HTMLCanvasElement>('result');
const resultPlaceholder = $('result-placeholder');
const metaOriginal = $('meta-original'); const metaResult = $('meta-result');
const hintOriginal = $('hint-original'); const hintResult = $('hint-result');
const btnDetect = $<HTMLButtonElement>('btn-detect');
const btnManual = $<HTMLButtonElement>('btn-manual');
const btnScan = $<HTMLButtonElement>('btn-scan');
const btnDownload = $<HTMLButtonElement>('btn-download');
const btnReset = $<HTMLButtonElement>('btn-reset');
const enhButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-enh]')];
const demoButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-demo]')];

// ---------- state ----------
type Phase = 'empty' | 'loading-image' | 'loaded' | 'detecting' | 'detected' | 'detect-failed' | 'manual' | 'scanning' | 'scanned' | 'error';
const state = {
  phase: 'empty' as Phase,
  engine: 'loading' as 'loading' | 'ready' | 'error',
  imageId: 0,
  image: null as null | { width: number; height: number; name: string; originalWidth: number; originalHeight: number },
  enhancement: 'gray' as Enhancement,
  hasResult: false,
  resultStale: false,
};
const busy = () => state.phase === 'detecting' || state.phase === 'scanning' || state.phase === 'loading-image';

const client = new VisionClient();
const editor = new CornerEditor($<SVGSVGElement & HTMLElement>('overlay') as unknown as SVGSVGElement, () => {
  if (state.hasResult && !state.resultStale) { state.resultStale = true; hintResult.textContent = 'Corners changed. Press "Scan document" to update the result.'; }
  if (state.phase === 'detected' || state.phase === 'detect-failed') state.phase = 'manual';
  render();
});

function setStatus(text: string, tone: 'info' | 'success' | 'warn' | 'error' = 'info', spinning = false) {
  statusText.textContent = text; statusEl.dataset.tone = tone; statusEl.dataset.busy = String(spinning);
}

function render() {
  const hasImage = !!state.image; const ready = state.engine === 'ready'; const b = busy();
  workspace.hidden = !hasImage;
  uploadCard.classList.toggle('compact', hasImage);
  document.body.classList.toggle('has-image', hasImage);
  btnDetect.disabled = !hasImage || !ready || b;
  btnManual.disabled = !hasImage || b;
  btnScan.disabled = !hasImage || !ready || b;
  btnScan.classList.toggle('attention', state.resultStale || state.phase === 'detected' || state.phase === 'manual');
  btnDownload.disabled = !state.hasResult || b || state.resultStale;
  btnReset.disabled = b;
  fileInput.disabled = b; demoButtons.forEach((d) => (d.disabled = b));
  enhButtons.forEach((e) => { e.setAttribute('aria-checked', String(e.dataset.enh === state.enhancement)); e.disabled = b; });
  editor.setEnabled(!b);
  resultCanvas.hidden = !state.hasResult; resultPlaceholder.hidden = state.hasResult;
  intake?.scannerChanged();
}

// ---------- engine ----------
async function startEngine() {
  state.engine = 'loading'; engineEl.dataset.state = 'loading'; engineText.textContent = 'Starting OpenCV…';
  if (!state.image) setStatus('Starting the OpenCV image engine… You can choose a photo meanwhile.', 'info', true);
  render();
  try {
    const info = await client.start();
    state.engine = 'ready'; engineEl.dataset.state = 'ready';
    engineText.textContent = `OpenCV.js ${info.version} ready · Web Worker`;
    if (!state.image) setStatus('Ready. Choose a document photo, or try a synthetic sample.');
    else if (statusEl.dataset.tone !== 'error') setStatus('Image engine ready.', 'info');
  } catch (e) {
    state.engine = 'error'; engineEl.dataset.state = 'error'; engineText.textContent = 'OpenCV failed to start';
    setStatus(`The image engine could not start (${(e as Error).message.replace(/.$/, '')}). Reload the page to try again.`, 'error');
  }
  render();
}

/** Makes sure the worker holds the current image (it is lost if the worker restarts). */
async function ensureImageInWorker() {
  await client.ready;
  if (client.loadedImageId === state.imageId) return;
  const id = state.imageId;
  const ctx = originalCanvas.getContext('2d')!;
  const data = ctx.getImageData(0, 0, originalCanvas.width, originalCanvas.height);
  await client.call({ type: 'setImage', imageId: id, width: data.width, height: data.height, buffer: data.data.buffer }, [data.data.buffer]);
  client.loadedImageId = id;
}

// ---------- loading images ----------
async function loadBlob(blob: Blob, name: string) {
  if (busy()) { setStatus('Please wait for the current step to finish, then add the photo again.', 'warn', true); return; }
  const type = blob.type || (/\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : '');
  if (!ACCEPTED.includes(type)) { setStatus(`"${name}" is not a JPEG or PNG image. Please choose a .jpg or .png file.`, 'error'); return; }
  if (blob.size > MAX_FILE_BYTES) { setStatus(`"${name}" is larger than 30 MB. Please choose a smaller photo.`, 'error'); return; }
  if (blob.size === 0) { setStatus(`"${name}" is empty.`, 'error'); return; }

  const prevPhase = state.phase;
  state.phase = 'loading-image'; setStatus(`Reading "${name}"…`, 'info', true); render();
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }); // applies EXIF orientation
  } catch {
    state.phase = state.image ? prevPhase : 'empty';
    setStatus(`"${name}" could not be decoded. The file may be damaged or not really an image.`, 'error'); render();
    return;
  }
  try {
    const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale));
    originalCanvas.width = w; originalCanvas.height = h;
    const ctx = originalCanvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0, w, h);
    state.imageId++;
    state.image = { width: w, height: h, name, originalWidth: bitmap.width, originalHeight: bitmap.height };
  } finally { bitmap.close(); }

  // A new image invalidates every earlier result.
  clearResult(); editor.setImageSize(state.image.width, state.image.height); editor.hide();
  state.phase = 'loaded';
  const { width, height, originalWidth, originalHeight } = state.image;
  metaOriginal.textContent = originalWidth === width ? `${width} × ${height}px` : `${originalWidth} × ${originalHeight}px (working copy ${width} × ${height})`;
  hintOriginal.textContent = '';
  setStatus(state.engine === 'ready' ? 'Image loaded. Press "Detect document" to find the page.' : 'Image loaded. Waiting for the OpenCV engine…', 'info', state.engine !== 'ready');
  render();
  if (state.engine === 'ready') detect(); // auto-detect for a smoother demo
  else client.ready.then(() => { if (state.phase === 'loaded') detect(); }).catch(() => undefined);
}

function clearResult() {
  state.hasResult = false; state.resultStale = false;
  resultCanvas.width = 1; resultCanvas.height = 1;
  metaResult.textContent = ''; hintResult.textContent = '';
}

// ---------- detection ----------
async function detect() {
  if (!state.image || busy() || state.engine !== 'ready') return;
  const imageId = state.imageId;
  state.phase = 'detecting'; setStatus('Detecting document boundaries (grayscale → blur → Canny edges → contours)…', 'info', true); render();
  try {
    await ensureImageInWorker();
    const r = await client.call<DetectResult>({ type: 'detect', imageId });
    if (imageId !== state.imageId) return; // image replaced meanwhile
    if (r.found) {
      editor.show(r.corners);
      state.phase = 'detected';
      const pct = Math.round(r.confidence * 100);
      if (r.lowConfidence) {
        setStatus(`Possible page outline found (outline confidence ${pct}%). Check the corners, adjust them if needed, then press "Scan document".`, 'warn');
        hintOriginal.textContent = `Low-confidence outline (${r.method}). Drag the handles onto the page corners.`;
      } else {
        setStatus(`Page outline found (outline confidence ${pct}%, ${Math.round(r.areaFraction * 100)}% of the photo) in ${r.ms} ms. Press "Scan document".`, 'success');
        hintOriginal.textContent = 'Detected outline. You can drag any corner to fine-tune it.';
      }
    } else {
      editor.show(defaultQuad(state.image.width, state.image.height));
      state.phase = 'detect-failed';
      setStatus(`${r.reason} Drag the four handles onto the document's corners, then press "Scan document".`, 'warn');
      hintOriginal.textContent = 'Manual mode: place TL, TR, BR and BL on the page corners.';
    }
  } catch (e) {
    if (imageId !== state.imageId) return;
    fail(e, 'Detection failed');
  } finally {
    if (state.phase === 'detecting') state.phase = 'loaded';
    render();
  }
}

function manual() {
  if (!state.image || busy()) return;
  if (!editor.quad) editor.show(defaultQuad(state.image.width, state.image.height));
  state.phase = 'manual';
  setStatus('Manual mode: drag each corner handle onto the matching page corner (arrow keys nudge a focused handle), then press "Scan document".');
  hintOriginal.textContent = 'TL = top-left, TR = top-right, BR = bottom-right, BL = bottom-left of the page.';
  render();
}

// ---------- scan ----------
async function scan(): Promise<boolean> {
  if (!state.image || busy() || state.engine !== 'ready') return false;
  if (!editor.quad) { await detect(); if (!editor.quad || state.phase === 'detect-failed') return false; }
  const corners = orderCorners(editor.quad!) as Quad;
  if (!isConvex(corners)) { setStatus('The corners cross over or form a line. Move them so they outline the page, then try again.', 'error'); return false; }
  const imageId = state.imageId; const enhancement = state.enhancement;
  const prev = state.phase;
  state.phase = 'scanning'; setStatus('Correcting perspective (homography → warpPerspective) and enhancing…', 'info', true); render();
  try {
    await ensureImageInWorker();
    const r = await client.call<ScanResult>({ type: 'scan', imageId, corners, enhancement });
    if (imageId !== state.imageId) return false;
    resultCanvas.width = r.width; resultCanvas.height = r.height;
    resultCanvas.getContext('2d', { willReadFrequently: true })!.putImageData(new ImageData(new Uint8ClampedArray(r.buffer), r.width, r.height), 0, 0);
    state.hasResult = true; state.resultStale = false; state.phase = 'scanned';
    metaResult.textContent = `${r.width} × ${r.height}px · ${label(enhancement)}`;
    hintResult.textContent = 'Switch Color / Grayscale / High contrast to compare. This improves photo readability only; it does not verify the document.';
    setStatus(`Scan complete in ${r.ms} ms. Review the result, then press "Download PNG".`, 'success');
    return true;
  } catch (e) {
    if (imageId !== state.imageId) return false;
    state.phase = prev === 'scanning' ? 'loaded' : prev;
    fail(e, 'Scanning failed');
    return false;
  } finally {
    if (state.phase === 'scanning') state.phase = prev;
    render();
  }
}

const label = (e: Enhancement) => ({ color: 'Color', gray: 'Grayscale', contrast: 'High contrast' })[e];

function fail(e: unknown, what: string) {
  const msg = e instanceof Error ? e.message : 'Unexpected error.';
  console.warn(`[pathfinder] ${what}:`, e);
  setStatus(`${what}: ${msg}${e instanceof UserError ? '' : ' You can adjust the corners manually or try another photo.'}`, 'error');
  if (state.phase !== 'scanned') state.phase = state.image ? 'manual' : 'empty';
}

// ---------- download ----------
function download() {
  if (!state.hasResult || state.resultStale) return;
  resultCanvas.toBlob((blob) => {
    if (!blob) { setStatus('The PNG could not be created.', 'error'); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const base = (state.image?.name ?? 'document').replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-').slice(0, 60) || 'document';
    a.href = url; a.download = `pathfinder-scan-${base}-${state.enhancement}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setStatus(`Downloaded ${a.download} (${Math.round(blob.size / 1024)} KB, ${resultCanvas.width} × ${resultCanvas.height}px).`, 'success');
  }, 'image/png');
}

// ---------- reset ----------
function reset() {
  state.imageId++; // any in-flight response for the old image is ignored
  state.image = null; state.phase = 'empty';
  clearResult(); editor.hide();
  originalCanvas.width = 1; originalCanvas.height = 1;
  metaOriginal.textContent = ''; hintOriginal.textContent = '';
  fileInput.value = '';
  intake?.scannerReset();
  setStatus(state.engine === 'ready' ? 'Ready. Choose a document photo, or try a synthetic sample.' : 'Choose a document photo to begin.', state.engine === 'error' ? 'error' : 'info');
  render();
}

// ---------- events ----------
fileInput.addEventListener('change', () => { const f = fileInput.files?.[0]; if (f) loadBlob(f, f.name); fileInput.value = ''; });
['dragenter', 'dragover'].forEach((t) => dropzone.addEventListener(t, (e) => { e.preventDefault(); dropzone.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => dropzone.addEventListener(t, (e) => { e.preventDefault(); dropzone.classList.remove('over'); }));
dropzone.addEventListener('drop', (e) => { const f = (e as DragEvent).dataTransfer?.files?.[0]; if (f) loadBlob(f, f.name); });
// Stop a file dropped outside the zone from navigating away from the app.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());
demoButtons.forEach((b) => b.addEventListener('click', async () => {
  const path = b.dataset.demo!;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}${path}`); // same-origin file shipped with the app
    if (!res.ok) throw new Error(String(res.status));
    await loadBlob(await res.blob(), path.split('/').pop()!);
  } catch { setStatus('The sample image could not be loaded.', 'error'); }
}));
btnDetect.addEventListener('click', () => detect());
btnManual.addEventListener('click', () => manual());
btnScan.addEventListener('click', () => scan());
btnDownload.addEventListener('click', () => download());
btnReset.addEventListener('click', () => reset());
enhButtons.forEach((b) => b.addEventListener('click', async () => {
  if (busy()) return;
  const previous = state.enhancement;
  state.enhancement = b.dataset.enh as Enhancement; render();
  // Re-render the result with the new enhancement; if that fails, keep the label in step with the old result.
  if (state.hasResult && !state.resultStale && !(await scan())) { state.enhancement = previous; render(); }
}));

client.onFatal = () => { startEngine(); };

// Immigration intake workflow, tabs and OCR (intake.ts). It reads the scan through this small interface only.
const intake: ReturnType<typeof initIntake> | null = initIntake({
  loadBlob,
  resultCanvas,
  hasFreshResult: () => state.hasResult && !state.resultStale,
  hasImage: () => !!state.image,
  isBusy: busy,
  imageId: () => state.imageId,
  imageName: () => state.image?.name ?? null,
});
render();
startEngine();
