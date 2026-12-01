import { execSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const lockDir = resolve(import.meta.dirname, '../.generate.lock');

let acquired = false;
const startTime = Date.now();

while (!acquired && Date.now() - startTime < 30000) {
  try {
    mkdirSync(lockDir);
    acquired = true;
  } catch {
    // Wait for the concurrent generate process to finish
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
  }
}

try {
  execSync('npx prisma generate', { stdio: 'inherit' });
} finally {
  if (acquired) {
    try {
      rmSync(lockDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  }
}
