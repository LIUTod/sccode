/** What is told of a conversation that went on beside a side question. */

import { describe, expect, it } from 'vitest';

import type { Fact, Line } from '@sccode/home/format';

import { EARLIER_TOKENS } from './handoff.ts';
import { meanwhile } from './meanwhile.ts';
import { roughTokens } from './tokens.ts';

const ABOUT = { session: 's1', project: '/p' };
const at = (seconds: number): string => new Date(Date.UTC(2026, 11, 28, 9, 0, seconds)).toISOString();
/** A record of these facts, one a second. */
const record = (facts: readonly object[]): Line[] => facts.map((fact, line) => ({ at: at(line), ...fact, line }) as Fact & { line: number });
const start = (n: number, after = n - 1): object => ({ kind: 'turn-start', n, after, by: 'person' });
const end = (n: number, more: object = { reason: 'done' }): object => ({ kind: 'turn-end', n, ...more });
const said = (who: string, text: string, more: object = {}): object => ({ kind: 'said', who, text, ...more });
const ran = (id: string, command: string, result: object = { ok: true, ms: 84_000 }): object[] => [{ kind: 'call', id, tool: 'shell', args: { command } }, { kind: 'gate', call: id, allow: true, by: 'rule' }, { kind: 'result', call: id, text: 'all of what it printed', ...result }];
const FIRST = [{ kind: 'session', format: 1, id: 's1', project: '/p', app: 'x', parent: null, from: null }, start(1), said('person', 'Look.'), said('agent', 'Looked.'), end(1)];
/** What is told after its first sentence. */
const told = (lines: readonly Line[], since: number, now = at(600)): string[] | undefined => meanwhile(lines, since, ABOUT, new Date(now))?.split('\n').slice(1);

