// G2 static inspection: does each opencv.js embed its WebAssembly, or reference a separate .wasm?
// Also reports wrapper and threading hints. Output: results/g2-static.json
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(join(root, 'opencv-assets.json'), 'utf8'));
const out = {};

const count = (s, re) => (s.match(re) || []).length;

for (const a of manifest.assets) {
  const src = await readFile(join(root, a.path), 'latin1');
  // Find the largest base64 data URI and check whether it decodes to a WASM module (magic \0asm).
  let largestDataUri = null;
  const re = /data:application\/octet-stream;base64,([A-Za-z0-9+/=]+)/g;
  for (let m; (m = re.exec(src));) {
    if (!largestDataUri || m[1].length > largestDataUri.length) largestDataUri = m[1];
  }
  let embeddedWasm = null;
  if (largestDataUri) {
    const head = Buffer.from(largestDataUri.slice(0, 16), 'base64');
    embeddedWasm = {
      base64Chars: largestDataUri.length,
      approxBytes: Math.floor(largestDataUri.length * 3 / 4),
      magic: [...head.subarray(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join(' '),
      isWasm: head[0] === 0x00 && head[1] === 0x61 && head[2] === 0x73 && head[3] === 0x6d,
    };
  }
  out[a.version] = {
    bytes: src.length,
    embeddedWasm,
    wasmFileNameRefs: [...new Set(src.match(/["'][\w.-]*\.wasm["']/g) || [])],
    hints: {
      instantiateStreaming: count(src, /instantiateStreaming/g),
      SharedArrayBuffer: count(src, /SharedArrayBuffer/g),
      pthreadOrWorkerPool: count(src, /PThread|pthread_create|allocateUnusedWorker/g),
      ENVIRONMENT_IS_WORKER: count(src, /ENVIRONMENT_IS_WORKER/g),
      importScripts: count(src, /importScripts/g),
      umdWorkerBranch: (src.match(/typeof\s+importScripts\s*===?\s*['"]function['"][^\n]{0,160}/) || [null])[0],
      onRuntimeInitialized: count(src, /onRuntimeInitialized/g),
    },
    headSample: src.slice(0, 300),
    tailSample: src.slice(-600),
  };
}
await writeFile(join(root, 'results', 'g2-static.json'), JSON.stringify(out, null, 2) + '\n');
for (const [v, r] of Object.entries(out)) {
  console.log(`== ${v}: ${r.bytes} bytes`);
  console.log('  embedded wasm:', JSON.stringify(r.embeddedWasm));
  console.log('  .wasm filename refs:', r.wasmFileNameRefs);
  console.log('  hints:', JSON.stringify(r.hints, null, 0));
}
