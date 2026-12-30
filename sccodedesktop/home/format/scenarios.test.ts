/**
 * Seven scenarios as records: each must pass every rule a record is held to
 * and rebuild exactly the context the model saw.
 */

import { describe, expect, it } from 'vitest';

import { check, KEPT_STEPS, LOST_RESULT, readLines, rebuild, writeLine, type Fact, type Message, type Read } from './index.ts';

type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> : never) : never;

/** A record from facts, one second apart, as the file would hold it. */
function record(...facts: Draft[]): Read {
  const start = Date.UTC(2026, 11, 16, 7, 30, 0);
  return readLines(facts.map((fact, i) => writeLine({ ...fact, at: new Date(start + i * 1000).toISOString() } as Fact)).join(''));
}

const session = (id: string, extra: Partial<Extract<Draft, { kind: 'session' }>> = {}): Draft => ({ kind: 'session', format: 1, id, project: '/p', app: 'sccode test', parent: null, from: null, ...extra });
const shell = { name: 'shell', description: 'Run a command.', parameters: { type: 'object' } };

/** The messages as role and text, to compare at a glance. */
function outline(messages: readonly Message[]): string[] {
  return messages.map((message) => {
    const text = message.parts.map((part) => (part.type === 'text' ? part.text : `[${part.type}]`)).join(' ');
    if (message.role === 'user') return `${message.who}: ${text}`;
    if (message.role === 'tool') return `tool ${message.call}${message.ok ? '' : ' (failed)'}: ${text}`;
    return `agent: ${text}${message.calls.length > 0 ? ` -> ${message.calls.map((call) => call.id).join(', ')}` : ''}`;
  });
}

function sound(read: Read): void {
  const checked = check(read.lines);
  expect(checked.broken).toEqual([]);
  expect(read.torn).toBe(false);
}

describe('1. the person interjects', () => {
  const read = record(
    session('s1'),
    { kind: 'turn-start', n: 1, after: 0, by: 'person' },
    { kind: 'shown', system: 'S', tools: [shell] },
    { kind: 'said', who: 'person', text: 'Make the login errors Chinese.' },
    { kind: 'model', in: 100, out: 10, finish: 'tool_calls' },
    { kind: 'said', who: 'agent', text: 'Running the tests first.' },
    { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'pnpm test' } },
    { kind: 'gate', call: 'c1.1', allow: true, by: 'rule', rule: 'reads' },
    { kind: 'result', call: 'c1.1', ok: false, text: '2 failed' },
    { kind: 'said', who: 'person', text: 'Change the button colour too.', typedAt: '2026-12-16T07:30:07.000Z' },
    { kind: 'model', in: 200, out: 20, finish: 'end' },
    { kind: 'said', who: 'agent', text: 'Done.' },
    { kind: 'turn-end', n: 1, reason: 'done' },
  );

  it('is sound, and the interjection follows the result it came after', () => {
    sound(read);
    const context = rebuild(read);
    expect(context.system).toBe('S');
    expect(context.tools.map((tool) => tool.name)).toEqual(['shell']);
    expect(outline(context.messages)).toEqual([
      'person: Make the login errors Chinese.',
      'agent: Running the tests first. -> c1.1',
      'tool c1.1 (failed): 2 failed',
      'person: Change the button colour too.',
      'agent: Done.',
    ]);
    expect(context.problems).toEqual([]);
  });
});

describe('2. the person stops it', () => {
  it('stopped mid-call: the running call says where it stopped, the next says it never ran, and it has no gate', () => {
    const read = record(
      session('s2'),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'said', who: 'person', text: 'Build and fix.' },
      { kind: 'model' },
      { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'pnpm build' } },
      { kind: 'call', id: 'c1.2', tool: 'edit', args: {} },
      { kind: 'gate', call: 'c1.1', allow: true, by: 'rule' },
      { kind: 'result', call: 'c1.1', ok: false, stopped: 'person', text: 'Stopped after 4.2 s. Output so far: …' },
      { kind: 'result', call: 'c1.2', ok: false, stopped: 'person', text: 'Not run: stopped.' },
      { kind: 'turn-end', n: 1, reason: 'stopped', by: 'person' },
    );
    sound(read);
    expect(outline(rebuild(read).messages)).toEqual([
      'person: Build and fix.',
      'agent:  -> c1.1, c1.2',
      'tool c1.1 (failed): Stopped after 4.2 s. Output so far: …',
      'tool c1.2 (failed): Not run: stopped.',
    ]);
  });

  it('stopped while writing: what was written stays, so the model knows where it was', () => {
    const read = record(
      session('s2b'),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'said', who: 'person', text: 'Explain.' },
      { kind: 'model' },
      { kind: 'said', who: 'agent', text: 'The login page first', stopped: true },
      { kind: 'turn-end', n: 1, reason: 'stopped', by: 'person' },
    );
    sound(read);
    expect(outline(rebuild(read).messages)).toEqual(['person: Explain.', 'agent: The login page first']);
  });
});

