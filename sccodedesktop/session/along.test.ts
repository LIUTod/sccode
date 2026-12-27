/**
 * What is read of a record while it grows is what is read of the whole of it: line after line, whatever is in it.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { check, rebuild, rebuilding, upTo, type Line, type Read } from '@sccode/home/format';

import { lastNote, copyNews } from './copies.ts';
import { byHandIn, byHandNews, byHandSince } from './byhand.ts';
import { exportMarkdown } from './export.ts';
import { goalOf, used } from './goal.ts';
import { commandNews, commandsOn } from './owncommands.ts';
import { forSpeaker } from './speaker.ts';
import { putBackNews } from './takeback.ts';
import { transcript } from './transcript.ts';
import { chainOf, programSaid, restoresOn, standingTurns, standsAt, turnsBetween } from './undo.ts';

/** One thing that comes next in a record, by what it is and two numbers it goes by. */
type Step = readonly [what: (typeof STEPS)[number], a: number, b: number];
const STEPS = ['turn', 'turn', 'turn', 'step', 'step', 'step', 'step', 'words', 'end', 'end', 'undo', 'forgot', 'model', 'model-next', 'restore', 'edit', 'command', 'command-end', 'told', 'goal', 'copy', 'inside', 'loose', 'odd'] as const;
const MODELS = ['one (m1)', 'two (m2) thinking=high', 'one (m1) thinking=low'];

/**
 * A record of these, held together as sccode writes one, but for `odd`: lines that belong nowhere. `parent`: it goes on
 * from that session. A step is an answer with its calls and their results, some never written.
 */
