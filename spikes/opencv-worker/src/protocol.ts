// Message types shared by the harness page and the classic worker. Spike only.
export type Pt = { x: number; y: number };
export type Quad = [Pt, Pt, Pt, Pt]; // tl, tr, br, bl

export type InitReq = { type: 'init'; requestId: string; url: string };
export type ApiReq = { type: 'api'; requestId: string; names: string[] };
export type ProcessReq =
  | { type: 'process'; requestId: string; mode: 'bitmap'; bitmap: ImageBitmap }
  | { type: 'process'; requestId: string; mode: 'buffer'; buffer: ArrayBuffer; width: number; height: number };
export type MemReq = { type: 'mem'; requestId: string; iterations: number; sampleEvery: number; leak: boolean; width: number; height: number; buffer: ArrayBuffer };
export type DecodeReq = { type: 'decode'; requestId: string; blob: Blob };
export type Req = InitReq | ApiReq | ProcessReq | MemReq | DecodeReq;

export type Quality = {
  laplacianVariance: number; meanGray: number; stdGray: number; glareFraction: number;
  width: number; height: number;
};

export type ProcessResult = {
  inputChecksum: number; inputWidth: number; inputHeight: number; pixelSource: 'offscreen-canvas-2d' | 'array-buffer';
  found: boolean; corners: Quad | null; areaFraction: number;
  warped: { width: number; height: number; checksum: number; buffer: ArrayBuffer } | null;
  claheChecksum: number | null; adaptiveChecksum: number | null;
  quality: Quality | null; ms: number;
};

export type Res =
  | { type: 'result'; requestId: string; ok: true; result: unknown }
  | { type: 'result'; requestId: string; ok: false; error: { name: string; message: string } };

// Simple, order-sensitive checksum used to confirm pixels survive the transfer unchanged.
export function checksum(bytes: Uint8Array | Uint8ClampedArray): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 16777619) >>> 0; }
  return h;
}
