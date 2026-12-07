// Verifies the OpenCV.js files in public/vendor against opencv-assets.json. Never downloads.
// Runs automatically before `npm run build` and `npm test` (prebuild / pretest).
// Exit 1 if any file is missing, unrecorded or does not match.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readManifest, verifyAsset } from './lib/assets.mjs';

// --root <dir> verifies another tree (used by the unit tests); default is this spike.
const rootArg = process.argv.indexOf('--root');
const root = rootArg > -1 ? resolve(process.argv[rootArg + 1]) : join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = await readManifest(join(root, 'opencv-assets.json'));
let failed = false;
for (const asset of manifest.assets) {
  const r = await verifyAsset(root, asset);
  if (r.status === 'ok') { console.log(`[verify-opencv] ${asset.version} OK`); continue; }
  failed = true;
  if (r.status === 'missing') console.error(`[verify-opencv] ${asset.version} MISSING ${asset.path}. Run: npm run fetch-opencv`);
  else console.error(`[verify-opencv] ${asset.version} ${r.status.toUpperCase()} ${asset.path}: expected ${asset.sha256} (${asset.bytes} B), got ${r.sha256} (${r.bytes} B)`);
}
process.exit(failed ? 1 : 0);