describe('3. three members at once', () => {
  it('results written as they finish are given in the order of the calls', () => {
    const read = record(
      session('lead'),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'said', who: 'person', text: 'Split it up.' },
      { kind: 'model' },
      { kind: 'call', id: 'c1.1', tool: 'member', args: { role: 'explore' } },
      { kind: 'call', id: 'c1.2', tool: 'member', args: { role: 'test' } },
      { kind: 'call', id: 'c1.3', tool: 'member', args: { role: 'code' } },
      { kind: 'gate', call: 'c1.1', allow: true, by: 'rule' },
      { kind: 'gate', call: 'c1.2', allow: true, by: 'rule' },
      { kind: 'gate', call: 'c1.3', allow: true, by: 'rule' },
      { kind: 'result', call: 'c1.2', ok: true, text: 'tests written' },
      { kind: 'result', call: 'c1.1', ok: true, text: 'found it' },
      { kind: 'result', call: 'c1.3', ok: true, text: 'fixed' },
      { kind: 'model' },
      { kind: 'said', who: 'agent', text: 'All three done.' },
      { kind: 'turn-end', n: 1, reason: 'done' },
    );
    sound(read);
    expect(outline(rebuild(read).messages)).toEqual([
      'person: Split it up.',
      'agent:  -> c1.1, c1.2, c1.3',
      'tool c1.1: found it',
      'tool c1.2: tests written',
      'tool c1.3: fixed',
      'agent: All three done.',
    ]);
  });

  it('a member hears its lead as the lead, never as the person', () => {
    const read = record(
      session('member', { parent: { session: 'lead', call: 'c1.3' } }),
      { kind: 'turn-start', n: 1, after: 0, by: 'lead' },
      { kind: 'said', who: 'lead', text: 'Fix the login.' },
      { kind: 'model' },
      { kind: 'said', who: 'agent', text: 'Looking.' },
      { kind: 'said', who: 'person', text: 'Leave config alone.' },
      { kind: 'said', who: 'lead', text: 'Tests are written; run them.' },
      { kind: 'model' },
      { kind: 'said', who: 'agent', text: 'Fixed.' },
      { kind: 'turn-end', n: 1, reason: 'done' },
    );
    sound(read);
    const messages = rebuild(read).messages;
    expect(messages.map((message) => (message.role === 'user' ? message.who : message.role))).toEqual(['lead', 'assistant', 'person', 'lead', 'assistant']);
  });
});

describe('4. undo, and turns as a tree', () => {
  const turn = (n: number, after: number, text: string): Draft[] => [
    { kind: 'turn-start', n, after, by: 'person' },
    { kind: 'said', who: 'person', text },
    { kind: 'model' },
    { kind: 'said', who: 'agent', text: `ok ${text}` },
    { kind: 'turn-end', n, reason: 'done' },
  ];

  it('undo points at an absolute turn; the next turn grows from there; going back to the undone branch works', () => {
    const read = record(session('s4'), ...turn(1, 0, 'a'), ...turn(2, 1, 'b'), ...turn(3, 2, 'c'), { kind: 'undo', to: 1, by: 'person', restored: ['x.ts'] }, ...turn(4, 1, 'd'));
    sound(read);
    const now = rebuild(read);
    expect(now.current).toBe(4);
    expect(outline(now.messages)).toEqual(['person: a', 'agent: ok a', 'person: d', 'agent: ok d']);

    const back = record(session('s4'), ...turn(1, 0, 'a'), ...turn(2, 1, 'b'), ...turn(3, 2, 'c'), { kind: 'undo', to: 1, by: 'person' }, ...turn(4, 1, 'd'), { kind: 'undo', to: 3, by: 'person' });
    sound(back);
    expect(outline(rebuild(back).messages)).toEqual(['person: a', 'agent: ok a', 'person: b', 'agent: ok b', 'person: c', 'agent: ok c']);
  });

  it('a fork reads its parent up to the turn it forked after, without copying it', () => {
    const parent = record(session('A'), ...turn(1, 0, 'a'), ...turn(2, 1, 'b'), ...turn(3, 2, 'c'));
    const fork = record(session('B', { from: { session: 'A', turn: 2 } }), ...turn(1, 0, 'e'));
    sound(fork);
    const context = rebuild(fork, (id) => (id === 'A' ? parent : undefined));
    expect(outline(context.messages)).toEqual(['person: a', 'agent: ok a', 'person: b', 'agent: ok b', 'person: e', 'agent: ok e']);
    expect(context.messages[0]?.source.session).toBe('A');
    expect(context.messages.at(-1)?.source.session).toBe('B');
  });
});

