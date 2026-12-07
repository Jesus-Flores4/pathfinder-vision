// Downloads the pinned OpenCV.js builds listed in opencv-assets.json and verifies SHA-256.
// A file that is already present is verified, not downloaded again.
// A download goes to a temporary file and is moved into public/ only after its hash matches.
// Usage:
//   node scripts/fetch-opencv.mjs            download missing files + verify against recorded hashes
//   node scripts/fetch-opencv.mjs --record   first download only: record hashes that are still null
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadAsset, readManifest, verifyAsset } from './lib/assets.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'opencv-assets.json');
const record = process.argv.includes('--record');
const manifest = await readManifest(manifestPath);
let failed = false; let recorded = false;

for (const asset of manifest.assets) {
  const existing = await verifyAsset(root, asset);
  if (existing.status === 'ok') { console.log(`[${asset.version}] OK existing ${asset.path} sha256 ${existing.sha256}`); continue; }
  if (existing.status === 'mismatch') {
    console.error(`[${asset.version}] MISMATCH in existing ${asset.path}: expected ${asset.sha256} (${asset.bytes} B), got ${existing.sha256} (${existing.bytes} B). Delete the file and re-run.`);
    failed = true; continue;
  }
  if (existing.status === 'unrecorded') {
    console.error(`[${asset.version}] ${asset.path} exists but no hash is recorded. Delete it and re-run with --record.`);
    failed = true; continue;
  }
  console.log(`[${asset.version}] downloading ${asset.url}`);
  const r = await downloadAsset(root, asset, { record });
  if (r.status === 'ok') console.log(`  OK sha256 ${r.sha256} (${r.bytes} bytes)`);
  else if (r.status === 'recorded') { asset.sha256 = r.sha256; asset.bytes = r.bytes; recorded = true; console.log(`  recorded sha256 ${r.sha256} (${r.bytes} bytes)`); }
  else if (r.status === 'http-error') { console.error(`  HTTP ${r.httpStatus}; nothing written`); failed = true; }
  else if (r.status === 'unrecorded') { console.error('  no recorded hash; run with --record on first download. Nothing written.'); failed = true; }
  else { console.error(`  MISMATCH: expected ${asset.sha256} (${asset.bytes} B), got ${r.sha256} (${r.bytes} B). Download discarded; nothing written.`); failed = true; }
}
if (record && recorded) await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
process.exit(failed ? 1 : 0);
