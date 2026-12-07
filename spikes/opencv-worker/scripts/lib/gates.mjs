// Pass/fail evaluation for one harness run (results/<mode>-<browser>-<version>.json).
// Shared by scripts/summarize.mjs and tests/unit/gates.test.mjs. Pass/fail uses recorded data only:
// a check with no evidence fails (no vacuous passes).
export const REQUIRED_GATES = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'];

export function evaluateRun(r) {
  const t = r?.tests ?? {};
  const init = t.G1_init?.result ?? {};
  const bad = t.G1_init_failure_path;
  const stale = t.G1_stale_reply;
  const hard = t.G1_hard_cancel;
  const restart = t.G1_restart_after_terminate;
  const g3 = t.G3_transfer ?? {};
  const g3ok = (x) => !!(x?.ok && x.senderDetached && x.inputChecksumMatches && x.returnChecksumMatches);
  const g4 = t.G4_pipeline ?? {};
  const docs = Object.values(g4).filter((c) => c?.expectFound);
  const cornersOk = docs.length > 0 && docs.every((c) => c.found && c.maxCornerErrorPx <= 6);
  const aspectCases = docs.filter((c) => c.aspectErrorPct != null);
  const aspectOk = aspectCases.length === 3 && aspectCases.every((c) => c.aspectErrorPct <= 3);
  const noDocOk = !!(g4['no-document']?.ok && g4['no-document'].found === false);
  const api = t.G4_api?.result ?? {};
  const apiEntries = Object.entries(api);
  const apiMissing = apiEntries.filter(([, v]) => v === 'undefined').map(([k]) => k);
  const mem = t.G5_memory?.normal?.result; const leak = t.G5_memory?.leakControl?.result;
  const samples = mem?.samples ?? [];
  // Compare after the first 10 jobs (warm-up) to the end.
  const s0 = samples[1], sN = samples.at(-1);
  const heapStable = !!(mem && mem.failures === 0 && samples.length >= 3 && s0.heapBytes != null && sN.heapBytes === s0.heapBytes);
  const probeDelta = s0 && sN && typeof s0.probeOffset === 'number' && typeof sN.probeOffset === 'number' ? sN.probeOffset - s0.probeOffset : null;
  const probeStable = probeDelta === 0;
  const leakSamples = leak?.samples ?? [];
  const leakDetected = leakSamples.length >= 2 && leakSamples[0].heapBytes != null && leakSamples.at(-1).heapBytes > leakSamples[0].heapBytes;
  const g6 = t.G6_indexeddb ?? {};
  const g6ok = !!(g6.roundTrip?.pngBytesEqual && g6.roundTrip?.jpgBytesEqual && g6.afterDeleteOne?.scans === 1 && g6.afterDeleteOne?.images === 2 && g6.afterDeleteAll?.scans === 0 && g6.afterDeleteAll?.images === 0);
  const g7 = t.G7_decode ?? {};
  const fmtOk = ['image/png', 'image/jpeg', 'image/webp'].every((k) => g7[k]?.encoderProducedRequestedType && g7[k]?.main?.ok && g7[k]?.worker?.ok);
  const badOk = ['truncated-png', 'random-bytes-labelled-jpeg', 'text-file'].every((k) => g7[k] && g7[k].main?.ok === false && g7[k].worker?.ok === false);
  const wasmReqs = (r?.network ?? []).filter((n) => /\.wasm/.test(n.url)).length;
  const instantiateCalls = init.instantiateCalls ?? [];
  // H1: request A cancelled, B sent after it; A's real (completed) reply must arrive and be dropped, B must be delivered.
  const staleOk = !!(stale && stale.aSettledAs === 'Cancelled' && stale.aLateReplyArrived === true && stale.aLateReplyWorkerOk === true
    && stale.aLateReplyDropped === true && stale.bDelivered === true && stale.bOk === true && stale.bDropped === false);
  // H2: a request in flight when terminate() is called must settle with 'Cancelled'.
  const hardOk = !!(hard && hard.pendingAtTerminate >= 1 && hard.allSettled === true && hard.settledAs === 'Cancelled' && hard.pendingAfter === 0);
  const checks = {
    G1: {
      init: t.G1_init?.ok === true,
      badUrlNetworkError: bad?.ok === false && bad?.error?.name === 'NetworkError',
      staleReplyDropped: staleOk,
      hardCancelSettles: hardOk,
      restart: restart?.ok === true,
    },
    G2: {
      wasmLoadEvidence: instantiateCalls.length > 0,
      embeddedOnly: instantiateCalls.length > 0 && instantiateCalls.every((c) => c.startsWith('instantiate(ArrayBuffer')),
      noWasmRequests: wasmReqs === 0,
    },
    G3: { bitmap: g3ok(g3.bitmap), buffer: g3ok(g3.buffer) },
    G4: { corners: cornersOk, aspect: aspectOk, noDocRejected: noDocOk, apiComplete: apiEntries.length > 0 && apiMissing.length === 0 },
    G5: { heapStable, probeStable, leakControlDetected: leakDetected },
    G6: { roundTripAndDelete: g6ok },
    G7: { pngJpegWebp: fmtOk, badInputsRejected: badOk },
  };
  const gates = Object.fromEntries(Object.entries(checks).map(([k, v]) => [k, Object.values(v).every(Boolean)]));
  const failures = [];
  if (r?.done !== true) failures.push('run did not finish (done !== true)');
  for (const [g, v] of Object.entries(checks)) for (const [c, ok] of Object.entries(v)) if (!ok) failures.push(`${g}.${c}`);
  return {
    gates, checks, failures, passed: failures.length === 0,
    details: { init, bad, stale, hard, restart, g3ok, docs, aspectCases, mem, leak, probeDelta, wasmReqs, g6, g7, fmtOk, badOk, cornersOk, aspectOk, noDocOk, g6ok },
  };
}