describe('5. working memory is full', () => {
  it('before keep_from the context is the handoff; from there on, the words as they were', () => {
    const read = record(
      session('s5'),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'shown', system: 'S1', tools: [shell] },
      { kind: 'said', who: 'person', text: 'Long job.' },
      { kind: 'model' },
      { kind: 'call', id: 'c1.1', tool: 'shell', args: {} },
      { kind: 'gate', call: 'c1.1', allow: true, by: 'rule' },
      { kind: 'result', call: 'c1.1', ok: true, text: 'step one' }, // line 7
      { kind: 'model' }, // line 8: what is kept starts here
      { kind: 'call', id: 'c1.2', tool: 'shell', args: {} },
      { kind: 'gate', call: 'c1.2', allow: true, by: 'rule' },
      { kind: 'result', call: 'c1.2', ok: true, text: 'step two' },
      { kind: 'said', who: 'app', text: 'Working memory is nearly full: write a handoff.', handoff: true },
      { kind: 'model' },
      { kind: 'said', who: 'agent', text: 'Handoff: step one done, step two done, next is three.', handoff: true },
      { kind: 'forgot', keep_from: 8, note: 'Handoff: step one done, step two done, next is three.', by: 'agent' },
      { kind: 'shown', system: 'S2', tools: [shell] },
      { kind: 'model' },
      { kind: 'said', who: 'agent', text: 'Step three.' },
      { kind: 'turn-end', n: 1, reason: 'done' },
    );
    sound(read);
    const context = rebuild(read);
    expect(context.system).toBe('S2');
    expect(outline(context.messages)).toEqual([
      `app: Handoff: step one done, step two done, next is three.\n\n${KEPT_STEPS}`,
      'agent:  -> c1.2',
      'tool c1.2: step two',
      'agent: Step three.',
    ]);
  });

  it('a forgot that would split a call from its result is reported, and the context stays sendable', () => {
    const read = record(
      session('s5b'),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'said', who: 'person', text: 'Go.' },
      { kind: 'model' },
      { kind: 'call', id: 'c1.1', tool: 'shell', args: {} }, // line 4
      { kind: 'result', call: 'c1.1', ok: true, text: 'out' }, // line 5
      { kind: 'forgot', keep_from: 5, note: 'Handoff.', by: 'agent' },
      { kind: 'turn-end', n: 1, reason: 'done' },
    );
    expect(check(read.lines).broken).toEqual(['line 6: forgot splits call c1.1 from its result']);
    const context = rebuild(read);
    expect(outline(context.messages)).toEqual(['app: Handoff.']);
    expect(context.problems).toEqual(['forgot at line 6 splits a call from its result']);
  });
});

describe('6. importing from the old SC', () => {
  it('the old conversation is material the app hands over, not anyone\'s words here', () => {
    const read = record(
      session('s6', { from: { imported: 'scream-code', title: 'Login page' } }),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'said', who: 'app', text: 'An earlier conversation, brought in from scream-code.', file: 'files/import-1a2b.md', imported: { from: 'scream-code', at: '2026-11-30T02:00:00.000Z' } },
      { kind: 'said', who: 'person', text: 'Carry on with this.' },
      { kind: 'model' },
      { kind: 'said', who: 'agent', text: 'Picking up where it stopped.' },
      { kind: 'turn-end', n: 1, reason: 'done' },
    );
    sound(read);
    const [handed] = rebuild(read).messages;
    expect(handed).toMatchObject({ role: 'user', who: 'app' });
    expect(handed?.parts).toEqual([
      { type: 'text', text: 'An earlier conversation, brought in from scream-code.' },
      { type: 'file', path: 'files/import-1a2b.md' },
    ]);
  });
});

