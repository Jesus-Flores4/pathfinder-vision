// M6/M7 regression tests: verified download and verify-only checks, including checksum-mismatch negatives.
// Uses synthetic bytes and a stubbed fetch. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { downloadAsset, sha256Bytes, verifyAsset } from '../../scripts/lib/assets.mjs';
import { scratch, spikeRoot } from './helpers.mjs';

const GOOD = Buffer.from('synthetic opencv.js stand-in\n');
const BAD = Buffer.from('tampered bytes\n');
const asset = (over = {}) => ({ version: 't', url: 'https://example.invalid/opencv.js', path: 'public/vendor/opencv/t/opencv.js', sha256: sha256Bytes(GOOD), bytes: GOOD.length, ...over });
const stubFetch = (body, status = 200) => async () => new Response(body, { status });
const exists = async (p) => readFile(p).then(() => true, () => false);
const leftovers = async (root) => (await readdir(join(root, 'public/vendor/opencv/t')).catch(() => [])).filter((f) => f.endsWith('.partial'));

test('verifyAsset: ok, missing, content mismatch, size mismatch', async (t) => {
  const root = await scratch(t); const a = asset(); const dest = join(root, a.path);
  assert.equal((await verifyAsset(root, a)).status, 'missing');
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, GOOD);
  assert.equal((await verifyAsset(root, a)).status, 'ok');
  await writeFile(dest, BAD);
  assert.equal((await verifyAsset(root, a)).status, 'mismatch');
  await writeFile(dest, GOOD);
  assert.equal((await verifyAsset(root, asset({ bytes: GOOD.length + 1 }))).status, 'mismatch');
});

test('downloadAsset: matching hash is moved into place, no temp file left', async (t) => {
  const root = await scratch(t); const a = asset();
  const r = await downloadAsset(root, a, { fetchImpl: stubFetch(GOOD) });
  assert.equal(r.status, 'ok');
  assert.deepEqual(await readFile(join(root, a.path)), GOOD);
  assert.deepEqual(await leftovers(root), []);
});

test('downloadAsset NEGATIVE: checksum mismatch writes nothing to the served path', async (t) => {
  const root = await scratch(t); const a = asset();
  const r = await downloadAsset(root, a, { fetchImpl: stubFetch(BAD) });
  assert.equal(r.status, 'mismatch');
  assert.equal(await exists(join(root, a.path)), false, 'tampered file must not reach public/');
  assert.deepEqual(await leftovers(root), [], 'temporary file must be removed');
});

test('downloadAsset NEGATIVE: mismatch leaves an existing good file untouched', async (t) => {
  const root = await scratch(t); const a = asset(); const dest = join(root, a.path);
  await mkdir(dirname(dest), { recursive: true }); await writeFile(dest, GOOD);
  assert.equal((await downloadAsset(root, a, { fetchImpl: stubFetch(BAD) })).status, 'mismatch');
  assert.deepEqual(await readFile(dest), GOOD);
});

test('downloadAsset NEGATIVE: HTTP error writes nothing', async (t) => {
  const root = await scratch(t); const a = asset();
  const r = await downloadAsset(root, a, { fetchImpl: stubFetch('nope', 404) });
  assert.equal(r.status, 'http-error');
  assert.equal(await exists(join(root, a.path)), false);
});

test('downloadAsset NEGATIVE: unrecorded hash is refused unless --record', async (t) => {
  const root = await scratch(t); const a = asset({ sha256: null, bytes: null });
  assert.equal((await downloadAsset(root, a, { fetchImpl: stubFetch(GOOD) })).status, 'unrecorded');
  assert.equal(await exists(join(root, a.path)), false);
  const r = await downloadAsset(root, a, { fetchImpl: stubFetch(GOOD), record: true });
  assert.equal(r.status, 'recorded');
  assert.equal(r.sha256, sha256Bytes(GOOD));
});

test('verify-opencv CLI: exit 0 when files match, exit 1 on mismatch or missing file (never downloads)', async (t) => {
  const root = await scratch(t); const a = asset(); const dest = join(root, a.path);
  await writeFile(join(root, 'opencv-assets.json'), JSON.stringify({ assets: [a] }));
  const run = () => spawnSync(process.execPath, [join(spikeRoot, 'scripts/verify-opencv.mjs'), '--root', root], { encoding: 'utf8' });
  assert.equal(run().status, 1, 'missing file must fail');
  await mkdir(dirname(dest), { recursive: true }); await writeFile(dest, GOOD);
  assert.equal(run().status, 0);
  await writeFile(dest, BAD);
  const r = run();
  assert.equal(r.status, 1, 'mismatch must fail');
  assert.match(r.stderr, /MISMATCH/);
});
