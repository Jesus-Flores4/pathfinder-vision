// Local OCR with tesseract.js 7.0.0. Recognition runs in tesseract.js's own classic Web Worker, inside the browser.
// The engine (WebAssembly) and language data are served by this site from vendor/tesseract/ (copied there from
// node_modules by scripts/setup-ocr.mjs), so no third-party server is contacted and no image or text leaves the
// device. cacheMethod 'none': language data is not written to IndexedDB.
// Never log recognized text or images here.
import Tesseract from 'tesseract.js';
import type { OcrWord } from './extract';

const VERSION = '7.0.0';
const base = new URL(`${import.meta.env.BASE_URL}vendor/tesseract/${VERSION}/`, location.href).href;
const INIT_TIMEOUT_MS = 120_000;
const RECOGNIZE_TIMEOUT_MS = 120_000;

export type OcrLang = 'eng' | 'eng+spa';
export type OcrResult = { text: string; words: OcrWord[]; confidence: number; ms: number; lang: OcrLang };
export type OcrProgress = (stage: string, fraction: number | null) => void;

const STAGES: Record<string, string> = {
  'loading tesseract core': 'Loading the OCR engine',
  'initializing tesseract': 'Starting the OCR engine',
  'loading language traineddata': 'Loading language data',
  'loading language traineddata (from cache)': 'Loading language data',
  'initializing api': 'Preparing recognition',
  'recognizing text': 'Recognizing text',
};

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const describe = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'string' ? e : 'Unknown OCR error.');

export class OcrEngine {
  private worker: Tesseract.Worker | null = null;
  private lang: OcrLang | null = null;
  private starting: Promise<Tesseract.Worker> | null = null;
  onProgress: OcrProgress = () => undefined;

  get loadedLang() { return this.lang; }

  private async ensure(lang: OcrLang): Promise<Tesseract.Worker> {
    if (this.worker && this.lang === lang) return this.worker;
    if (this.starting && this.lang === lang) return this.starting;
    await this.terminate();
    this.lang = lang;
    // tesseract.js 7 rejects createWorker() only for script-load errors. A failed language download or
    // initialization is reported through errorHandler alone, so it must reject the start-up here; otherwise the
    // user would wait for the timeout.
    let failStart: (e: unknown) => void = () => undefined;
    const startFailed = new Promise<never>((_, reject) => { failStart = reject; });
    this.starting = withTimeout(Promise.race([startFailed, Tesseract.createWorker(lang.split('+'), 1 /* OEM.LSTM_ONLY */, {
        workerPath: `${base}worker.min.js`,
        corePath: `${base}core`,
        langPath: `${base}lang`,
        cacheMethod: 'none',
        workerBlobURL: false,
        logger: (m) => this.onProgress(STAGES[m.status] ?? 'Working', typeof m.progress === 'number' ? m.progress : null),
        errorHandler: (e) => failStart(e), // job errors after start-up also reject their own promise
      })]),
      INIT_TIMEOUT_MS,
      'The OCR engine took too long to load.',
    );
    try {
      this.worker = await this.starting;
      return this.worker;
    } catch (e) {
      this.lang = null;
      throw new Error(`The OCR engine could not start: ${describe(e)}`);
    } finally {
      this.starting = null;
    }
  }

  async recognize(canvas: HTMLCanvasElement, lang: OcrLang): Promise<OcrResult> {
    const worker = await this.ensure(lang);
    const t0 = performance.now();
    let data: Tesseract.Page;
    try {
      ({ data } = await withTimeout(
        worker.recognize(canvas, {}, { text: true, blocks: true }),
        RECOGNIZE_TIMEOUT_MS,
        'Text recognition took too long.',
      ));
    } catch (e) {
      await this.terminate(); // a stuck or failed worker is replaced on the next attempt
      throw new Error(describe(e));
    }
    const words: OcrWord[] = [];
    for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const w of l.words) {
      words.push({ text: w.text, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1, conf: w.confidence });
    }
    return { text: data.text ?? '', words, confidence: Math.round(data.confidence ?? 0), ms: Math.round(performance.now() - t0), lang };
  }

  async terminate() {
    const w = this.worker; this.worker = null; this.lang = null;
    if (w) { try { await w.terminate(); } catch { /* already gone */ } }
  }
}