describe('7. power lost, then reopened', () => {
  const lines: Draft[] = [
    session('s7'),
    { kind: 'turn-start', n: 1, after: 0, by: 'person' },
    { kind: 'said', who: 'person', text: 'Migrate.' },
    { kind: 'model' },
    { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'migrate' } },
    { kind: 'gate', call: 'c1.1', allow: true, by: 'rule' },
  ];

  it('a torn last line is skipped; the unfinished turn still gives a sendable context', () => {
    const text = record(...lines).lines.map(({ line: _line, ...fact }) => writeLine(fact as Fact)).join('');
    const read = readLines(`${text}{"kind":"result","at":"2026-12-16T07:30:06.000Z","call":"c1.1","ok":tr`);
    expect(read.torn).toBe(true);
    const checked = check(read.lines);
    expect(checked).toEqual({ broken: [], unfinished: true });
    const context = rebuild(read);
    expect(outline(context.messages).at(-1)).toBe(`tool c1.1 (failed): ${LOST_RESULT}`);
  });

  it('the reopen writes what happened: the call was lost, the turn was lost', () => {
    const read = record(
      ...lines,
      { kind: 'result', call: 'c1.1', ok: false, lost: true, text: 'The program stopped while this ran; whether it finished is unknown.' },
      { kind: 'turn-end', n: 1, reason: 'lost', by: 'app' },
    );
    sound(read);
    expect(check(read.lines).unfinished).toBe(false);
    expect(rebuild(read).problems).toEqual([]);
  });
});

describe('a script calling sccode', () => {
  it('nested calls are recorded with their gates and results, and the model sees only the script\'s result', () => {
    const read = record(
      session('s8'),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'said', who: 'person', text: 'Search and summarise.' },
      { kind: 'model' },
      { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'python search.py' } },
      { kind: 'gate', call: 'c1.1', allow: true, by: 'rule' },
      { kind: 'call', id: 'c1.1.1', tool: 'web.search', args: { q: 'x' }, parent: 'c1.1' },
      { kind: 'gate', call: 'c1.1.1', allow: true, by: 'rule' },
      { kind: 'result', call: 'c1.1.1', ok: true, text: '10 results' },
      { kind: 'result', call: 'c1.1', ok: true, text: 'summary written' },
      { kind: 'model' },
      { kind: 'said', who: 'agent', text: 'Done.' },
      { kind: 'turn-end', n: 1, reason: 'done' },
    );
    sound(read);
    const context = rebuild(read);
    expect(outline(context.messages)).toEqual(['person: Search and summarise.', 'agent:  -> c1.1', 'tool c1.1: summary written', 'agent: Done.']);
    expect(context.problems).toEqual([]);
  });

  it('a call made inside a nested one: both go on with the command they are in, past the end of its turn', () => {
    const lines = (job: boolean) =>
      record(
        session('s10'),
        { kind: 'turn-start', n: 1, after: 0, by: 'person' },
        { kind: 'call', id: 'c1.1', tool: 'shell', args: {} },
        { kind: 'call', id: 'c1.1.1', tool: 'goal.done', args: {}, parent: 'c1.1' },
        { kind: 'call', id: 'c1.1.1.1', tool: 'shell', args: {}, parent: 'c1.1.1' },
        { kind: 'result', call: 'c1.1', ok: true, text: 'on', ...(job ? { job } : {}) },
        { kind: 'turn-end', n: 1, reason: 'done' },
        { kind: 'gate', call: 'c1.1.1.1', allow: true, by: 'rule' },
        { kind: 'result', call: 'c1.1.1.1', ok: true, text: 'passed' },
        { kind: 'call', id: 'c1.1.1.2', tool: 'web.fetch', args: {}, parent: 'c1.1.1' },
        { kind: 'result', call: 'c1.1.1.2', ok: true, text: 'fetched' },
        { kind: 'result', call: 'c1.1.1', ok: true, text: 'done' },
      ).lines;
    expect(check(lines(true)).broken).toEqual([]);
    expect(check(lines(false)).broken).toContain('line 7: gate outside a turn');
  });

  it('a nested call from a call that already ended is reported', () => {
    const read = record(
      session('s9'),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'model' },
      { kind: 'call', id: 'c1.1', tool: 'shell', args: {} },
      { kind: 'result', call: 'c1.1', ok: true, text: 'done' },
      { kind: 'call', id: 'c1.1.1', tool: 'web.search', args: {}, parent: 'c1.1' },
      { kind: 'result', call: 'c1.1.1', ok: true, text: 'late' },
      { kind: 'turn-end', n: 1, reason: 'done' },
    );
    expect(check(read.lines).broken).toEqual(['line 5: nested call c1.1.1 comes from c1.1, which is not running']);
  });
});

