// Unit-test scratch space inside the spike (git-ignored test-tmp/), removed after each test.
import { mkdir, rm, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const spikeRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let n = 0;
export async function scratch(t) {
  const dir = join(spikeRoot, 'test-tmp', `${process.pid}-${++n}`);
  await mkdir(dir, { recursive: true });
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
    await rmdir(join(spikeRoot, 'test-tmp')).catch(() => {}); // only succeeds if empty
  });
  return dir;
}
