// Summarizes results/*.json into results/summary.md with per-gate pass/fail against the criteria
// in research/phase-3-compatibility-results.md. Pass/fail is computed only from recorded data.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'results');
const files = (await readdir(dir)).filter((f) => /^(dev|build)-.*\.json$/.test(f)).sort();
const runs = await Promise.all(files.map(async (f) => JSON.parse(await readFile(join(dir, f), 'utf8'))));
const MB = (b) => (b == null ? 'n/a' : (b / 1048576).toFixed(0));
const pf = (b) => (b ? 'PASS' : 'FAIL');
const lines = ['# Phase 3 raw-results summary', '', `Generated from ${files.length} run files.`, ''];

lines.push('## Per run', '', '| Mode | Browser | OpenCV | G1 init | init ms | cv shape | WASM instantiation | .wasm requests | G1 bad URL → error | G1 restart | G3 bitmap | G3 buffer | G4 corners ≤6px | G4 aspect ≤3% | G4 no-doc rejected | G5 heap MB (0→200) | G5 probe Δ bytes | G5 leak control heap MB | G6 | G7 png/jpeg/webp | G7 bad inputs rejected |', '|' + '---|'.repeat(22));
const gate = {};
for (const r of runs) {
  const t = r.tests ?? {};
  const init = t.G1_init?.result ?? {};
  const bad = t.G1_init_failure_path;
  const g3 = t.G3_transfer ?? {};
  const g3ok = (x) => x?.ok && x.senderDetached && x.inputChecksumMatches && x.returnChecksumMatches;
  const g4 = t.G4_pipeline ?? {};
  const docs = Object.values(g4).filter((c) => c.expectFound);
  const cornersOk = docs.length > 0 && docs.every((c) => c.found && c.maxCornerErrorPx <= 6);
  const aspectCases = docs.filter((c) => c.aspectErrorPct != null);
  const aspectOk = aspectCases.length === 3 && aspectCases.every((c) => c.aspectErrorPct <= 3);
  const noDocOk = g4['no-document']?.ok && g4['no-document'].found === false;
  const api = t.G4_api?.result ?? {};
  const apiMissing = Object.entries(api).filter(([, v]) => v === 'undefined').map(([k]) => k);
  const mem = t.G5_memory?.normal?.result; const leak = t.G5_memory?.leakControl?.result;
  const s0 = mem?.samples?.[1], sN = mem?.samples?.at(-1); // compare after first 10 jobs (warm-up) to end
  const heapStable = mem && mem.failures === 0 && mem.samples.at(-1).heapBytes === mem.samples[1].heapBytes;
  const probeDelta = s0 && sN ? sN.probeOffset - s0.probeOffset : null;
  const leakDetected = leak && leak.samples.at(-1).heapBytes > leak.samples[0].heapBytes;
  const g6 = t.G6_indexeddb ?? {};
  const g6ok = g6.roundTrip?.pngBytesEqual && g6.roundTrip?.jpgBytesEqual && g6.afterDeleteOne?.scans === 1 && g6.afterDeleteOne?.images === 2 && g6.afterDeleteAll?.scans === 0 && g6.afterDeleteAll?.images === 0;
  const g7 = t.G7_decode ?? {};
  const fmtOk = ['image/png', 'image/jpeg', 'image/webp'].every((k) => g7[k]?.encoderProducedRequestedType && g7[k]?.main?.ok && g7[k]?.worker?.ok);
  const badOk = ['truncated-png', 'random-bytes-labelled-jpeg', 'text-file'].every((k) => g7[k] && !g7[k].main?.ok && !g7[k].worker?.ok);
  const wasmReqs = (r.network ?? []).filter((n) => /\.wasm/.test(n.url)).length;
  const row = {
    G1: t.G1_init?.ok === true && bad?.ok === false && bad?.error?.name === 'NetworkError' && t.G1_restart_after_terminate?.ok === true,
    G2: wasmReqs === 0 && (init.instantiateCalls ?? []).every((c) => c.startsWith('instantiate(ArrayBuffer')),
    G3: g3ok(g3.bitmap) && g3ok(g3.buffer),
    G4: cornersOk && aspectOk && noDocOk && apiMissing.length === 0,
    G5: heapStable && leakDetected,
    G6: !!g6ok, G7: fmtOk && badOk,
  };
  for (const [k, v] of Object.entries(row)) (gate[k] ??= []).push(v);
  lines.push(`| ${r.mode} | ${r.channel} ${r.browserVersion} | ${r.version} | ${pf(t.G1_init?.ok)} | ${init.ms ?? 'n/a'} | ${init.shape} | ${(init.instantiateCalls ?? []).join(', ')} | ${wasmReqs} | ${bad?.error?.name ?? 'n/a'} | ${pf(t.G1_restart_after_terminate?.ok)} (${t.G1_restart_after_terminate?.ms} ms, stale dropped: ${t.G1_restart_after_terminate?.staleReplyDropped}) | ${pf(g3ok(g3.bitmap))} | ${pf(g3ok(g3.buffer))} | ${pf(cornersOk)} (max ${Math.max(...docs.map((c) => c.maxCornerErrorPx))}) | ${pf(aspectOk)} (max ${Math.max(...aspectCases.map((c) => c.aspectErrorPct))}%) | ${pf(noDocOk)} | ${MB(mem?.samples?.[0]?.heapBytes)}→${MB(mem?.samples?.at(-1)?.heapBytes)} (${mem?.failures} failures, ${Math.round(mem?.ms ?? 0)} ms) | ${probeDelta} | ${MB(leak?.samples?.[0]?.heapBytes)}→${MB(leak?.samples?.at(-1)?.heapBytes)} | ${pf(g6ok)} (persist=${g6.persistRequest}) | ${pf(fmtOk)} (AVIF encoder: ${g7['image/avif']?.encoderProducedRequestedType}) | ${pf(badOk)} |`);
}
lines.push('', '## Gates across all runs (automated scope only)', '', '| Gate | Runs passed |', '|---|---|');
for (const [k, v] of Object.entries(gate)) lines.push(`| ${k} | ${v.filter(Boolean).length}/${v.length} |`);

