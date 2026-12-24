import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { BEAT_MS } from './marks.ts';

const folder = fileURLToPath(new URL('./styles/', import.meta.url));
const css = readdirSync(folder).filter((name) => name.endsWith('.css')).map((name) => readFileSync(`${folder}${name}`, 'utf8')).join('\n');
const ms = (time: string): number => Math.round(Number.parseFloat(time) * (time.endsWith('ms') ? 1 : 1000));

describe('marks that move without end', () => {
  it('each goes in steps of whole beats, so that all of them are drawn in the same few frames', () => {
    const endless = [...css.matchAll(/animation: (\S+) ([\d.]+m?s) ([^;]*?) ?infinite/g)];
    expect(endless.length).toBeGreaterThan(5);
    for (const [said, name, time, how] of endless) {
      const steps = Number(/^steps\((\d+)\)$/.exec(how!)?.[1]);
      expect(steps, said).toBeGreaterThan(0);
      // The steps of each part between two of its places.
      const places = [0, ...[...new RegExp(`@keyframes ${name!} \\{((?:[^{}]|\\{[^{}]*\\})*)\\}`).exec(css)![1]!.matchAll(/([\d.]+)% \{/g)].map((at) => Number(at[1])), 100];
      for (let n = 1; n < places.length; n += 1) {
        const beats = ((places[n]! - places[n - 1]!) / 100) * ms(time!) / steps / BEAT_MS;
        expect(Math.abs(beats - Math.round(beats)), `${said}: a step of ${String(beats)} beats`).toBeLessThan(0.001);
        expect(beats).toBeGreaterThan(0.9);
      }
    }
    for (const [said, delay] of css.matchAll(/\.wave i:nth-child\(\d\) \{ animation-delay: -([\d.]+s)/g)) expect(ms(delay!) % BEAT_MS, said).toBe(0);
  });
});
