// Summarizes results/*.json into results/summary.md with per-gate pass/fail (scripts/lib/gates.mjs).
// Exit code: 0 only if at least one run file exists and every run passes every required automated check.
// Usage: node scripts/summarize.mjs [--dir <results dir>]
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateRun } from './lib/gates.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dirArg = process.argv.indexOf('--dir');
const dir = dirArg > -1 ? resolve(process.argv[dirArg + 1]) : join(root, 'results');
const files = (await readdir(dir)).filter((f) => /^(dev|build)-.*\.json$/.test(f)).sort();
const runs = await Promise.all(files.map(async (f) => ({ file: f, ...JSON.parse(await readFile(join(dir, f), 'utf8')) })));
const MB = (b) => (b == null ? 'n/a' : (b / 1048576).toFixed(0));
const pf = (b) => (b ? 'PASS' : 'FAIL');
const lines = ['# Phase 3 raw-results summary', '', `Generated from ${files.length} run files. Pass/fail logic: \`scripts/lib/gates.mjs\`.`, ''];

lines.push('## Per run', '', '| Mode | Browser | OpenCV | G1 init | init ms | cv shape | WASM instantiation | .wasm requests | G1 bad URL → error | G1 stale reply (A cancelled, late reply dropped, B delivered) | G1 hard cancel settles pending | G1 restart | G3 bitmap | G3 buffer | G4 corners ≤6px | G4 aspect ≤3% | G4 no-doc rejected | G5 heap MB (0→200) | G5 probe Δ bytes | G5 leak control heap MB | G6 | G7 png/jpeg/webp | G7 bad inputs rejected |', '|' + '---|'.repeat(23));
const gate = {}; const failedRuns = [];
for (const r of runs) {
  const e = evaluateRun(r); const d = e.details; const t = r.tests ?? {};
  for (const [k, v] of Object.entries(e.gates)) (gate[k] ??= []).push(v);
  if (!e.passed) failedRuns.push({ file: r.file, failures: e.failures });
  const mem = d.mem; const leak = d.leak; const g3 = t.G3_transfer ?? {};
  lines.push(`| ${r.mode} | ${r.channel} ${r.browserVersion} | ${r.version} | ${pf(e.checks.G1.init)} | ${d.init.ms ?? 'n/a'} | ${d.init.shape} | ${(d.init.instantiateCalls ?? []).join(', ') || 'none recorded'} | ${d.wasmReqs} | ${d.bad?.error?.name ?? 'n/a'} | ${pf(e.checks.G1.staleReplyDropped)} | ${pf(e.checks.G1.hardCancelSettles)} (${d.hard?.settleMs ?? 'n/a'} ms) | ${pf(e.checks.G1.restart)} (${d.restart?.ms} ms) | ${pf(d.g3ok(g3.bitmap))} | ${pf(d.g3ok(g3.buffer))} | ${pf(d.cornersOk)} (max ${Math.max(...d.docs.map((c) => c.maxCornerErrorPx))}) | ${pf(d.aspectOk)} (max ${Math.max(...d.aspectCases.map((c) => c.aspectErrorPct))}%) | ${pf(d.noDocOk)} | ${MB(mem?.samples?.[0]?.heapBytes)}→${MB(mem?.samples?.at(-1)?.heapBytes)} (${mem?.failures} failures, ${Math.round(mem?.ms ?? 0)} ms) | ${d.probeDelta} | ${MB(leak?.samples?.[0]?.heapBytes)}→${MB(leak?.samples?.at(-1)?.heapBytes)} | ${pf(d.g6ok)} (persist=${d.g6.persistRequest}) | ${pf(d.fmtOk)} (AVIF encoder: ${d.g7['image/avif']?.encoderProducedRequestedType}) | ${pf(d.badOk)} |`);
}
lines.push('', '## Gates across all runs (automated scope only)', '', '| Gate | Runs passed |', '|---|---|');
for (const [k, v] of Object.entries(gate)) lines.push(`| ${k} | ${v.filter(Boolean).length}/${v.length} |`);
lines.push('', 'G7 here covers only what was automated (PNG, JPEG, WebP, invalid inputs). AVIF and HEIC were not tested, so G7 overall is partial.');

lines.push('', '## 4.13.0 vs 5.1.0 (G4)', '', '| Mode | Browser | Case | 4.13.0 found | 5.1.0 found | max corner diff px | warped size 4.13 / 5.1 | warped pixels identical | Laplacian var 4.13 / 5.1 | ms 4.13 / 5.1 |', '|' + '---|'.repeat(10));
for (const a of runs.filter((r) => r.version === '4.13.0')) {
  const b = runs.find((r) => r.version === '5.1.0' && r.mode === a.mode && r.channel === a.channel);
  if (!b || !a.tests?.G4_pipeline || !b.tests?.G4_pipeline) continue;
  for (const [id, ca] of Object.entries(a.tests.G4_pipeline)) {
    const cb = b.tests.G4_pipeline[id] ?? {};
    const diff = ca.corners && cb.corners ? Math.max(...ca.corners.map((p, i) => Math.hypot(p.x - cb.corners[i].x, p.y - cb.corners[i].y))) : null;
    lines.push(`| ${a.mode} | ${a.channel} | ${id} | ${ca.found} | ${cb.found} | ${diff?.toFixed(2) ?? 'n/a'} | ${ca.warpedSize?.join('×') ?? '-'} / ${cb.warpedSize?.join('×') ?? '-'} | ${ca.warpedChecksum === cb.warpedChecksum} | ${ca.quality?.laplacianVariance?.toFixed(1) ?? '-'} / ${cb.quality?.laplacianVariance?.toFixed(1) ?? '-'} | ${ca.ms} / ${cb.ms} |`);
  }
}
lines.push('', '## Init timing (ms, first init in page)', '');
for (const r of runs) lines.push(`- ${r.mode} ${r.channel} ${r.version}: ${r.tests?.G1_init?.result?.ms} ms; restart ${r.tests?.G1_restart_after_terminate?.ms} ms; parallel framework: "${r.tests?.G1_init?.result?.parallelFramework}"; crossOriginIsolated=${r.tests?.G1_init?.result?.crossOriginIsolated}; console errors: ${JSON.stringify(r.consoleErrors)}`);

lines.push('', '## Result', '');
if (runs.length === 0) lines.push('**FAIL**: no run files found.');
else if (failedRuns.length === 0) lines.push(`**PASS**: all ${runs.length} runs passed every required automated check.`);
else { lines.push(`**FAIL**: ${failedRuns.length} of ${runs.length} runs failed.`); for (const f of failedRuns) lines.push(`- ${f.file}: ${f.failures.join(', ')}`); }

await writeFile(join(dir, 'summary.md'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
process.exit(runs.length > 0 && failedRuns.length === 0 ? 0 : 1);
