/** Commands and the rest of the computer: they give way to the person's programs, and a killed sccode leaves none running. A program plays it, starts commands as the shell does, and is killed. */

import { spawn } from 'node:child_process';
import { constants, getPriority } from 'node:os';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { guarded } from './guard.ts';

const usual = getPriority();
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const soon = async (holds: () => boolean, ms: number): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 50))) if (holds()) return true;
  return holds();
};

/** Starts so many commands, each guarded; gives its own number and theirs. */
const PLAYED = (commands: readonly string[]): string => `
import { spawn } from 'node:child_process';
const { guarded } = await import(${JSON.stringify(new URL('./guard.ts', import.meta.url).href)});
const pids = [];
for (const command of ${JSON.stringify(commands)}) {
  const child = spawn('/bin/sh', ['-c', command], { detached: true, stdio: 'ignore' });
  guarded(child);
  pids.push(child.pid);
}
setTimeout(() => console.log(JSON.stringify(pids)), 600);
setInterval(() => {}, 1000);`;

it('a command gives way to the person\'s programs, and so does what it starts', async () => {
  const child = spawn(process.execPath, ['-e', `setTimeout(() => console.log(require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'ignore' }).pid), 300); setTimeout(() => {}, 20000)`], { stdio: ['ignore', 'pipe', 'inherit'], detached: process.platform !== 'win32' });
  guarded(child);
  const lower = Math.max(constants.priority.PRIORITY_BELOW_NORMAL, usual);
  const its = Number(await new Promise<string>((done) => child.stdout.once('data', (chunk: Buffer) => done(chunk.toString()))));
  try {
    expect([getPriority(child.pid!), getPriority(its), getPriority()]).toEqual([lower, lower, usual]);
  } finally {
    process.kill(its, 'SIGKILL');
    child.kill('SIGKILL');
  }
});

// On Windows the system does this by itself.
describe.skipIf(process.platform === 'win32')('commands of a killed sccode', () => {
  it('end with it, those that do not listen too; one that is over is not looked for', async () => {
    const played = spawn(process.execPath, ['--input-type=module', '-e', PLAYED(['sleep 300', "trap '' TERM; while :; do sleep 0.2; done", 'exit 0'])], { stdio: ['ignore', 'pipe', 'inherit'], cwd: fileURLToPath(new URL('.', import.meta.url)) });
    const said = await new Promise<string>((done) => played.stdout.once('data', (chunk: Buffer) => done(chunk.toString())));
    const [asleep, deaf, over] = JSON.parse(said) as [number, number, number];
    expect([alive(asleep), alive(deaf), alive(over)]).toEqual([true, true, false]);
    played.kill('SIGKILL');
    expect(await soon(() => !alive(asleep), 1500)).toBe(true);
    // Asked first, ended two seconds later.
    expect(await soon(() => !alive(deaf), 5000)).toBe(true);
  }, 15_000);
});
