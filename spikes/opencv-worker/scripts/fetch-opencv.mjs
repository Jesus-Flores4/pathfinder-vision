// Downloads the pinned OpenCV.js builds listed in opencv-assets.json and verifies SHA-256.
// Usage:
//   node scripts/fetch-opencv.mjs            download + verify against recorded hashes
//   node scripts/fetch-opencv.mjs --record   first download only: record hashes that are still null
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'opencv-assets.json');
const record = process.argv.includes('--record');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
let failed = false;

for (const asset of manifest.assets) {
  const dest = join(root, asset.path);
  let bytes;
  try {
    bytes = await readFile(dest);
    console.log(`[${asset.version}] using existing ${asset.path}`);
  } catch {
    console.log(`[${asset.version}] downloading ${asset.url}`);
    const res = await fetch(asset.url);
    if (!res.ok) { console.error(`  HTTP ${res.status}`); failed = true; continue; }
    bytes = Buffer.from(await res.arrayBuffer());
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, bytes);
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const size = (await stat(dest)).size;
  if (asset.sha256 === null) {
    if (record) { asset.sha256 = sha256; asset.bytes = size; console.log(`  recorded sha256 ${sha256} (${size} bytes)`); }
    else { console.error(`  no recorded hash; run with --record on first download`); failed = true; }
  } else if (asset.sha256 !== sha256 || asset.bytes !== size) {
    console.error(`  MISMATCH: expected ${asset.sha256} (${asset.bytes} B), got ${sha256} (${size} B)`);
    failed = true;
  } else {
    console.log(`  OK sha256 ${sha256} (${size} bytes)`);
  }
}
if (record) await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
process.exit(failed ? 1 : 0);
