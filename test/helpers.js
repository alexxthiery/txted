// Shared test helper: a temporary directory removed when the test ends.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'txted-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
