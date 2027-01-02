/** What stands beside a handoff, from the record: what the person said, in this turn and before it, and the steps left. */

import type { Line, Message } from '@sccode/home/format';
import { describe, expect, it } from 'vitest';

import { allSaid, carried, forSmaller, HANDOFF, HANDOFF_ASKED, HANDOFF_SMALLER, handoffRequest, keptFrom, retold, SAID_TOKENS, unanswered } from './handoff.ts';
import { roughTokens } from './tokens.ts';
import { ASK_SKIPPED } from './words.ts';

const at = '2026-12-23T08:00:00.000Z';
const lines = (...facts: readonly object[]): Line[] => facts.map((fact, line) => ({ line, at, ...fact }) as Line);
const start = (n: number, by: string, more: object = {}): object => ({ kind: 'turn-start', n, after: n - 1, by, ...more });
const said = (who: string, text: string): object => ({ kind: 'said', who, text });
const todo = (...states: readonly string[]): object => ({ kind: 'call', id: 'c1.1', tool: 'todo', args: { items: states.map((state, n) => ({ text: `step ${String(n + 1)}`, state })) } });

describe('what goes on beside a handoff', () => {
  it('this turn\'s words, with what was said meanwhile, after those of earlier turns; the program\'s and the model\'s own are left out', () => {
    const record = lines(start(1, 'person'), said('person', 'Before.'), start(2, 'person'), said('person', '把八個都做完'), said('app', 'Working memory: about 52%'), said('agent', 'Yes.'), said('person', '用華文回答'));
    const before = 'What the person said in earlier turns, word for word:\n[turn 1] Before.\n\n';
    expect(carried(record, 99)).toBe(`${before}What the person said in this turn before that, word for word:\n把八個都做完\n\n用華文回答`);
    // Words after the line kept from are still there as they are.
    expect(carried(record, 6)).toBe(`${before}What the person said in this turn before that, word for word:\n把八個都做完`);
  });

  it('a turn that carries on another, or asks it again, is about that one\'s words; a member\'s, about its lead\'s', () => {
    expect(carried(lines(start(1, 'person'), said('person', 'Fix it.'), start(2, 'app', { continues: 1 }), said('app', 'sccode stopped')), 99)).toBe('What the person said in this turn before that, word for word:\nFix it.');
    expect(carried(lines(start(1, 'person'), said('person', 'Fix it.'), start(2, 'person', { again: 1 })), 99)).toBe('What the person said in this turn before that, word for word:\nFix it.');
    expect(carried(lines(start(1, 'lead'), said('lead', 'Write the tests.')), 99)).toBe('What the lead agent said in this turn before that, word for word:\nWrite the tests.');
  });

  it('what came after a long beginning is told too, the newest first; and what was decided on a card', () => {
    const ask = { kind: 'call', id: 'c1.1', tool: 'ask', args: { question: 'Which database?' } };
    const run = { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'sudo make install' } };
    const record = lines(
      start(1, 'person'), said('person', `The log: ${'x'.repeat(20_000)}`),
      ask, { kind: 'result', call: 'c1.1', ok: true, text: 'SQLite' },
      run, { kind: 'gate', call: 'c1.2', allow: false, by: 'person', words: 'no sudo here' },
      said('person', 'Leave the settings alone.'),
    );
    const text = carried(record, 99)!;
    expect(text).toMatch(/^What the person said in this turn before that, word for word:\nThe log: x/);
    expect(text).toContain('more characters; recall finds the rest]\n\n(asked: Which database?) SQLite\n\n(refusing shell {"command":"sudo make install"}) no sudo here\n\nLeave the settings alone.');
    expect(text.length).toBeLessThan(16_300);
    // Too many of them: the newest stay.
    const many = carried(lines(start(1, 'person'), said('person', 'Begin.'), ...Array.from({ length: 30 }, (_, n) => said('person', `${String(n)} ${'y'.repeat(1_600)}`))), 99)!;
    expect(many).toMatch(/:\nBegin\.\n\n\[… \d+ more messages; recall finds them\]\n\n/);
    expect(many).toContain('\n\n29 y');
    expect(many).not.toContain('\n\n1 y');
    // A question passed over decides nothing; what a schedule began with stays beside an answer.
    expect(carried(lines(start(1, 'schedule'), said('app', 'A scheduled task: check the links.'), ask, { kind: 'result', call: 'c1.1', ok: true, text: ASK_SKIPPED }), 99)).toBe('What this turn began with, word for word:\nA scheduled task: check the links.');
    expect(carried(lines(start(1, 'schedule'), said('app', 'A scheduled task: check the links.'), ask, { kind: 'result', call: 'c1.1', ok: true, text: 'SQLite' }), 99)).toBe('What this turn began with, word for word:\nA scheduled task: check the links.\n\nWhat the person said in this turn before that, word for word:\n(asked: Which database?) SQLite');
  });

  it('a request for a handoff in an older record is known as one', () => {
    const before = (what: string, request: string): string => `${request.slice(0, request.indexOf('without calling tools. ') + 23)}${what} will be set aside; the whole record stays on disk, and recall finds anything in it.`;
    expect(handoffRequest(before('Everything before it but the last steps, where they are short,', HANDOFF))).toBe('full');
    expect(handoffRequest(before('Everything before it', HANDOFF))).toBe('full');
    expect(handoffRequest(before('Everything before it', HANDOFF_ASKED))).toBe('asked');
    expect(handoffRequest(`${before('Everything before it', HANDOFF_ASKED)}\nThe person said of it: keep the names`)).toBe('asked');
    for (const request of [HANDOFF, HANDOFF_ASKED, HANDOFF_SMALLER]) {
      const older = request.replace('what was decided, ', '').replace('what did not work, ', '');
      expect(older).not.toBe(request);
      expect(handoffRequest(older)).toBe(handoffRequest(request));
    }
    expect(forSmaller(HANDOFF_SMALLER)).toBe(true);
    expect(forSmaller(HANDOFF_ASKED)).toBe(false);
  });

  it('names the skills read in what is set aside, the latest first; not one read again since', () => {
    const read = (path: string): object => ({ kind: 'call', id: 'c1.1', tool: 'read', args: { path } });
    const record = lines(start(1, 'person'), read('/s/a/SKILL.md'), read('/s/b/SKILL.md'), read('src/a.ts'), read('/s/c/SKILL.md'), read('/s/a/SKILL.md'), read('C:\\s\\d\\SKILL.md'));
    expect(carried(record, 99)).toBe('Skills you had read: C:\\s\\d\\SKILL.md, /s/a/SKILL.md, /s/c/SKILL.md');
    expect(carried(record, 5)).toBe('Skills you had read: /s/c/SKILL.md, /s/b/SKILL.md');
  });

  it('where many are left out between, the next one stands under the day it was said', () => {
    const day = (n: number, on: string, text: string): object[] => [start(n, 'person', { at: `${on}T03:00:00Z` }), { ...said('person', `${text} ${'word '.repeat(60)}`), at: `${on}T03:00:00Z` }];
    const record = lines(...Array.from({ length: 100 }, (_, i) => day(i + 1, '2026-10-01', 'October')).flat(), ...Array.from({ length: 300 }, (_, i) => day(i + 101, '2026-12-30', 'December')).flat(), ...day(401, '2026-12-30', 'Now.'));
    const text = carried(record, 99_999)!;
    expect(text).toMatch(/:\n2026-10-01\n\[turn 1\] October/);
    expect(text).toMatch(/\[… \d+ more, turns \d+ to \d+ …\]\n\n2026-12-30\n\[turn \d+\] December/);
    expect(text.match(/2026-12-30/g)).toHaveLength(1);
  });

  it('a long task of a schedule is found with recall: the file holds what the person said', () => {
    const record = lines(start(1, 'schedule'), said('app', `A scheduled task: ${'x'.repeat(20_000)}`));
    expect(carried(record, 99, Infinity, '/s/said.md')).toMatch(/^What this turn began with, word for word \(its first 16,000 characters; recall finds the rest\):/);
  });

  it('a turn no one spoke in is about what began it; one the person began to set memory aside, about nothing', () => {
    expect(carried(lines(start(1, 'schedule'), said('app', 'A scheduled task: check the links.'), said('app', 'Budget: 5')), 99)).toBe('What this turn began with, word for word:\nA scheduled task: check the links.');
    expect(carried(lines(start(1, 'person'), said('app', 'The person asked for your working memory to be set aside now.')), 99)).toBeUndefined();
  });

  it('earlier words: oldest first, each with its turn; not those of turns undone; a member\'s lead\'s are told as the lead\'s', () => {
    const record = lines(start(1, 'person'), said('person', 'Use tabs.'), said('person', 'And no semicolons.'), start(2, 'person'), said('person', 'Undone.'), { kind: 'undo', to: 1 }, start(3, 'person', { after: 1 }), said('person', 'Add a test.'), start(4, 'schedule'), said('app', 'A scheduled task: check the links.'));
    expect(carried(record, 99)).toBe('What the person said in earlier turns, word for word:\n[turn 1] Use tabs.\n\n[turn 1] And no semicolons.\n\n[turn 3] Add a test.\n\nWhat this turn began with, word for word:\nA scheduled task: check the links.');
    expect(carried(lines(start(1, 'lead'), said('lead', 'Write it.'), start(2, 'lead'), said('lead', 'Again.')), 99)).toBe('What the lead agent said in earlier turns, word for word:\n[turn 1] Write it.\n\nWhat the lead agent said in this turn before that, word for word:\nAgain.');
  });

  it('many earlier words: the first ones and the newest that fit, whole, and how many are between; a very long one by its start, saying so', () => {
    const turns = (many: number): object[] => Array.from({ length: many }, (_, i) => [start(i + 1, 'person'), said('person', `Message ${String(i + 1)}: ${'word '.repeat(40)}`.trim())]).flat();
    const of = (many: number, window?: number, all?: string): string => {
      const text = carried(lines(...turns(many), start(many + 1, 'person'), said('person', 'Now.')), 9_999, window, all)!;
      return text.slice(0, text.indexOf('What the person said in this turn')).trim();
    };
    const toldIn = (text: string): number[] => [...text.matchAll(/^\[turn (\d+)\] Message \1: (?:word ){39}word$/gm)].map((one) => Number(one[1]));
    // Two hundred and fifty messages of a conversation that goes on for months are all there.
    expect(toldIn(of(250))).toHaveLength(250);
    expect(of(250)).not.toContain('recall');
    const many = of(1_000, undefined, '/s/said.md');
    const told = toldIn(many);
    const gap = told.findIndex((n, i) => n !== i + 1);
    expect(gap).toBeGreaterThan(20);
    expect(told.slice(gap)).toEqual(Array.from({ length: told.length - gap }, (_, i) => 1_001 - (told.length - gap) + i));
    expect(many).toContain(`What the person said in earlier turns, word for word (${String(told.length)} of 1000 messages; every one of them, whole, is in /s/said.md):\n[turn 1] `);
    expect(many).toContain(`\n\n[… ${String(1_000 - told.length)} more, turns ${String(gap + 1)} to ${String(told[gap]! - 1)} …]\n\n`);
    expect(roughTokens(many)).toBeLessThan(SAID_TOKENS * 1.02);
    expect(roughTokens(many)).toBeGreaterThan(SAID_TOKENS * 0.95);
    // A smaller window has less room for them, and one far too small none.
    expect(roughTokens(of(1_000, 32_000))).toBeLessThan(2_750);
    expect(of(1_000, 32_000)).toContain('; recall finds the others):\n[turn 1] ');
    expect(of(1_000, 100)).toBe('');
    // One message does not take the room of the others.
    const long = lines(start(1, 'person'), said('person', 'Keep the old name.'), start(2, 'person'), said('person', '長'.repeat(9_000)), start(3, 'person'));
    expect(carried(long, 99)).toContain('[turn 1] Keep the old name.\n\n[turn 2] 長長');
    expect(carried(long, 99)).toMatch(/長\n\[… 7,0\d\d more characters; recall finds the rest\]$/);
    expect(carried(long, 99, 200_000, '/s/said.md')).toContain('word for word (each whole in /s/said.md):\n');
    // Never half a character.
    expect(carried(lines(start(1, 'person'), said('person', '😀'.repeat(9_000)), start(2, 'person')), 99)).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it('words of other days stand under their dates; the file has every one of them whole, without those of turns undone', () => {
    const on = (day: string, fact: object): object => ({ ...fact, at: `${day}T12:00:00.000Z` });
    const record = lines(
      on('2026-11-03', start(1, 'person')), on('2026-11-03', said('person', 'Use tabs.')), on('2026-11-03', start(2, 'person')), on('2026-11-03', said('person', 'Undone.')), on('2026-11-03', { kind: 'undo', to: 1 }),
      on('2026-11-03', start(3, 'person', { after: 1 })), on('2026-11-03', said('person', 'No, spaces.')), on('2026-12-30', start(4, 'person')), on('2026-12-30', said('person', '長'.repeat(9_000))), on('2026-12-31', start(5, 'person')), on('2026-12-31', said('person', 'Now.')),
    );
    expect(carried(record, 99)).toMatch(/word for word:\n2026-11-03\n\[turn 1\] Use tabs\.\n\n\[turn 3\] No, spaces\.\n\n2026-12-30\n\[turn 4\] 長+/);
    expect(allSaid(record)).toBe(`2026-11-03\n[turn 1] Use tabs.\n\n[turn 3] No, spaces.\n\n2026-12-30\n[turn 4] ${'長'.repeat(9_000)}\n\n2026-12-31\n[turn 5] Now.\n`);
    expect(allSaid(lines(said('app', 'x')))).toBe('');
  });

  it('the steps last shown while some are left; long words by their start, saying so', () => {
    expect(carried(lines(start(1, 'person'), todo('done', 'doing', 'todo')), 99)).toBe('The steps as you last showed them to the person (todo):\n- done: step 1\n- doing: step 2\n- todo: step 3');
    expect(carried(lines(start(1, 'person'), todo('todo'), todo('done')), 99)).toBeUndefined();
    const one = lines(start(1, 'person'), said('person', 'x'.repeat(20_000)));
    expect(carried(one, 99)).toContain('(its first 16,000 characters; recall finds the rest):\n');
    expect(carried(one, 99)!.length).toBeLessThan(16_200);
    expect(carried(one, 99, 32_000, '/s/said.md')).toContain('(its first 4,000 characters; the whole is in /s/said.md):\n');
  });
});

describe('a conversation in short', () => {
  const source = { session: 's', line: 1 };
  const person = (text: string): Message => ({ role: 'user', who: 'person', parts: [{ type: 'text', text }, { type: 'image', path: 'files/a.png', name: 'a.png' }], source });
  const work = (n: number): Message[] => [
    { role: 'assistant', parts: [{ type: 'think', text: 'hm' }], calls: [{ id: `c1.${String(n)}`, tool: 'shell', args: { command: `echo ${String(n)}` } }], source },
    { role: 'tool', call: `c1.${String(n)}`, ok: n % 2 === 0, parts: [{ type: 'text', text: '😀'.repeat(3_000) }], source },
  ];

  it('the words of both, calls and results cut, pictures by name; the oldest left out first, and that said', () => {
    const all = [person('Look at this.'), ...work(1), ...work(2)];
    const whole = retold(all, 100_000);
    expect(whole).toContain('[the person] Look at this.\n[image: a.png]\n\n[you called shell] {"command":"echo 1"}\n\n[result, failed] 😀');
    expect(whole).toContain('\n[… 4,000 characters …]\n');
    expect(whole).not.toMatch(/left out\.\n\n.*left out/);
    expect(whole).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    const less = retold(Array.from({ length: 200 }, (_, n) => person(`Message ${String(n)}`)), 1_000);
    expect(roughTokens(less)).toBeLessThan(1_100);
    expect(less).toContain('Message 199');
    const [, left] = /The oldest (\d+) of its 200 messages are left out\./.exec(less)!;
    expect(less).not.toContain(`Message ${String(Number(left) - 1)}\n`);
    expect(less).toContain(`Message ${left!}\n`);
  });

  it('the handoff before this one stays, for it holds all before it; one very long message does not take the room of the others', () => {
    const note: Message = { role: 'user', who: 'app', parts: [{ type: 'text', text: 'Handoff: the goal is X.' }], source };
    const text = retold([note, ...Array.from({ length: 100 }, (_, n) => person(`Message ${String(n)}`)), person('長'.repeat(50_000))], 1_000, true);
    expect(text).toContain('After the first, the oldest ');
    expect(text).toContain('[sccode] Handoff: the goal is X.');
    expect(text).toContain('Message 99');
    expect(roughTokens(text)).toBeLessThan(1_100);
  });
});

describe('what stays word for word beside a handoff', () => {
  const at = (line: number, session = 's') => ({ session, line });
  const user = (who: 'person' | 'app', text: string, line: number, session?: string): Message => ({ role: 'user', who, parts: [{ type: 'text', text }], source: at(line, session) });
  const step = (line: number, size: number, picture = false): Message[] => [
    { role: 'assistant', parts: [], calls: [{ id: `c1.${String(line)}`, tool: 'shell', args: {} }, { id: `c1.${String(line)}b`, tool: 'shell', args: {} }], source: at(line) },
    { role: 'tool', call: `c1.${String(line)}`, ok: true, parts: [{ type: 'text', text: 'x'.repeat(size * 3) }], source: at(line + 3) },
    { role: 'tool', call: `c1.${String(line)}b`, ok: true, parts: picture ? [{ type: 'image', path: 'files/a.png' }] : [], source: at(line + 4) },
  ];

  /** One step with a result of each of these sizes. */
  const read = (line: number, sizes: readonly number[]): Message[] => [
    { role: 'assistant', parts: [], calls: sizes.map((_, n) => ({ id: `c1.${String(line + n)}`, tool: 'read', args: {} })), source: at(line) },
    ...sizes.map((size, n): Message => ({ role: 'tool', call: `c1.${String(line + n)}`, ok: true, parts: [{ type: 'text', text: 'x'.repeat(size * 3) }], source: at(line + 4 + n) })),
  ];

  it('whole steps from the end within an eighth of the window, 20,000 tokens at most; nothing when the last is larger', () => {
    const all = [user('person', 'Go.', 3), ...step(10, 5_000), ...step(20, 5_000), ...step(30, 5_000)];
    expect(keptFrom(all, 1_000_000, undefined, 's', true)).toBe(3);
    expect(keptFrom(all, 110_000, undefined, 's', true)).toBe(20);
    expect(keptFrom(all, 60_000, undefined, 's', true)).toBe(30);
    expect(keptFrom(all, 30_000, undefined, 's', true)).toBeUndefined();
    expect(keptFrom([...step(1, 9_000), ...all], 1_000_000, undefined, 's', true)).toBe(3);
  });

  it('not what an earlier handoff kept or another session said, nor the program\'s words first, nor a picture where it may be what did not fit', () => {
    expect(keptFrom([user('app', 'Handoff.', 15), ...step(10, 10), user('app', 'Carried.', 17), ...step(20, 10)], 128_000, at(15), 's', true)).toBe(20);
    expect(keptFrom([user('person', 'Theirs.', 90, 'parent'), user('person', 'Ours.', 3)], 128_000, at(80, 'parent'), 's', true)).toBe(3);
    expect(keptFrom([...step(10, 10), ...step(20, 10, true), ...step(30, 10)], 128_000, undefined, 's', false)).toBe(30);
    expect(keptFrom([...step(10, 10), ...step(20, 10, true), ...step(30, 10)], 128_000, undefined, 's', true)).toBe(10);
  });

  it('results the model has not answered to: whole as far as a quarter of the window goes, in their order; those there is no room for by where they stand', () => {
    const all = [user('person', 'Go.', 3), ...step(10, 100), ...read(20, [9_000, 30_000, 2_000])];
    // They fit among the last steps: nothing more is needed.
    expect(unanswered([...step(10, 100), ...read(20, [500, 500])], 128_000, undefined, 's', true)).toBeUndefined();
    const { from, without } = unanswered(all, 60_000, undefined, 's', true)!;
    expect(from).toBe(20);
    expect(without.map((message) => message.source.line)).toEqual([25]);
    // Words the person said since stay beside them, and do not take their place.
    expect(unanswered([...all, user('person', 'And this.', 40)], 60_000, undefined, 's', true)).toMatchObject({ from: 20, without: [{ source: { line: 25 } }] });
    // A picture may be what did not fit.
    expect(unanswered([...step(10, 6_000, true)], 60_000, undefined, 's', false)).toMatchObject({ from: 10, without: [{ source: { line: 14 } }] });
  });

  it('nothing of the kind where the model has answered since, where the step is not of this stretch, or where what it wrote takes all the room itself', () => {
    expect(unanswered([...read(20, [30_000]), { role: 'assistant', parts: [{ type: 'text', text: 'Read.' }], calls: [], source: at(30) }], 60_000, undefined, 's', true)).toBeUndefined();
    expect(unanswered(read(20, [30_000]), 60_000, at(29), 's', true)).toBeUndefined();
    expect(unanswered(read(20, [30_000]), 60_000, at(2, 'parent'), 'other', true)).toBeUndefined();
    const [wrote, ...results] = read(20, [30_000]);
    expect(unanswered([{ ...wrote!, parts: [{ type: 'text', text: 'x'.repeat(60_000) }] } as Message, ...results], 60_000, undefined, 's', true)).toBeUndefined();
  });

  it('a request in the words of older records is still known for one', () => {
    expect(handoffRequest(HANDOFF.replace('Everything before it but the last steps, where they are short, will', 'Everything before it will'))).toBe('full');
  });
});
