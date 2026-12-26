/** Ending programs. */

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

it('a program that never started is ended with nothing: a signal to it would reach the program that ends it, and all in its group', () => {
  // As on a computer without git. In a process of its own, and a group: it would not be the only one to end.
  const script = `
    import { spawn } from 'node:child_process';
    import { endNow, endWhole, Round } from ${JSON.stringify(new URL('./lane.ts', import.meta.url).href)};
    const none = () => spawn('there-is-no-such-program', [], { stdio: 'ignore' }).on('error', () => console.log('not started'));
    endNow(none());
    endWhole(none());
    const round = new Round();
    round.add(none());
    await round.end('the session is closed');
    console.log('still here');`;
  const { stdout, signal, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8', detached: true } as Parameters<typeof spawnSync>[2] & { encoding: 'utf8' });
  expect({ stdout, signal }, stderr).toEqual({ stdout: 'not started\nnot started\nnot started\nstill here\n', signal: null });
});