// 4.13.0 vs 5.1.0 comparison (same browser + mode).
lines.push('', '## 4.13.0 vs 5.1.0 (G4)', '', '| Mode | Browser | Case | 4.13.0 corners | 5.1.0 corners | max corner diff px | warped size 4.13 / 5.1 | warped pixels identical | Laplacian var 4.13 / 5.1 | ms 4.13 / 5.1 |', '|' + '---|'.repeat(10));
for (const a of runs.filter((r) => r.version === '4.13.0')) {
  const b = runs.find((r) => r.version === '5.1.0' && r.mode === a.mode && r.channel === a.channel);
  if (!b) continue;
  for (const [id, ca] of Object.entries(a.tests.G4_pipeline)) {
    const cb = b.tests.G4_pipeline[id];
    const diff = ca.corners && cb.corners ? Math.max(...ca.corners.map((p, i) => Math.hypot(p.x - cb.corners[i].x, p.y - cb.corners[i].y))) : null;
    lines.push(`| ${a.mode} | ${a.channel} | ${id} | ${ca.found} | ${cb.found} | ${diff?.toFixed(2) ?? 'n/a'} | ${ca.warpedSize?.join('×') ?? '-'} / ${cb.warpedSize?.join('×') ?? '-'} | ${ca.warpedChecksum === cb.warpedChecksum} | ${ca.quality?.laplacianVariance?.toFixed(1) ?? '-'} / ${cb.quality?.laplacianVariance?.toFixed(1) ?? '-'} | ${ca.ms} / ${cb.ms} |`);
  }
}
lines.push('', '## Init timing (ms, first init in page)', '');
for (const r of runs) lines.push(`- ${r.mode} ${r.channel} ${r.version}: ${r.tests.G1_init?.result?.ms} ms; restart ${r.tests.G1_restart_after_terminate?.ms} ms; parallel framework: "${r.tests.G1_init?.result?.parallelFramework}"; crossOriginIsolated=${r.tests.G1_init?.result?.crossOriginIsolated}; console errors: ${JSON.stringify(r.consoleErrors)}`);
await writeFile(join(dir, 'summary.md'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
