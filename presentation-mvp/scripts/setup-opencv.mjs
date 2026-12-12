// Puts OpenCV.js 4.13.0 at public/vendor/opencv/4.13.0/opencv.js and verifies its SHA-256.
// Order: already present -> verify; else copy from the Phase 3 spike if present and valid; else download.
// --verify-only: only check (used before dev/build); exits 1 with instructions if missing or wrong.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const asset = JSON.parse(readFileSync(join(root, 'opencv-asset.json'), 'utf8'));
const target = join(root, asset.path);
const spikeCopy = join(root, '..', 'spikes', 'opencv-worker', 'public', 'vendor', 'opencv', asset.version, 'opencv.js');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const valid = (file) => existsSync(file) && sha(readFileSync(file)) === asset.sha256;

if (valid(target)) { console.log(`OpenCV.js ${asset.version}: present, SHA-256 verified.`); process.exit(0); }
if (process.argv.includes('--verify-only')) {
  console.error(`OpenCV.js ${asset.version} is missing or does not match the recorded SHA-256. Run: npm run setup-opencv`);
  process.exit(1);
}
mkdirSync(dirname(target), { recursive: true });
if (valid(spikeCopy)) {
  copyFileSync(spikeCopy, target);
  console.log(`OpenCV.js ${asset.version}: copied from the Phase 3 spike, SHA-256 verified.`);
  process.exit(0);
}
console.log(`Downloading ${asset.url} ...`);
const res = await fetch(asset.url);
if (!res.ok) { console.error(`Download failed: HTTP ${res.status}`); process.exit(1); }
const buf = Buffer.from(await res.arrayBuffer());
if (sha(buf) !== asset.sha256) { console.error('Downloaded file does not match the recorded SHA-256. Not installed.'); process.exit(1); }
writeFileSync(target + '.partial', buf); renameSync(target + '.partial', target);
console.log(`OpenCV.js ${asset.version}: downloaded, SHA-256 verified.`);
