/** The person's environment: read from their shell, kept while it is new, and read again when it may no longer be. */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HandContext } from '@sccode/kernel';

import { fromRegistry, keptEnvironment, type Environment } from './environment.ts';
import { lockOf } from './lock/lock.ts';
import { placesFor, real } from './lock/places.ts';
import { takeAway } from './testing.ts';

vi.setConfig({ testTimeout: 15_000 });
const made: string[] = [];
afterAll(() => takeAway(made));

/** A shell of its own: asked as a login shell it does `start` first, then what it is given; else it only does what it is given. */
function shellThat(start: string) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-environment-')));
  made.push(root);
  const shell = join(root, 'shell');
  writeFileSync(shell, `#!/bin/sh\ncd '${root}'\nif [ "$1" = -i ]; then echo x >> read\n${start}\nexec /bin/sh -c "$4"; fi\nexec /bin/sh -c "$2"\n`);
  chmodSync(shell, 0o755);
  return { root, shell, readings: () => (existsSync(join(root, 'read')) ? readFileSync(join(root, 'read'), 'utf8').length / 2 : 0) };
}

describe.skipIf(process.platform === 'win32')('the person\'s environment, from their login shell (Windows has none)', () => {
  beforeEach(() => void vi.resetModules());
  afterEach(() => void vi.unstubAllEnvs());

  it('what stands for one that cannot be read does not make a program run as Node', async () => {
    vi.stubEnv('ELECTRON_RUN_AS_NODE', '1');
    const { personsEnvironment } = await import('./shell.ts');
    for (const shell of [shellThat('exit 1').shell, '/nowhere/shell']) {
      const env = await personsEnvironment(shell);
      expect(env['PATH']).toBe(process.env['PATH']);
      expect(env).not.toHaveProperty('ELECTRON_RUN_AS_NODE');
    }
  });

  it('a reading that failed is not kept: the next one tries again', async () => {
    const { personsEnvironment } = await import('./shell.ts');
    const { root, shell } = shellThat('[ -e ready ] || exit 1; export MINE=yes');
    expect((await personsEnvironment(shell))['MINE']).toBeUndefined();
    writeFileSync(join(root, 'ready'), '');
    expect((await personsEnvironment(shell))['MINE']).toBe('yes');
  });

  it('something a startup file leaves running holds no one up, and goes on', async () => {
    const { personsEnvironment } = await import('./shell.ts');
    const { root, shell } = shellThat('export MINE=yes; (while echo x; do sleep 0.1; done) & echo $! > helper');
    const began = Date.now();
    expect((await personsEnvironment(shell))['MINE']).toBe('yes');
    expect(Date.now() - began).toBeLessThan(5_000);
    await new Promise((wait) => setTimeout(wait, 500));
    const helper = Number(readFileSync(join(root, 'helper'), 'utf8'));
    expect(process.kill(helper, 0)).toBe(true);
    process.kill(helper, 'SIGKILL');
  });

  it('several commands at once start one reading; a program not found, and the next command looks again', async () => {
    const { shellHand } = await import('./shell.ts');
    const { root, shell, readings } = shellThat('[ -e more ] && export PATH="$PATH:$PWD/bin"');
    const project = join(root, 'project');
    mkdirSync(project);
    const lock = lockOf({ places: placesFor({ project, home: join(root, 'home') }), confinement: { kind: 'none', working: true, wrap: (argv) => [...argv] }, mode: () => 'ask', ask: async () => false });
    const hand = shellHand({ lock, project, files: join(root, 'files'), shell });
    const run = (command: string) => hand.run({ command }, { signal: new AbortController().signal, call: 'c1.1', gate: () => {}, live: () => {} } as unknown as HandContext);
    expect(await Promise.all(['echo a', 'echo b', 'echo c'].map(run))).toEqual(['a', 'b', 'c'].map((text) => ({ ok: true, text })));
    expect(readings()).toBe(1);
    // Installed meanwhile, in a folder the startup files put on PATH since.
    mkdirSync(join(root, 'bin'));
    writeFileSync(join(root, 'bin', 'sccode-new-tool'), '#!/bin/sh\necho here\n');
    chmodSync(join(root, 'bin', 'sccode-new-tool'), 0o755);
    writeFileSync(join(root, 'more'), '');
    expect((await run('sccode-new-tool')).text).toContain('exit code 127');
    expect(await run('sccode-new-tool')).toEqual({ ok: true, text: 'here' });
    await run('echo a');
    expect(readings()).toBe(2);
  });
});

describe('one that was read', () => {
  it('is served at once, and read anew behind a command when it is old; one that fails never stands for one that went well', async () => {
    let now = 0;
    const kept = keptEnvironment(() => ({ MINE: 'own' }), () => now);
    const readings: ((env: Environment | undefined) => void)[] = [];
    const read = (): Promise<Environment | undefined> => new Promise((done) => readings.push(done));
    const settled = (): Promise<void> => new Promise((wait) => setTimeout(wait, 0));
    const first = kept.now(read);
    readings[0]!({ MINE: '1' });
    expect(await first).toEqual({ MINE: '1' });
    now = 4 * 60_000;
    expect(await kept.now(read)).toEqual({ MINE: '1' });
    expect(readings).toHaveLength(1);
    now = 6 * 60_000;
    expect(await kept.now(read)).toEqual({ MINE: '1' });
    expect(await kept.now(read)).toEqual({ MINE: '1' });
    expect(readings).toHaveLength(2);
    readings[1]!(undefined);
    await settled();
    expect(await kept.now(read)).toEqual({ MINE: '1' });
    readings[2]!({ MINE: '3' });
    await settled();
    expect(await kept.now(read)).toEqual({ MINE: '3' });
    expect(readings).toHaveLength(3);
  });

  it('on Windows, PATH as the registry has it now, and then what only this process has; without an answer, none', async () => {
    const said: Readonly<Record<string, string>> = {
      HKLM: '\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\Environment\r\n    Path    REG_EXPAND_SZ    %SystemRoot%\\System32;C:\\Program Files\\Git\\cmd\r\n\r\n',
      HKCU: '\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_SZ    C:\\Users\\人\\new tool\\bin;\r\n\r\n',
    };
    const env = { SystemRoot: 'C:\\Windows', Path: 'C:\\WINDOWS\\system32\\;D:\\mine' };
    expect(await fromRegistry(env, async (key) => said[key.slice(0, 4)]!)).toEqual({ ...env, Path: 'C:\\Windows\\System32;C:\\Program Files\\Git\\cmd;C:\\Users\\人\\new tool\\bin;D:\\mine' });
    expect((await fromRegistry(env, async (key) => (key.startsWith('HKCU') ? '' : said['HKLM']!)))!['Path']).toBe('C:\\Windows\\System32;C:\\Program Files\\Git\\cmd;D:\\mine');
    expect(await fromRegistry(env, async () => '')).toBeUndefined();
  });
});
