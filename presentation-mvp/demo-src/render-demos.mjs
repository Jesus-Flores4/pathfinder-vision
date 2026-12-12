// Renders the two synthetic demo photos (public/demo/*.jpg) from synthetic-document.html.
// Needs playwright-core and a local Chrome. playwright-core is not a dependency of this app; pass the path of an
// existing install, for example the Phase 3 spike's:
//   node demo-src/render-demos.mjs ../spikes/opencv-worker/node_modules/playwright-core/index.mjs
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pw = process.argv[2];
if (!pw) { console.error('Usage: node demo-src/render-demos.mjs <path to playwright-core/index.mjs>'); process.exit(1); }
const { chromium } = await import(pathToFileURL(resolve(pw)).href);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
  for (const [v, name] of [['a', 'demo-a-clean.jpg'], ['b', 'demo-b-challenging.jpg']]) {
    await page.goto(`${pathToFileURL(join(here, 'synthetic-document.html')).href}?v=${v}`);
    await page.screenshot({ path: join(here, '..', 'public', 'demo', name), type: 'jpeg', quality: 90 });
    console.log(`wrote public/demo/${name}`);
  }
} finally { await browser.close(); }
