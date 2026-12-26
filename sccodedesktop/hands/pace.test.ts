import { spawn } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { atLeast } from '../limits.ts';
import { FREE_CHARACTERS, paced } from './pace.ts';

/** Prints so many MiB as fast as it can, and how much of it came, with how much of the time the thread was at it. */
async function printed(megabytes: number, work: (chunk: Buffer) => void): Promise<{ readonly bytes: number; readonly busy: number; readonly ms: number }> {
  const child = spawn(process.execPath, ['-e', `const piece = Buffer.alloc(65536, 'a line\\n'); let left = ${String(megabytes * 16)}; const more = () => { while (left > 0) { left -= 1; if (!process.stdout.write(piece)) return void process.stdout.once('drain', more); } }; more();`], { stdio: ['ignore', 'pipe', 'ignore'] });
  const pace = paced([child.stdout]);
  let bytes = 0;
  const from = performance.eventLoopUtilization();
  const began = performance.now();
  child.stdout.on('data', (chunk: Buffer) => {
    work(chunk);
    bytes += chunk.length;
    pace.took(chunk.length);
  });
  await new Promise((done) => child.on('close', done));
  return { bytes, busy: performance.eventLoopUtilization(from).utilization, ms: performance.now() - began };
}
/** Work the thread has with each piece: 2 ms. */
const work = (): void => {
  for (const until = performance.now() + 2; performance.now() < until; );
};

describe('the pace a program’s words are read at', () => {
  it('a program that prints without end has a share of the thread’s time; every word of it comes', async () => {
    const { bytes, busy } = await printed(48, work);
    expect(bytes).toBe(48 * 1024 * 1024);
    expect(busy).toBeLessThan(0.5);
  }, atLeast(30_000));

  it('one that prints no more than a build does is never made to wait', async () => {
    const held: boolean[] = [];
    const child = { pause: () => void held.push(true), resume: () => void held.push(false) } as unknown as NodeJS.ReadableStream;
    const pace = paced([child]);
    for (let left = FREE_CHARACTERS - 1; left > 0; left -= 65_536) {
      work();
      pace.took(Math.min(65_536, left));
    }
    expect(held).toEqual([]);
  });
});