describe('reading lines', () => {
  it('skips kinds it does not know, keeps fields it does not know, and counts every line', () => {
    const read = readLines(
      [
        '{"kind":"session","at":"2026-12-16T07:30:00.000Z","format":1,"id":"s","project":"/p","app":"a","parent":null,"from":null}',
        '{"kind":"dream","at":"2026-12-16T07:30:01.000Z"}',
        '{"kind":"turn-start","at":"2026-12-16T07:30:02.000Z","n":1,"after":0,"by":"person","mood":"calm"}',
        'not json',
        '',
      ].join('\n'),
    );
    expect(read.unknown).toEqual([1]);
    expect(read.broken).toEqual([3]);
    expect(read.torn).toBe(false);
    expect(read.lines.map((line) => line.line)).toEqual([0, 2]);
    expect(read.lines[1]).toMatchObject({ kind: 'turn-start', mood: 'calm' });
  });
});

describe('what check holds the record to', () => {
  it('undos only between turns, settings in one too; a turn goes on from where the record stands; a library call ends before its call', () => {
    const lines = record(
      session('s'),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'set', what: 'permission', to: 'trust', by: 'person' },
      { kind: 'call', id: 'c1.1', tool: 'shell', args: {} },
      { kind: 'call', id: 'c1.1.1', tool: 'web.fetch', args: {}, parent: 'c1.1' },
      { kind: 'result', call: 'c1.1', ok: true, text: 'done' },
      { kind: 'result', call: 'c1.1.1', ok: true, text: 'late' },
      { kind: 'undo', to: 0, by: 'person' },
      { kind: 'turn-end', n: 1, reason: 'done' },
      { kind: 'undo', to: 0, by: 'person' },
      { kind: 'turn-start', n: 2, after: 1, by: 'person' },
      { kind: 'turn-end', n: 2, reason: 'done' },
    ).lines;
    expect(check(lines).broken).toEqual([
      'line 5: call c1.1 has its result while c1.1.1, called inside it, still runs',
      'line 7: an undo inside turn 1',
      'line 10: turn 2 continues from turn 1, but the record stands at turn 0',
    ]);
  });

  it('the snapshot from before a turn may come within it; its last one, and that of another turn, may not', () => {
    const tree = 'a'.repeat(40);
    const lines = record(
      session('s'),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'snapshot', turn: 1, edge: 'start', tree },
      { kind: 'snapshot', turn: 1, edge: 'end', tree },
      { kind: 'snapshot', turn: 2, edge: 'start', tree },
      { kind: 'turn-end', n: 1, reason: 'done' },
      { kind: 'snapshot', turn: 1, edge: 'end', tree },
    ).lines;
    expect(check(lines).broken).toEqual(['line 3: a snapshot inside turn 1', 'line 4: a snapshot inside turn 1']);
  });
});

describe('a field a later version adds to a line', () => {
  it('is kept with the line, and the record is read, held to its rules and rebuilt as without it', () => {
    const facts: Draft[] = [
      session('s'),
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'said', who: 'person', text: 'Go.' },
      { kind: 'model', finish: 'calls' },
      { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'ls' } },
      { kind: 'result', call: 'c1.1', ok: true, text: 'a' },
      { kind: 'turn-end', n: 1, reason: 'done' },
    ];
    const later = record(...facts.map((fact) => ({ ...fact, later: { on: ['a', 1] } }) as unknown as Draft));
    expect([later.unknown, later.broken, later.torn]).toEqual([[], [], false]);
    expect(later.lines.every((line) => 'later' in line)).toBe(true);
    sound(later);
    expect(rebuild(later)).toEqual(rebuild(record(...facts)));
  });
});
