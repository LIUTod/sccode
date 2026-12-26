import { transcript } from '@sccode/session/transcript';
import { describe, expect, it } from 'vitest';

import { atLeast } from '../../../../limits.ts';
import { transcriptOf } from './steady.ts';
import type { Line } from './store.ts';

let line = 0;
const at = (n: number): string => new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString();
const fact = (body: Record<string, unknown>): Line => ({ line: (line += 1), at: at(line), ...body }) as unknown as Line;
const turn = (n: number, after: number, words: string): Line[] => [fact({ kind: 'turn-start', n, after, by: 'person' }), fact({ kind: 'said', who: 'person', text: words }), fact({ kind: 'said', who: 'agent', parts: [{ type: 'text', text: `Answer ${words}` }] }), fact({ kind: 'turn-end', reason: 'done' })];

describe('the record, read once a line', () => {
  it('the same as reading it whole; the turns that ended keep their objects as lines are added', () => {
    let lines: Line[] = [fact({ kind: 'session', id: 's' }), ...turn(1, 0, 'one'), ...turn(2, 1, 'two')];
    const first = transcriptOf(lines);
    expect(transcriptOf(lines)).toBe(first);
    lines = [...lines, fact({ kind: 'turn-start', n: 3, after: 2, by: 'person' })];
    const second = transcriptOf(lines);
    expect(second).toEqual(transcript(lines));
    expect(second.turns[0]).toBe(first.turns[0]);
    expect(second.turns[1]).toBe(first.turns[1]);
    // The running turn is new each time: it changes.
    lines = [...lines, fact({ kind: 'said', who: 'person', text: 'three' })];
    const third = transcriptOf(lines);
    expect(third.turns[2]).not.toBe(second.turns[2]);
    expect(third).toEqual(transcript(lines));
  });

  it('in the running turn, what is settled stays the same: words said, steps that came back', () => {
    let lines: Line[] = [
      fact({ kind: 'session', id: 'u' }),
      fact({ kind: 'turn-start', n: 1, after: 0, by: 'person' }),
      fact({ kind: 'said', who: 'person', text: 'go' }),
      fact({ kind: 'call', id: 'c1.1', tool: 'read', args: {} }),
      fact({ kind: 'result', call: 'c1.1', ok: true, text: 'a' }),
      fact({ kind: 'said', who: 'agent', parts: [{ type: 'text', text: 'Next.' }] }),
      fact({ kind: 'call', id: 'c1.2', tool: 'read', args: {} }),
    ];
    const first = transcriptOf(lines).turns[0]!;
    lines = [...lines, fact({ kind: 'result', call: 'c1.2', ok: true, text: 'b' })];
    const second = transcriptOf(lines).turns[0]!;
    expect(second).toEqual(transcript(lines).turns[0]);
    expect(second.items.map((item, at) => item === first.items[at])).toEqual([true, true, true, false]);
  });

  it('turns undone leave; one shown again after another branch is the same', () => {
    let lines: Line[] = [fact({ kind: 'session', id: 't' }), ...turn(1, 0, 'one'), ...turn(2, 1, 'two')];
    const before = transcriptOf(lines);
    lines = [...lines, fact({ kind: 'undo', to: 1, restored: [] })];
    expect(transcriptOf(lines).turns).toEqual([before.turns[0]]);
    lines = [...lines, ...turn(3, 1, 'other')];
    const after = transcriptOf(lines);
    expect(after.turns.map((one) => one.n)).toEqual([1, 3]);
    expect(after.turns[0]).toBe(before.turns[0]);
    expect(after).toEqual(transcript(lines));
  });

  it('line by line it is the same as the record read whole, whatever comes', () => {
    // Turns, steps within steps, a handoff, undos, a turn asked again, a result that comes after its turn: at every
    // length, against the reading of the whole.
    let seed = 7;
    const chance = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n;
    for (let round = 0; round < 200; round += 1) {
      let lines: Line[] = [fact({ kind: 'session', id: `r${String(round)}` })];
      const starts: number[] = [];
      let [n, standing, call, running] = [0, 0, 0, false];
      const open: string[] = [];
      const add = (one: Record<string, unknown>): void => {
        lines = [...lines, fact(one)];
        const [steady, whole] = [transcriptOf(lines), transcript(lines)];
        expect(steady).toEqual(whole);
      };
      for (let k = 0; k < 60; k += 1) {
        const what = chance(10);
        if (!running) {
          if (what < 2 && starts.length > 1) {
            standing = starts[chance(starts.length)]! - 1;
            add({ kind: 'undo', to: Math.max(0, standing), restored: [] });
            standing = Math.max(0, standing);
          } else if (what === 3) add({ kind: 'restore', by: 'person', changed: [{ path: `f${String(chance(2))}`, before: `files/${String(chance(2))}`, after: `files/${String(chance(3))}` }] });
          else if (what < 3 && open.length > 0) add({ kind: 'result', call: open.pop(), ok: true, text: 'late' });
          else {
            n += 1;
            add({ kind: 'turn-start', n, after: standing, by: 'person', ...(what === 9 ? { again: standing } : {}) });
            starts.push(n);
            standing = n;
            running = true;
          }
        } else if (what < 4) {
          call += 1;
          const id = `c${String(n)}.${String(call)}`;
          add({ kind: 'call', id, tool: 'shell', args: {}, ...(what === 0 && open.length > 0 ? { parent: open.at(-1) } : {}) });
          open.push(id);
        } else if (what < 6 && open.length > 0) add({ kind: 'result', call: open.splice(chance(open.length), 1)[0], ok: what === 4, text: 'x', changed: [{ path: `f${String(chance(3))}` }] });
        else if (what === 6) add({ kind: 'said', who: 'agent', parts: [{ type: 'text', text: 'Words.' }] });
        else if (what === 7) add({ kind: 'forgot', note: 'N', by: 'agent' });
        else if (what === 8) add({ kind: 'model', in: 10, out: 2 });
        else {
          add({ kind: 'turn-end', n, reason: chance(3) === 0 ? 'failed' : 'done' });
          running = false;
        }
      }
    }
  }, atLeast(30_000));

  it('a line in a long record reads only the turn it is in', () => {
    let reads = 0;
    const counted = (one: Line): Line => new Proxy(one, { get: (of, key) => (key === 'kind' && (reads += 1), Reflect.get(of, key)) });
    let lines: Line[] = [counted(fact({ kind: 'session', id: 'long' }))];
    for (let n = 1; n <= 200; n += 1) lines = [...lines, ...[fact({ kind: 'turn-start', n, after: n - 1, by: 'person' }), fact({ kind: 'said', who: 'person', text: 'go' }), fact({ kind: 'turn-end', n, reason: 'done' })].map(counted)];
    transcriptOf(lines);
    lines = [...lines, counted(fact({ kind: 'turn-start', n: 201, after: 200, by: 'person' }))];
    transcriptOf(lines);
    reads = 0;
    lines = [...lines, counted(fact({ kind: 'said', who: 'person', text: 'more' }))];
    expect(transcriptOf(lines).turns).toHaveLength(201);
    expect(reads).toBeLessThan(60);
  });
});
