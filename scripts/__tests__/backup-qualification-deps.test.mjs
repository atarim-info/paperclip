import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../install-backup-qualification-deps.sh', import.meta.url));
for (const mode of ['fresh', 'stale', 'resolution-fails']) {
  test(`backup dependency install ${mode}`, t => {
    const root = mkdtempSync(path.join(tmpdir(), 'paperclip-backup-install-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const bin = path.join(root, 'bin'); mkdirSync(bin);
    writeFileSync(path.join(bin, 'pnpm'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "$CALL_LOG"\ncase "$*" in\n  *--resolution-only*) [ "$MODE" != resolution-fails ] ;;\n  *--frozen-lockfile*) [ "$MODE" = fresh ] || [ -e "$STATE" ] ;;\n  *) exit 9 ;;\nesac\nstatus=$?\ncase "$*" in *--resolution-only*) [ "$status" = 0 ] && touch "$STATE" ;; esac\nexit "$status"\n`, { mode: 0o755 });
    const log = path.join(root, 'calls');
    const result = spawnSync('bash', [script], { cwd: root, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CALL_LOG: log, STATE: path.join(root, 'state'), MODE: mode }, encoding: 'utf8' });
    const calls = readFileSync(log, 'utf8').replace(/\n$/, '').split('\n');
    assert.equal(result.status, mode === 'resolution-fails' ? 1 : 0, result.stderr);
    assert.deepEqual(calls, mode === 'fresh' ? ['install --frozen-lockfile --ignore-scripts'] : [
      'install --frozen-lockfile --ignore-scripts', 'install --resolution-only --ignore-scripts --no-frozen-lockfile',
      ...(mode === 'stale' ? ['install --frozen-lockfile --ignore-scripts'] : []),
    ]);
  });
}
