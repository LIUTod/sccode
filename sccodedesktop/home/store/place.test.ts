import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { servicePlace } from './place.ts';

describe('where the service listens', () => {
  it('in the home; a named pipe on Windows', () => {
    expect(servicePlace('/Users/ana/.sccode', 'darwin')).toEqual({ socket: '/Users/ana/.sccode/service.sock', lock: '/Users/ana/.sccode/service.lock' });
    expect(servicePlace('C:\\Users\\ana\\.sccode', 'win32')).toEqual({ socket: expect.stringMatching(/^\\\\\.\\pipe\\sccode-[0-9a-f]{16}$/) as string, lock: 'C:\\Users\\ana\\.sccode\\service.lock' });
  });

  it('a home too deep for a socket: the person’s own runtime folder on Linux, or said plainly when there is none', () => {
    const deep = `/home/ana/${'a'.repeat(100)}/.sccode`;
    expect(servicePlace(deep, 'linux', { XDG_RUNTIME_DIR: '/run/user/1000' }).socket).toMatch(/^\/run\/user\/1000\/sccode-[0-9a-f]{16}\.sock$/);
    expect(() => servicePlace(deep, 'linux', {})).toThrow(/too long for its socket/);
    // The same home always gets the same place, so the window and the service find each other.
    expect(servicePlace(deep, 'linux', { XDG_RUNTIME_DIR: '/run/user/1000' })).toEqual(servicePlace(deep, 'linux', { XDG_RUNTIME_DIR: '/run/user/1000' }));
  });
});

describe('the debugger of a process that speaks for the person', () => {
  // The signal another program of this user can send: without the guard Node says "Debugger listening on ws://…".
  const signalled = async (guarded: boolean): Promise<{ said: string; alive: boolean }> => {
    const place = fileURLToPath(new URL('./place.ts', import.meta.url));
    const code = `${guarded ? `const { keepDebuggerShut } = await import(${JSON.stringify(place)}); keepDebuggerShut();` : ''} setInterval(() => {}, 1000); console.log('up');`;
    // Port 0: any free one, so that two at once do not meet.
    const child = spawn(process.execPath, ['--inspect-port=0', '--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'pipe'] });
    let said = '';
    child.stderr.on('data', (chunk: Buffer) => (said += chunk.toString()));
    await new Promise((up) => child.stdout.once('data', up));
    child.kill('SIGUSR1');
    for (let waited = 0; waited < 1500 && !said.includes('listening'); waited += 50) await new Promise((later) => setTimeout(later, 50));
    const alive = child.exitCode === null && child.signalCode === null;
    child.kill('SIGKILL');
    return { said, alive };
  };

  it.skipIf(process.platform === 'win32')('stays shut when it is signalled, and the process goes on', async () => {
    expect((await signalled(false)).said).toContain('Debugger listening');
    const guarded = await signalled(true);
    expect([guarded.said.includes('Debugger listening'), guarded.alive]).toEqual([false, true]);
  });
});
