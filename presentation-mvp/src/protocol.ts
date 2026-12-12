// Messages between the UI thread (main.ts) and the classic OpenCV worker (worker.ts).
// worker.ts must stay a classic script, so it only uses these through inline `import('./protocol')` types.
export type Pt = { x: number; y: number };
/** Corners in source-image pixel coordinates, ordered top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];
export type Enhancement = 'color' | 'gray' | 'contrast';

export type InitReq = { type: 'init'; id: number; url: string };
/** Hands the worker a new source image (RGBA). The buffer is transferred, not copied. */
export type SetImageReq = { type: 'setImage'; id: number; imageId: number; width: number; height: number; buffer: ArrayBuffer };
export type DetectReq = { type: 'detect'; id: number; imageId: number };
export type ScanReq = { type: 'scan'; id: number; imageId: number; corners: Quad; enhancement: Enhancement };
export type Req = InitReq | SetImageReq | DetectReq | ScanReq;

export type InitResult = { version: string; ms: number };
export type DetectResult =
  | { found: true; corners: Quad; confidence: number; lowConfidence: boolean; method: string; areaFraction: number; ms: number }
  | { found: false; reason: string; ms: number };
export type ScanResult = { width: number; height: number; buffer: ArrayBuffer; ms: number };

export type Res =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: { code: string; message: string } };