describe('what went on meanwhile', () => {
  it('is nothing where nothing was said or done since, whatever else the record had', () => {
    const lines = record([...FIRST, { kind: 'set', what: 'mode', to: 'full', by: 'person' }]);
    for (const since of [1, 3, 4]) expect(meanwhile(lines, since, ABOUT, new Date(at(9))) === undefined).toBe(since === 4);
    expect(meanwhile(lines, 5, ABOUT, new Date(at(9)))).toBeUndefined();
    expect(meanwhile(lines, 6, ABOUT, new Date(at(9)))).toBeUndefined();
  });

  it('has the words, and each step in a line with how it ended and how long it took, not what it returned; it says whose they are', () => {
    const lines = record([
      ...FIRST,
      start(2),
      said('person', 'Set the timeout\nto 30.'),
      { kind: 'call', id: 'c2.1', tool: 'edit', args: { path: '/p/src/config.ts', old: '10', new: '30' } },
      { kind: 'result', call: 'c2.1', ok: true, ms: 12, text: 'Replaced.' },
      ...ran('c2.2', 'npm test\necho done'),
      ...ran('c2.3', 'npm run lint', { ok: false, ms: 3_000 }),
      { kind: 'call', id: 'c2.4', tool: 'shell', args: { command: 'git push' } },
      { kind: 'gate', call: 'c2.4', allow: false, by: 'person' },
      { kind: 'result', call: 'c2.4', ok: false, text: 'No.' },
      ...ran('c2.5', 'npm run dev', { ok: true, job: true }),
      said('agent', 'It is 30 now.', { parts: [{ type: 'think', text: 'secret' }, { type: 'text', text: 'It is 30 now.' }], text: undefined }),
      end(2),
    ]);
    expect(meanwhile(lines, 5, ABOUT, new Date(at(600)))).toBe(
      [
        'What went on in the conversation above after the last you have of it, from its record (session s1). All of it was said and done there, none of it here. Of a step it has what it was and how it ended, not what it returned.',
        'Turn 2 · Done · Took 17s · 5 steps',
        'The person: Set the timeout\n  to 30.',
        '- Edited src/config.ts: done, 1s',
        '- Ran npm test: done, 1m 24s',
        '- Ran npm run lint: failed, 3s',
        '- Running git push: refused, not run',
        '- Ran npm run dev: goes on in the background as c2.5',
        'The agent: It is 30 now.',
      ].join('\n'),
    );
  });

  it('a step that ran when it was last told has ended; one that still runs, for how long; alone, that one is no news', () => {
    const before = [...FIRST, start(2), said('person', 'Build it.'), { kind: 'call', id: 'c2.1', tool: 'shell', args: { command: 'npm run build' } }, { kind: 'gate', call: 'c2.1', allow: true, by: 'rule' }, { kind: 'call', id: 'c2.2', tool: 'shell', args: { command: 'npm test' } }, { kind: 'gate', call: 'c2.2', allow: true, by: 'rule' }];
    const since = before.length;
    expect(told(record(before), since)).toBeUndefined();
    const after = record([...before, { kind: 'result', call: 'c2.1', ok: true, ms: 1_000 }]);
    expect(told(after, since, at(200))).toEqual(['Turn 2 · Running · Took 3m 15s · 2 steps', '- Ran npm run build: done, 1s', '- Running npm test: still running, 3m 10s so far']);
    // A question to the person, or a step that waits for their yes, has not been let through.
    const asks = record([...before, { kind: 'call', id: 'c2.3', tool: 'ask', args: { question: 'Which one?' } }]);
    expect(told(asks, since, at(200))?.at(-1)).toBe('- Asking Which one?: no result yet, 3m 9s so far');
  });

  it('a turn stopped, cut off or failed says so, also with nothing else since', () => {
    const lines = record([...FIRST, start(2), said('person', 'Go.'), end(2, { reason: 'failed', error: '429 too\nmany', failure: 'rate' })]);
    expect(told(lines, 7)).toEqual(['Turn 2 · Failed · Took 2s · 429 too many']);
    expect(told(record([...FIRST, start(2), said('person', 'Go.'), said('agent', 'I will', { stopped: true }), end(2, { reason: 'stopped', by: 'person' })]), 7)).toEqual(['Turn 2 · Stopped · Took 3s', 'The agent (cut short): I will']);
  });

  it('turns undone: how many, those known here told from those begun since; and what is asked after them', () => {
    const lines = record([...FIRST, start(2), said('person', 'Two.'), end(2), start(3), said('person', 'Three.'), end(3), { kind: 'undo', to: 1 }, start(4, 1), said('person', 'Four.')]);
    expect(told(lines, 8)).toEqual(['The person undid 2 turns: the last 1 turn of what you have, and 1 turn begun since, not given here.', 'Turn 4 · Running · Took 9m 48s', 'The person: Four.']);
    expect(told(lines, 11)?.[0]).toBe('The person undid 2 turns: the last 2 turns of what you have.');
    expect(told(lines, 5)?.[0]).toBe('The person undid 2 turns: 2 turns begun since, not given here.');
    expect(told(record([...lines, { kind: 'undo', to: 3 }]), 14)).toEqual(['The person undid 1 turn: the last 1 turn of what you have. The person took back an undo: 2 turns are in the conversation again.']);
  });

  it('nothing of a handoff written meanwhile, and of the program’s words how a background command or a member ended', () => {
    const lines = record([
      ...FIRST,
      start(2),
      said('app', 'Background job c1.1 ended with exit code 0 after 12 s: npm run build\nIt ended with:\nbuilt'),
      said('app', 'Member api: done, 4 steps. It took 12 s.\nIt says: so.'),
      said('app', 'Budget: 5 of 10 tokens left.'),
      said('app', 'Write a handoff.', { handoff: true }),
      said('agent', 'The handoff.', { handoff: true }),
      { kind: 'forgot', note: 'The handoff.', keep_from: 11, by: 'app' },
      said('app', 'What the person said in earlier turns, word for word:\n[turn 1] Look.'),
      said('agent', 'On with it.'),
      end(2),
    ]);
    expect(told(lines, 5)).toEqual(['Turn 2 · Done · Took 9s', '- The background command c1.1 ended with exit code 0 after 12 s: npm run build', '- The member api: done, 4 steps. It took 12 s.', 'The agent: On with it.']);
  });

  it('is bounded however much there was: the newest of it, one long message by its start, and how much there is before', () => {
    const many = record([...FIRST, ...Array.from({ length: 400 }, (_, at) => [start(at + 2), said('person', `Q${String(at + 2)} ${'字'.repeat(at === 399 ? 9_000 : 20)}`), ...ran(`c${String(at + 2)}.1`, `npm test ${String(at)} ${'x'.repeat(900)}`), said('agent', 'So.'), end(at + 2)]).flat()]);
    for (const [window, most] of [[200_000, EARLIER_TOKENS], [32_000, 1_000]] as const) {
      const text = meanwhile(many, 5, { ...ABOUT, window }, new Date(at(9_000)))!;
      expect(roughTokens(text)).toBeLessThan(most + 150);
      expect(roughTokens(text)).toBeGreaterThan(most * 0.8);
      const lines = text.split('\n');
      const [, steps, others] = /^Before these, not given here: (\d+) steps and (\d+) messages\.$/.exec(lines[1]!)!;
      expect(Number(steps) + lines.filter((line) => line.startsWith('- ')).length).toBe(400);
      expect(Number(others) + lines.filter((line) => /^The (?:person|agent): /.test(line)).length).toBe(800);
      expect(text).toMatch(/The person: Q401 字+\n {2}\[… [\d,]+ more characters; recall finds the rest\]\n- Ran npm test 399 x+…: done, 1m 24s\nThe agent: So\.$/);
    }
  });
});
