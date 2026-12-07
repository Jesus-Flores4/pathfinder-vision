// Runs the harness in the locally installed Chrome and Edge (playwright-core, no browser downloads),
// against both the Vite dev server and the production build (vite preview), for each OpenCV.js version.
// Writes results/<mode>-<browser>-<version>.json and results/summary.json. Exits 1 if any run did not complete.
import { spawn } from 'node:child_process';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const resultsDir = join(root, 'results');
await mkdir(resultsDir, { recursive: true });
const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const only = process.argv.slice(2); // optional filters, e.g. "dev" "chrome" "4.13.0"

const MODES = [
  { mode: 'dev', args: ['--port', '5173', '--strictPort'], url: 'http://localhost:5173/' },
  { mode: 'build', args: ['preview', '--port', '4173', '--strictPort'], url: 'http://localhost:4173/', build: true },
];
const BROWSERS = ['chrome', 'msedge'];
const VERSIONS = ['4.13.0', '5.1.0'];
const want = (x) => only.length === 0 || only.includes(x);

function runNode(args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, args, { cwd: root, stdio: 'inherit', ...opts });
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`exit ${code}`))));
  });
}

async function startServer(m) {
  const p = spawn(process.execPath, [viteBin, ...m.args], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(m.url); if (r.ok) return p; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  p.kill(); throw new Error(`server did not start: ${out}`);
}

const summary = [];
for (const m of MODES.filter((x) => want(x.mode))) {
  if (m.build) await runNode([viteBin, 'build']);
  const server = await startServer(m);
  try {
    for (const channel of BROWSERS.filter(want)) {
      const browser = await chromium.launch({ channel, headless: true });
      try {
        for (const v of VERSIONS.filter(want)) {
          const page = await browser.newPage();
          const net = [];
          page.on('response', (r) => {
            const u = r.url();
            if (/opencv\.js|\.wasm|worker/i.test(u)) net.push({ url: u.replace(m.url, '/'), status: r.status(), contentType: r.headers()['content-type'] ?? null });
          });
          const consoleErrors = [];
          page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
          page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
          const t0 = Date.now();
          await page.goto(`${m.url}?v=${v}`);
          let res;
          try {
            await page.waitForFunction(() => window.__results?.done === true, null, { timeout: 15 * 60 * 1000, polling: 500 });
            res = await page.evaluate(() => window.__results);
          } catch (e) {
            res = { done: false, timeoutError: String(e), partial: await page.evaluate(() => window.__results ?? null) };
          }
          const browserVersion = browser.version();
          const record = { mode: m.mode, channel, browserVersion, version: v, wallMs: Date.now() - t0, network: net, consoleErrors, ...res };
          const file = join(resultsDir, `${m.mode}-${channel}-${v}.json`);
          await writeFile(file, JSON.stringify(record, null, 2) + '\n');
          const t = res.tests ?? res.partial?.tests ?? {};
          summary.push({ mode: m.mode, channel, browserVersion, version: v, done: !!res.done, init: t.G1_init?.ok ?? false, harnessErrors: (res.errors ?? []).length, consoleErrors: consoleErrors.length, file: file.replace(root, '.') });
          console.log(`${m.mode} ${channel} ${browserVersion} ${v}: done=${!!res.done} init=${t.G1_init?.ok} (${Date.now() - t0} ms)`);
          await page.close();
        }
      } finally { await browser.close(); }
    }
  } finally { server.kill(); }
}
await writeFile(join(resultsDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
// Exit nonzero if no run executed or any run did not finish, failed to initialize or hit a harness error.
// Per-gate pass/fail is enforced afterwards by scripts/summarize.mjs (also nonzero on failure).
const bad = summary.filter((s) => !s.done || !s.init || s.harnessErrors > 0);
if (summary.length === 0) { console.error('No runs matched the filters.'); process.exit(1); }
if (bad.length) { console.error(`${bad.length} run(s) did not complete cleanly:`, bad.map((s) => s.file).join(', ')); process.exit(1); }
