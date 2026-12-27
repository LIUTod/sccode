/** When a session did what, read off its record as it grows. */

import { describe, expect, it } from 'vitest';

import type { Fact, Line } from '@sccode/home/format';

import { joinedTracks, tracking, type TrackTurn } from './track.ts';

type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> : never) : never;
const START = Date.UTC(2026, 11, 27, 10);
/** Each line at the second given with it. */
function record() {
  const lines: Line[] = [];
  return { lines, add: (second: number, fact: Draft): void => void lines.push({ at: new Date(START + second * 1000).toISOString(), ...fact, line: lines.length } as Line) };
}
const at = (second: number): number => START + second * 1000;

describe('when a session did what', () => {
  it('each step from when it began to its result; what a script did by itself, and the list, are no steps', () => {
    const { lines, add } = record();
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(4, { kind: 'call', id: 'c1.1', tool: 'read', args: { path: '/p/src/a.ts' } });
    add(5, { kind: 'result', call: 'c1.1', ok: true });
    add(6, { kind: 'call', id: 'c1.2', tool: 'todo', args: { items: [] } });
    add(6, { kind: 'result', call: 'c1.2', ok: true });
    add(9, { kind: 'call', id: 'c1.3', tool: 'shell', args: { command: 'pnpm test\nsecond line' } });
    add(10, { kind: 'call', id: 'c1.3.1', parent: 'c1.3', tool: 'fetch', args: { url: 'https://a.test/' } });
    add(11, { kind: 'result', call: 'c1.3.1', ok: false });
    add(29, { kind: 'result', call: 'c1.3', ok: false });
    add(33, { kind: 'call', id: 'c1.4', tool: 'edit', args: { path: '/p/src/a.ts' } });
    const track = tracking('/p');
    track.read(lines);
    expect(track.since(0)).toEqual([
      {
        n: 1,
        from: at(0),
        steps: [
          { id: 'c1.1', tool: 'read', what: 'src/a.ts', at: at(4), to: at(5) },
          { id: 'c1.3', tool: 'shell', what: 'pnpm test', at: at(9), to: at(29), failed: true },
          { id: 'c1.4', tool: 'edit', what: 'src/a.ts', at: at(33) },
        ],
      },
    ]);
  });

  it('one that waited for the person began with their yes; one they refused, or stopped, has not failed', () => {
    const { lines, add } = record();
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'pnpm publish' } });
    add(61, { kind: 'gate', call: 'c1.1', allow: true, by: 'person' });
    add(70, { kind: 'result', call: 'c1.1', ok: true });
    add(71, { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'git push' } });
    add(80, { kind: 'gate', call: 'c1.2', allow: false, by: 'person' });
    add(80, { kind: 'result', call: 'c1.2', ok: false });
    add(81, { kind: 'call', id: 'c1.3', tool: 'shell', args: { command: 'sleep 9' } });
    add(83, { kind: 'result', call: 'c1.3', ok: false, stopped: 'person' });
    const track = tracking('/p');
    track.read(lines);
    expect(track.since(0)[0]!.steps).toEqual([
      { id: 'c1.1', tool: 'shell', what: 'pnpm publish', at: at(61), to: at(70), asked: at(1) },
      { id: 'c1.2', tool: 'shell', what: 'git push', at: at(80), to: at(80), asked: at(71) },
      { id: 'c1.3', tool: 'shell', what: 'sleep 9', at: at(81), to: at(83) },
    ]);
  });

  it('a turn that ends ends what was open in it; only turns that go past the time asked for are given', () => {
    const { lines, add } = record();
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'read', args: { path: 'a' } });
    add(8, { kind: 'turn-end', n: 1, reason: 'stopped', by: 'person' });
    add(20, { kind: 'turn-start', n: 2, after: 1, by: 'person' });
    const track = tracking('/p');
    track.read(lines);
    expect(track.since(0)[0]).toEqual({ n: 1, from: at(0), to: at(8), steps: [{ id: 'c1.1', tool: 'read', what: 'a', at: at(1), to: at(8) }] });
    expect(track.since(at(9)).map(({ n }) => n)).toEqual([2]);
    expect(track.since(at(8)).map(({ n }) => n)).toEqual([1, 2]);
  });

  it('one that was cut off ended with the last that is known of it, not when the session was opened again', () => {
    const { lines, add } = record();
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'read', args: { path: 'a' } });
    add(2, { kind: 'result', call: 'c1.1', ok: true });
    add(3, { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'make' } });
    // Four hours later, as the record is opened again.
    add(14_400, { kind: 'result', call: 'c1.2', ok: false, lost: true });
    add(14_400, { kind: 'turn-end', n: 1, reason: 'lost' });
    add(14_410, { kind: 'turn-start', n: 2, after: 1, by: 'person' });
    const track = tracking('/p');
    track.read(lines);
    const [first, second] = track.since(0);
    expect(first).toMatchObject({ from: at(0), to: at(3), steps: [{ to: at(2) }, { at: at(3), to: at(3) }] });
    expect(second).toMatchObject({ from: at(14_410) });
    expect(second!.to).toBeUndefined();
  });

  it('told in pieces as the record grows, and joined, it is the same as read at once', () => {
    const { lines, add } = record();
    const track = tracking('/p');
    let told: readonly TrackTurn[] = [];
    const tell = (): void => {
      track.read(lines);
      told = joinedTracks(told, track.fresh());
    };
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'read', args: { path: 'a' } });
    add(1, { kind: 'call', id: 'c1.2', tool: 'read', args: { path: 'b' } });
    tell();
    // More at once than the workbench's list of the latest holds.
    for (const n of [3, 4, 5, 6, 7]) add(2, { kind: 'call', id: `c1.${String(n)}`, tool: 'read', args: { path: String(n) } });
    add(3, { kind: 'result', call: 'c1.2', ok: true });
    tell();
    expect(track.fresh()).toEqual([]);
    add(4, { kind: 'result', call: 'c1.1', ok: false });
    add(5, { kind: 'turn-end', n: 1, reason: 'done' });
    tell();
    add(6, { kind: 'turn-start', n: 2, after: 1, by: 'person' });
    tell();
    const whole = tracking('/p');
    whole.read(lines);
    expect(told).toEqual(whole.since(0));
    expect(told[0]!.steps).toHaveLength(7);
    // The same again changes nothing, and what is older than what is known takes nothing back.
    expect(joinedTracks(told, whole.since(0))).toEqual(told);
    expect(joinedTracks(whole.since(0), [{ n: 1, from: at(0), steps: [{ id: 'c1.1', tool: 'read', what: 'a', at: at(1) }] }])).toEqual(told);
  });
});
