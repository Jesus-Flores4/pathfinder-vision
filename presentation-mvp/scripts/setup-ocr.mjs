// Copies the self-hosted OCR assets from node_modules into public/vendor/tesseract/ so the site serves them itself.
// No network access: everything comes from the exact-pinned npm packages in package-lock.json
// (tesseract.js 7.0.0, tesseract.js-core 7.0.0, @tesseract.js-data/eng and /spa 1.0.0).
// Runs automatically before `npm run dev` and `npm run build`. The output folder is git-ignored.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = (...p) => join(root, 'node_modules', ...p);
const version = JSON.parse(readFileSync(nm('tesseract.js', 'package.json'), 'utf8')).version;
const out = join(root, 'public', 'vendor', 'tesseract', version);

// [source, destination relative to out]
const files = [
  [nm('tesseract.js', 'dist', 'worker.min.js'), 'worker.min.js'],
  [nm('tesseract.js', 'LICENSE.md'), 'LICENSE-tesseract.js.md'],
  // LSTM-only cores (the app uses OEM 1); tesseract.js picks one by WebAssembly feature support.
  [nm('tesseract.js-core', 'tesseract-core-lstm.wasm.js'), 'core/tesseract-core-lstm.wasm.js'],
  [nm('tesseract.js-core', 'tesseract-core-simd-lstm.wasm.js'), 'core/tesseract-core-simd-lstm.wasm.js'],
  [nm('tesseract.js-core', 'tesseract-core-relaxedsimd-lstm.wasm.js'), 'core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  [nm('tesseract.js-core', 'LICENSE'), 'core/LICENSE-tesseract.js-core'],
  // "best_int" LSTM language models (the tesseract.js default for OEM 1).
  [nm('@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'), 'lang/eng.traineddata.gz'],
  [nm('@tesseract.js-data', 'spa', '4.0.0_best_int', 'spa.traineddata.gz'), 'lang/spa.traineddata.gz'],
];

let copied = 0;
for (const [src, rel] of files) {
  if (!existsSync(src)) {
    console.error(`setup-ocr: missing ${src}\nRun "npm install" (or "npm ci") in presentation-mvp first.`);
    process.exit(1);
  }
  const dest = join(out, rel);
  if (existsSync(dest) && statSync(dest).size === statSync(src).size) continue;
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  copied++;
}
console.log(`setup-ocr: tesseract.js ${version} assets ready in public/vendor/tesseract/${version}/ (${copied} copied, ${files.length - copied} already present)`);
