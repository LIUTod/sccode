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
const stepsOf = (lines: readonly Line[]) => {
  const track = tracking('/p');
  track.read(lines);
  return track.since(0)[0]!.steps;
};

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
          // Nothing is decided of it yet.
          { id: 'c1.4', tool: 'edit', what: 'src/a.ts', at: at(33), held: [[at(33)]] },
        ],
      },
    ]);
  });

  it('one that waited for the person was held until their yes; one they refused, or stopped, has not failed', () => {
    const { lines, add } = record();
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'pnpm publish' } });
    add(61, { kind: 'gate', call: 'c1.1', allow: true, by: 'person' });
    add(70, { kind: 'result', call: 'c1.1', ok: true });
    add(71, { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'git push' } });
    add(80, { kind: 'gate', call: 'c1.2', allow: false, by: 'person' });
    add(80, { kind: 'result', call: 'c1.2', ok: false });
    add(81, { kind: 'call', id: 'c1.3', tool: 'shell', args: { command: 'sleep 9' } });
    add(81, { kind: 'gate', call: 'c1.3', allow: true, by: 'rule' });
    add(83, { kind: 'result', call: 'c1.3', ok: false, stopped: 'person', ms: 2000 });
    const track = tracking('/p');
    track.read(lines);
    expect(track.since(0)[0]!.steps).toEqual([
      { id: 'c1.1', tool: 'shell', what: 'pnpm publish', at: at(1), to: at(70), held: [[at(1), at(61)]] },
      { id: 'c1.2', tool: 'shell', what: 'git push', at: at(71), to: at(80), held: [[at(71), at(80)]] },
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

  it('the calls of one answer are written down together: each began as long before its result as it took', () => {
    const { lines, add } = record();
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    for (const [id, tool, args] of [['c1.1', 'shell', { command: 'pnpm test' }], ['c1.2', 'write', { path: 'b' }], ['c1.3', 'read', { path: 'b' }]] as const) add(1, { kind: 'call', id, tool, args });
    add(1, { kind: 'gate', call: 'c1.1', allow: true, by: 'rule' });
    add(61, { kind: 'result', call: 'c1.1', ok: true, ms: 60_000 });
    add(361, { kind: 'gate', call: 'c1.2', allow: true, by: 'person' });
    add(362, { kind: 'result', call: 'c1.2', ok: true, ms: 301_000 });
    add(363, { kind: 'result', call: 'c1.3', ok: true, ms: 1000 });
    const track = tracking('/p');
    track.read(lines);
    expect(track.since(0)[0]!.steps).toMatchObject([
      { at: at(1), to: at(61) },
      { at: at(61), to: at(362), held: [[at(61), at(361)]] },
      { at: at(362), to: at(363) },
    ]);
  });

  it('one that is under way began when its turn came, not with those before it', () => {
    const { lines, add } = record();
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'edit', args: { path: 'a' } });
    add(1, { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'make' } });
    add(9, { kind: 'result', call: 'c1.1', ok: true, ms: 8000 });
    add(9, { kind: 'gate', call: 'c1.2', allow: true, by: 'rule' });
    const track = tracking('/p');
    track.read(lines);
    expect(track.since(0)[0]!.steps).toMatchObject([{ at: at(1), to: at(9) }, { at: at(9) }]);
  });

  it('one whose turn has not come is not told: it is neither at work nor waited for', () => {
    const { lines, add } = record();
    const ids = () => stepsOf(lines).map(({ id }) => id);
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'write', args: { path: 'a' } });
    add(1, { kind: 'call', id: 'c1.2', tool: 'read', args: { path: 'a' } });
    add(1, { kind: 'call', id: 'c1.3', tool: 'shell', args: { command: 'make' } });
    add(1, { kind: 'call', id: 'c1.4', tool: 'remember', args: { note: 'a' } });
    expect(ids()).toEqual(['c1.1']);
    add(301, { kind: 'gate', call: 'c1.1', allow: true, by: 'person' });
    expect(ids()).toEqual(['c1.1']);
    // The two after it go on together.
    add(302, { kind: 'result', call: 'c1.1', ok: true, ms: 301_000 });
    expect(stepsOf(lines).slice(1)).toMatchObject([{ id: 'c1.2', at: at(302) }, { id: 'c1.3', at: at(302) }]);
    // Which of them ends first is not said beforehand.
    add(303, { kind: 'result', call: 'c1.3', ok: true });
    expect(ids()).toHaveLength(3);
    add(304, { kind: 'result', call: 'c1.2', ok: true });
    expect(stepsOf(lines)[3]).toEqual({ id: 'c1.4', tool: 'remember', what: 'a', at: at(304) });
  });

  it('one that was not run, with no word of how long it took, took no longer than from the end of what was before it', () => {
    const { lines, add } = record();
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'write', args: { path: 'a' } });
    add(1, { kind: 'call', id: 'c1.2', tool: 'edit', argsText: '{' });
    add(61, { kind: 'result', call: 'c1.1', ok: true, ms: 60_000 });
    add(61, { kind: 'result', call: 'c1.2', ok: false });
    expect(stepsOf(lines)).toMatchObject([{ at: at(1), to: at(61) }, { at: at(61), to: at(61), failed: true }]);
  });

  it('stopped while it waited for the person it never ran; nor did what was to come after it; and an answer was waited for, not worked at', () => {
    const { lines, add } = record();
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'ask', args: { question: 'Which?' } });
    add(31, { kind: 'result', call: 'c1.1', ok: true, ms: 30_000 });
    add(32, { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'npm publish' } });
    add(32, { kind: 'call', id: 'c1.3', tool: 'read', args: { path: 'a' } });
    // No decision was written: there was none.
    add(332, { kind: 'result', call: 'c1.2', ok: false, stopped: 'person', ms: 300_000 });
    add(332, { kind: 'result', call: 'c1.3', ok: false, stopped: 'person' });
    add(332, { kind: 'turn-end', n: 1, reason: 'stopped', by: 'person' });
    const track = tracking('/p');
    track.read(lines);
    expect(track.since(0)[0]!.steps).toEqual([
      { id: 'c1.1', tool: 'ask', what: 'Which?', at: at(1), to: at(31), held: [[at(1), at(31)]] },
      { id: 'c1.2', tool: 'shell', what: 'npm publish', at: at(32), to: at(332), held: [[at(32), at(332)]] },
      { id: 'c1.3', tool: 'read', what: 'a', at: at(332), to: at(332) },
    ]);
  });

  /** One call of the library, as a command makes it: written down once the command has begun. */
  const fetching = (add: (second: number, fact: Draft) => void): void => {
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: `sccode call web.fetch '{"url":"https://a.test/"}'` } });
    add(1, { kind: 'gate', call: 'c1.1', allow: true, by: 'rule', rule: 'library' });
    add(2, { kind: 'call', id: 'c1.1.1', parent: 'c1.1', tool: 'web.fetch', args: { url: 'https://a.test/' } });
  };
  it('a command that only calls the library waits for the person as what it calls does', () => {
    const { lines, add } = record();
    fetching(add);
    const step = { id: 'c1.1', tool: 'web.fetch', what: 'a.test/', at: at(1) };
    expect(stepsOf(lines)).toEqual([{ ...step, held: [[at(1)]] }]);
    add(301, { kind: 'gate', call: 'c1.1.1', allow: true, by: 'person' });
    expect(stepsOf(lines)).toEqual([{ ...step, held: [[at(1), at(301)]] }]);
    add(303, { kind: 'result', call: 'c1.1.1', ok: true, ms: 301_000 });
    add(303, { kind: 'result', call: 'c1.1', ok: true, ms: 302_000 });
    expect(stepsOf(lines)).toEqual([{ ...step, to: at(303), held: [[at(1), at(301)]] }]);
  });

  it('and is refused, or fails, as that is, whatever the command ends with', () => {
    const refused = record();
    fetching(refused.add);
    refused.add(61, { kind: 'gate', call: 'c1.1.1', allow: false, by: 'person' });
    refused.add(61, { kind: 'result', call: 'c1.1.1', ok: false, ms: 59_000 });
    refused.add(61, { kind: 'result', call: 'c1.1', ok: false, ms: 60_000 });
    expect(stepsOf(refused.lines)).toEqual([{ id: 'c1.1', tool: 'web.fetch', what: 'a.test/', at: at(1), to: at(61), held: [[at(1), at(61)]] }]);
    // Stopped while it waited: nobody is asked any more, and the lock says no.
    const stopped = record();
    fetching(stopped.add);
    stopped.add(61, { kind: 'gate', call: 'c1.1.1', allow: false, by: 'rule', rule: 'no-one-to-ask' });
    stopped.add(61, { kind: 'result', call: 'c1.1.1', ok: false, ms: 59_000 });
    stopped.add(61, { kind: 'result', call: 'c1.1', ok: false, ms: 60_000, stopped: 'person' });
    expect(stepsOf(stopped.lines)).toEqual(stepsOf(refused.lines));
    const failed = record();
    fetching(failed.add);
    failed.add(2, { kind: 'gate', call: 'c1.1.1', allow: true, by: 'rule' });
    failed.add(9, { kind: 'result', call: 'c1.1.1', ok: false, ms: 7000 });
    failed.add(9, { kind: 'result', call: 'c1.1', ok: false, ms: 8000 });
    expect(stepsOf(failed.lines)).toEqual([{ id: 'c1.1', tool: 'web.fetch', what: 'a.test/', at: at(1), to: at(9), failed: true }]);
  });

  it('a script is held where a call it made waited for the person, and at work before and after', () => {
    const { lines, add } = record();
    add(0, { kind: 'turn-start', n: 1, after: 0, by: 'person' });
    add(1, { kind: 'call', id: 'c1.1', tool: 'python', args: { code: '…' } });
    add(1, { kind: 'gate', call: 'c1.1', allow: true, by: 'rule' });
    add(5, { kind: 'call', id: 'c1.1.1', parent: 'c1.1', tool: 'web.fetch', args: {} });
    add(5, { kind: 'gate', call: 'c1.1.1', allow: true, by: 'rule' });
    add(6, { kind: 'result', call: 'c1.1.1', ok: true, ms: 1000 });
    add(10, { kind: 'call', id: 'c1.1.2', parent: 'c1.1', tool: 'mcp.a.b', args: {} });
    expect(stepsOf(lines)).toMatchObject([{ at: at(1), held: [[at(10)]] }]);
    add(70, { kind: 'gate', call: 'c1.1.2', allow: false, by: 'person' });
    add(70, { kind: 'result', call: 'c1.1.2', ok: false, ms: 60_000 });
    add(80, { kind: 'result', call: 'c1.1', ok: true, ms: 79_000 });
    expect(stepsOf(lines)).toEqual([{ id: 'c1.1', tool: 'python', at: at(1), to: at(80), held: [[at(10), at(70)]] }]);
  });

  it('a turn that is undone is no longer told, there again once the conversation goes back to it, and told in pieces likewise', () => {
    const { lines, add } = record();
    const track = tracking('/p');
    let told: readonly TrackTurn[] = [];
    const now = (): number[] => {
      track.read(lines);
      told = joinedTracks(told, track.fresh());
      expect(told).toEqual(track.since(0));
      return told.map(({ n }) => n);
    };
    for (const n of [1, 2]) {
      add(n * 10, { kind: 'turn-start', n, after: n - 1, by: 'person' });
      add(n * 10 + 1, { kind: 'call', id: `c${String(n)}.1`, tool: 'shell', args: { command: 'make' } });
      add(n * 10 + 2, { kind: 'result', call: `c${String(n)}.1`, ok: false, ms: 1000 });
      add(n * 10 + 3, { kind: 'turn-end', n, reason: 'done' });
    }
    expect(now()).toEqual([1, 2]);
    add(30, { kind: 'undo', to: 1, by: 'person' });
    expect(now()).toEqual([1]);
    add(40, { kind: 'turn-start', n: 3, after: 1, by: 'person' });
    add(41, { kind: 'turn-end', n: 3, reason: 'done' });
    expect(now()).toEqual([1, 3]);
    add(50, { kind: 'undo', to: 2, by: 'person' });
    expect(now()).toEqual([1, 2]);
    expect(told[1]!.steps).toHaveLength(1);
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
