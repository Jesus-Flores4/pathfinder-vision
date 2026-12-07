// Shared OpenCV.js asset helpers: hashing, verification, verified download.
// Used by fetch-opencv.mjs, verify-opencv.mjs and tests/unit/assets.test.mjs.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export async function readManifest(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

export function sha256File(path) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(path).on('error', reject).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex')));
  });
}

export function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

// Verify a file already on disk. Never downloads.
// Returns { status: 'ok' | 'missing' | 'mismatch' | 'unrecorded', sha256?, bytes? }.
export async function verifyAsset(root, asset) {
  const dest = join(root, asset.path);
  let size;
  try { size = (await stat(dest)).size; } catch { return { status: 'missing' }; }
  const sha256 = await sha256File(dest);
  if (asset.sha256 == null) return { status: 'unrecorded', sha256, bytes: size };
  if (asset.sha256 !== sha256 || asset.bytes !== size) return { status: 'mismatch', sha256, bytes: size };
  return { status: 'ok', sha256, bytes: size };
}

// Download to a temporary file next to the destination, verify it, and only then rename it into place.
// On any failure the temporary file is removed and the destination is left untouched.
// `record: true` accepts an unrecorded hash (first download only) and returns it.
export async function downloadAsset(root, asset, { fetchImpl = fetch, record = false } = {}) {
  const dest = join(root, asset.path);
  const tmp = `${dest}.${process.pid}.partial`;
  await mkdir(dirname(dest), { recursive: true });
  try {
    const res = await fetchImpl(asset.url);
    if (!res.ok) return { status: 'http-error', httpStatus: res.status };
    const bytes = Buffer.from(await res.arrayBuffer());
    await writeFile(tmp, bytes);
    const sha256 = sha256Bytes(bytes);
    const size = bytes.length;
    if (asset.sha256 == null && !record) return { status: 'unrecorded', sha256, bytes: size };
    if (asset.sha256 != null && (asset.sha256 !== sha256 || asset.bytes !== size)) return { status: 'mismatch', sha256, bytes: size };
    await rename(tmp, dest);
    return { status: asset.sha256 == null ? 'recorded' : 'ok', sha256, bytes: size };
  } finally {
    await rm(tmp, { force: true });
  }
}