function recordOf(steps: readonly Step[], id = 's1', parent?: { readonly session: string; readonly turn: number; readonly line?: number }): Line[] {
  const lines: Line[] = [];
  let ms = Date.UTC(2026, 0, 1);
  const add = (fact: Record<string, unknown>): number => lines.push({ at: new Date((ms += 1000)).toISOString(), ...fact, line: lines.length } as unknown as Line) - 1;
  add({ kind: 'session', format: 1, id, project: '/p', app: 'test', parent: null, from: parent === undefined ? null : parent });
  let [last, stands, k, runs] = [parent?.turn ?? 0, 0, 0, 0];
  let open: number | undefined;
  const calls: string[] = [];
  const end = (): void => void (open === undefined || (add({ kind: 'turn-end', n: open, reason: 'done' }), (open = undefined)));
  for (const [what, a, b] of steps) {
    const path = `/p/f${String(b % 3)}`;
    const change = [{ path, ...(a % 3 === 0 ? {} : { before: `files/${String(a % 4)}` }), ...(b % 4 === 0 ? {} : { after: `files/${String(b % 5)}` }) }];
    if (what === 'turn') {
      end();
      add({ kind: 'turn-start', n: (open = last += 1), after: stands, by: 'person' });
      [stands, k] = [open, 0];
      add({ kind: 'said', who: 'person', text: `Words ${String(a)}` });
      if (last === 1) add({ kind: 'shown', system: 'S', here: 'H', tools: [{ name: 't', description: '', parameters: {} }] });
    } else if (what === 'step' && open !== undefined) {
      add({ kind: 'model', ...(a % 4 === 0 ? {} : { in: 100 + a, out: b }), ...(a % 7 === 0 ? { asked: 'two (m2)' } : {}), ...(b % 11 === 0 ? { estimated: true } : {}) });
      if (a % 3 > 0) add({ kind: 'said', who: 'agent', parts: [{ type: 'think', text: 'T', opaque: 'o' }, ...(a % 3 === 1 ? [{ type: 'text', text: b % 2 === 0 ? '' : 'Looking.' }] : [])], ...(b % 5 === 0 ? {} : { model: b % 2 === 0 ? 'one (m1)' : 'two (m2)' }) });
      const its = Array.from({ length: b % 4 }, () => `c${String(open)}.${String((k += 1))}`);
      for (const call of its) add({ kind: 'call', id: call, tool: 'shell', args: { a }, ...(a % 2 === 0 ? { given: `g${call}` } : {}) });
      for (const call of a % 2 === 0 ? its : [...its].reverse()) {
        if (a % 5 === 0) {
          add({ kind: 'call', id: `${call}.1`, tool: 'read', args: {}, parent: call });
          add({ kind: 'result', call: `${call}.1`, ok: true, text: 'inside' });
        }
        if ((a + b) % 9 !== 0) add({ kind: 'result', call, ok: a % 6 !== 0, text: `R${String(a)}`, ...(b % 3 === 0 ? { changed: change } : {}) });
        calls.push(call);
      }
    } else if (what === 'words' && open !== undefined) add({ kind: 'said', who: a % 2 === 0 ? 'person' : 'lead', text: 'More.', ...(b % 4 === 0 ? { handoff: true } : {}) });
    else if (what === 'end') end();
    else if (what === 'undo' && last > 0) {
      if (a % 5 !== 0) end();
      add({ kind: 'undo', to: (stands = a % (last + 1)), by: 'person', ...(b % 2 === 0 ? {} : { restored: [path] }) });
    } else if (what === 'forgot' && open !== undefined) add({ kind: 'forgot', keep_from: a % 2 === 0 ? lines.length : Math.max(0, lines.length - b), note: `Note ${String(a)}`, by: 'agent', ...(calls.length === 0 || b % 3 > 0 ? {} : { without: [{ call: calls.at(-1), note: 'left out' }] }) });
    else if (what === 'model') add({ kind: 'set', what: 'model', to: MODELS[a % 3], by: 'person' });
    else if (what === 'model-next') add({ kind: 'set', what, to: a % 4 === 0 ? null : MODELS[a % 3], by: 'person' });
    else if (what === 'restore') add({ kind: 'restore', by: 'person', changed: change, ...(a % 2 === 0 ? {} : { part: true }) });
    else if (what === 'edit') add({ kind: 'edit', by: 'person', changed: change });
    else if (what === 'command') add({ kind: 'command', id: `p${String((runs += 1))}`, command: 'ls', cwd: '/p', by: 'person' });
    else if (what === 'command-end' && runs > 0) add({ kind: 'command-end', id: `p${String(1 + (a % runs))}`, ok: true, text: 'out', ms: b });
    else if (what === 'told' && open !== undefined) {
      const news = [putBackNews(lines), byHandNews(lines, '/none'), copyNews(lines, '/p')][a % 3];
      const own = commandNews(lines, undefined, ms);
      add(b % 2 === 0 || own === undefined ? { kind: 'said', who: 'app', text: news ?? 'A fact.' } : { kind: 'said', who: 'app', ...own });
    } else if (what === 'goal') add({ kind: 'set', what: 'goal', to: { text: 'G', budget: {}, state: a % 2 === 0 ? 'active' : 'paused', from: b % lines.length }, by: 'person' });
    else if (what === 'copy') add({ kind: 'set', what: 'copy', to: { state: a % 2 === 0 ? 'brought' : 'removed', files: b }, by: 'person' });
    // A command that went on in the background calls the library, in a later turn or between two.
    else if (what === 'inside' && calls.length > 0) {
      const call = calls[a % calls.length]!;
      add({ kind: 'call', id: `${call}.${String(2 + b)}`, tool: 'read', args: {}, parent: call });
      if (a % 2 === 0) add({ kind: 'result', call: `${call}.${String(2 + b)}`, ok: true, text: 'late' });
    } else if (what === 'loose') add({ kind: 'snapshot', turn: last, edge: 'end', tree: 'x' });
    else if (what === 'odd')
      add(
        [
          { kind: 'turn-start', n: 1 + (b % (last + 2)), after: b % 4, by: 'person' },
          { kind: 'undo', to: last + 1 + (b % 3), by: 'person' },
          { kind: 'result', call: calls.at(-1) ?? 'c9.9', ok: true, text: 'again' },
          { kind: 'said', who: 'agent', text: 'Outside.' },
          { kind: 'call', id: calls.at(-1) ?? 'c9.9', tool: 'read', args: {}, parent: 'c0' },
          { kind: 'turn-end', n: b, reason: 'done' },
        ][a % 6]!,
      );
  }
  return lines;
}

const steps = (odd: boolean, maxLength = 40) => fc.array(fc.tuple(fc.constantFrom(...STEPS.filter((one) => odd || one !== 'odd')), fc.nat(40), fc.nat(40)), { maxLength, size: 'max' });
const readOf = (lines: readonly Line[]): Read => ({ lines, torn: false, unknown: [], broken: [] });

