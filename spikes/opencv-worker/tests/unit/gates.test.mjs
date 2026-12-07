// H1/H2/H3/M1/M2 regression tests for the pass/fail logic and the summarizer's exit code.
// Fixture: a real passing run (tests/fixtures/passing-run.json, copied from results/build-chrome-4.13.0.json).
// Each negative test breaks one piece of evidence and checks that the matching gate fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { evaluateRun } from '../../scripts/lib/gates.mjs';
import { scratch, spikeRoot } from './helpers.mjs';

const base = () => JSON.parse(readFileSync(join(spikeRoot, 'tests/fixtures/passing-run.json'), 'utf8'));
const failsOnly = (run, gate, check) => {
  const e = evaluateRun(run);
  assert.equal(e.passed, false);
  assert.equal(e.gates[gate], false, `${gate} should fail`);
  if (check) assert.ok(e.failures.includes(`${gate}.${check}`), `expected ${gate}.${check} in ${e.failures}`);
  for (const [g, ok] of Object.entries(e.gates)) if (g !== gate) assert.equal(ok, true, `${g} should be unaffected`);
};

test('real passing run passes every gate', () => {
  const e = evaluateRun(base());
  assert.deepEqual(e.failures, []);
  assert.equal(e.passed, true);
});

test('NEGATIVE run not finished fails', () => {
  const r = base(); r.done = false;
  assert.ok(evaluateRun(r).failures.some((f) => f.startsWith('run did not finish')));
});

test('NEGATIVE H1: stale reply delivered instead of dropped fails G1', () => {
  const r = base(); r.tests.G1_stale_reply.aSettledAs = 'result'; r.tests.G1_stale_reply.aLateReplyDropped = false;
  failsOnly(r, 'G1', 'staleReplyDropped');
});

test('NEGATIVE H1: late reply never arrived fails G1 (no vacuous pass)', () => {
  const r = base(); r.tests.G1_stale_reply.aLateReplyArrived = false; r.tests.G1_stale_reply.aLateReplyWorkerOk = null;
  failsOnly(r, 'G1', 'staleReplyDropped');
});

test('NEGATIVE H1: newer request B dropped fails G1', () => {
  const r = base(); r.tests.G1_stale_reply.bDropped = true;
  failsOnly(r, 'G1', 'staleReplyDropped');
});

test('NEGATIVE H1: missing stale-reply test fails G1', () => {
  const r = base(); delete r.tests.G1_stale_reply;
  failsOnly(r, 'G1', 'staleReplyDropped');
});

test('NEGATIVE H2: request not settled by terminate() fails G1', () => {
  const r = base(); r.tests.G1_hard_cancel.allSettled = false; r.tests.G1_hard_cancel.settledAs = 'not settled within 2 s';
  failsOnly(r, 'G1', 'hardCancelSettles');
});

test('NEGATIVE H2: nothing pending at terminate() fails G1 (test must exercise the case)', () => {
  const r = base(); r.tests.G1_hard_cancel.pendingAtTerminate = 0;
  failsOnly(r, 'G1', 'hardCancelSettles');
});

test('NEGATIVE M1: no WebAssembly load evidence fails G2', () => {
  const r = base(); r.tests.G1_init.result.instantiateCalls = [];
  failsOnly(r, 'G2', 'wasmLoadEvidence');
});

test('NEGATIVE M1: separate .wasm request fails G2', () => {
  const r = base(); r.network.push({ url: '/vendor/opencv/4.13.0/opencv_js.wasm', status: 200, contentType: 'application/wasm' });
  failsOnly(r, 'G2', 'noWasmRequests');
});

test('NEGATIVE M2: allocation probe moved fails G5 even with a flat heap', () => {
  const r = base(); r.tests.G5_memory.normal.result.samples.at(-1).probeOffset += 4096;
  failsOnly(r, 'G5', 'probeStable');
});

test('NEGATIVE M2: missing probe data fails G5', () => {
  const r = base(); for (const s of r.tests.G5_memory.normal.result.samples) delete s.probeOffset;
  failsOnly(r, 'G5', 'probeStable');
});

test('NEGATIVE G5: leak control that shows no growth fails G5', () => {
  const r = base(); const s = r.tests.G5_memory.leakControl.result.samples; s.at(-1).heapBytes = s[0].heapBytes;
  failsOnly(r, 'G5', 'leakControlDetected');
});

test('NEGATIVE G4: empty API result fails G4', () => {
  const r = base(); r.tests.G4_api.result = {};
  failsOnly(r, 'G4', 'apiComplete');
});

test('NEGATIVE H3: summarize exits 1 when a run fails, 0 when all pass, 1 when there are no runs', async (t) => {
  const dir = await scratch(t);
  const run = () => spawnSync(process.execPath, [join(spikeRoot, 'scripts/summarize.mjs'), '--dir', dir], { encoding: 'utf8' });
  assert.equal(run().status, 1, 'no run files must fail');
  await writeFile(join(dir, 'dev-chrome-4.13.0.json'), JSON.stringify(base()));
  assert.equal(run().status, 0, 'passing run must exit 0');
  const broken = base(); broken.tests.G1_init.result.instantiateCalls = [];
  await writeFile(join(dir, 'dev-chrome-5.1.0.json'), JSON.stringify(broken));
  const r = run();
  assert.equal(r.status, 1, 'one failing run must exit 1');
  assert.match(r.stdout, /FAIL.*1 of 2 runs failed/);
  assert.match(r.stdout, /G2\.wasmLoadEvidence/);
});
