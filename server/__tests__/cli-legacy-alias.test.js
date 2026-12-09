import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

function runVersion(name) {
  // Simulate the argv seen through each package bin, including Windows shims.
  return spawnSync(process.execPath, ['--input-type=module', '-e',
    "await import('./server/cli.js')", name, '--version'], { encoding: 'utf8' });
}

it('warns only on the legacy alias and keeps version output machine-readable', () => {
  const current = runVersion('dr-claw');
  const legacy = runVersion('vibelab');
  expect(current.status).toBe(0);
  expect(legacy.status).toBe(0);
  expect(current.stderr).toBe('');
  expect(legacy.stdout).toBe(current.stdout);
  expect(legacy.stderr).toMatch(/vibelab.*deprecated.*dr-claw/i);
});