describe('a record read as it grows', () => {
  for (const odd of [false, true])
    it(`the conversation, for each model, ${odd ? 'where lines belong nowhere' : 'through undos, branches, handoffs and other models'}: as from the beginning, after every line`, () => {
      fc.assert(
        fc.property(steps(odd), steps(odd, 12), fc.boolean(), fc.constantFrom(undefined, 'one (m1)', 'two (m2)'), (its, before, forks, to) => {
          const parent = recordOf([['turn', 0, 0], ...before], 's0');
          const turn = parent.findLast((line) => line.kind === 'turn-start')!;
          const all = recordOf(its, 's1', forks ? { session: 's0', turn: (turn as Line & { kind: 'turn-start' }).n, ...(before.length % 2 === 0 ? {} : { line: parent.length - 1 }) } : undefined);
          const load = (as: (lines: readonly Line[]) => readonly Line[]) => (session: string): Read | undefined => (session === 's0' ? readOf(as(parent)) : undefined);
          const plain = rebuilding(load((lines) => lines));
          const heard = (lines: readonly Line[]): readonly Line[] => {
            const each = forSpeaker(to)();
            return lines.flatMap((line) => each(line) ?? []);
          };
          const sent = rebuilding(load(heard), forSpeaker(to));
          const lines: Line[] = [];
          for (const line of all) {
            lines.push(line);
            expect(plain(lines)).toEqual(rebuild(readOf([...lines]), load((one) => one)));
            // Asked for now and then: what came in between is read at once.
            if (line.line % 3 !== 1) expect(sent(lines)).toEqual(rebuild(readOf(heard([...lines])), load(heard)));
          }
        }),
        { numRuns: 300 },
      );
    }, 60_000);

  it('what was given before stays as it was', () => {
    fc.assert(
      fc.property(steps(false), (its) => {
        const read = rebuilding();
        const lines: Line[] = [];
        const given: [unknown, string][] = [];
        for (const line of recordOf(its)) {
          lines.push(line);
          const context = read(lines);
          given.push([context, JSON.stringify(context)]);
        }
        for (const [context, was] of given) expect(JSON.stringify(context)).toBe(was);
      }),
      { numRuns: 60 },
    );
  });

  it('the turns it stands on, what was put back, edited, run and told, the goal\'s use: as from the beginning, after every line', () => {
    const looks: Record<string, (lines: readonly Line[]) => unknown> = {
      standsAt,
      standing: (lines) => [...standingTurns(lines)].sort((a, b) => a - b),
      chain: (lines) => chainOf(lines, Math.max(1, standsAt(lines) - 1)),
      between: (lines) => turnsBetween(lines, standsAt(lines), 1),
      restores: (lines) => [restoresOn(lines), restoresOn(lines, 1)],
      putBack: putBackNews,
      byHand: (lines) => [byHandNews(lines, '/none'), byHandIn(lines, 1), [...byHandSince(lines, [1, 2])]],
      commands: (lines) => [commandsOn(lines), commandsOn(lines, 1), commandNews(lines, undefined, 0)],
      copy: (lines) => [lastNote(lines), copyNews(lines, '/p')],
      said: (lines) => programSaid(lines).said,
      goal: (lines) => {
        const goal = goalOf(lines.findLast((line): line is Line & { kind: 'set' } => line.kind === 'set' && line.what === 'goal')?.to);
        return goal === undefined ? undefined : used(goal, lines, () => 0);
      },
      transcript,
    };
    fc.assert(
      fc.property(steps(true), (its) => {
        const lines: Line[] = [];
        for (const line of recordOf(its)) {
          lines.push(line);
          for (const [name, look] of Object.entries(looks)) if (line.line % 2 === 0 || name.length % 2 === 0) expect([name, look(lines)]).toEqual([name, look([...lines])]);
        }
      }),
      { numRuns: 200 },
    );
  }, 60_000);

  it('a model that waits is not one that was taken: whoever reads the record has what they have where that line says nothing', () => {
    const looks: Record<string, (lines: readonly Line[]) => unknown> = {
      export: exportMarkdown,
      transcript,
      commands: (lines) => commandNews(lines, undefined, 0),
      copy: (lines) => copyNews(lines, '/p'),
      goal: (lines) => goalOf(rebuild(readOf(lines)).settings['goal']),
      ...Object.fromEntries([undefined, 'one (m1)', 'two (m2)'].map((to) => [`sent to ${String(to)}`, (lines: readonly Line[]) => {
        const each = forSpeaker(to)();
        return rebuild(readOf(lines.flatMap((line) => each(line) ?? []))).messages;
      }])),
    };
    fc.assert(
      fc.property(steps(true), (its) => {
        const lines = recordOf(its);
        const without = lines.map((line): Line => (line.kind === 'set' && line.what === 'model-next' ? { ...line, what: 'nothing', to: null } : line));
        for (const [name, look] of Object.entries(looks)) expect([name, look(lines)]).toEqual([name, look(without)]);
        expect(rebuild(readOf(lines)).settings['model']).toEqual(rebuild(readOf(without)).settings['model']);
        expect(check(lines).broken).toEqual(check(without).broken);
      }),
      { numRuns: 200 },
    );
  }, 60_000);

  it('how many lines come up to a number, whatever numbers are missing', () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.nat(60)), fc.integer({ min: -2, max: 62 }), (numbers, line) => {
        const lines = numbers.sort((a, b) => a - b).map((one) => ({ line: one }));
        expect(upTo(lines, line)).toBe(lines.filter((one) => one.line <= line).length);
      }),
    );
  });
});

