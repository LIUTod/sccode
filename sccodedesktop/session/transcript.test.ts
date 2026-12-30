/** How a record reads to a person: turns, words, work in segments, handoffs, undos. */

import { describe, expect, it } from 'vitest';

import type { Fact, Line } from '@sccode/home/format';

import { cutOff, goOnNews } from './cutoff.ts';
import { HANDOFF, HANDOFF_ASKED } from './handoff.ts';
import { transcript, type TurnView } from './transcript.ts';
import { turnLine } from './words.ts';

type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> & { at?: string } : never) : never;
function record(...facts: Draft[]): Line[] {
  return facts.map((fact, line) => ({ at: `2026-12-17T09:00:${String(line).padStart(2, '0')}.000Z`, ...fact, line }) as Line);
}
const turn = (n: number, after: number, ...inside: Draft[]): Draft[] => [{ kind: 'turn-start', n, after, by: 'person' }, { kind: 'said', who: 'person', text: `turn ${String(n)}` }, ...inside, { kind: 'turn-end', n, reason: 'done' }];

describe('a turn as it reads', () => {
  it('done without a word at its end: it says so; one that said something, or was stopped, does not', () => {
    const work: Draft[] = [
      { kind: 'model', in: 1, out: 1, finish: 'calls' },
      { kind: 'said', who: 'agent', text: 'Looking.' },
      { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'ls' } },
      { kind: 'gate', call: 'c1.1', allow: true, by: 'rule', rule: 'confined' },
      { kind: 'result', call: 'c1.1', ok: true, text: 'a.ts', ms: 1 },
    ];
    const left = (...last: Draft[]): unknown => transcript(record({ kind: 'session', format: 1, id: 's', project: '/p', app: 't', parent: null, from: null }, ...turn(1, 0, ...work, ...last))).turns[0]!.left;
    expect(left({ kind: 'model', in: 1, out: 0, finish: 'end' })).toBe('empty');
    expect(left({ kind: 'model', in: 1, out: 1, finish: 'end' }, { kind: 'said', who: 'agent', text: ' ' })).toBe('empty');
    expect(left({ kind: 'model', in: 1, out: 1, finish: 'end' }, { kind: 'said', who: 'agent', text: 'Done.' })).toBeUndefined();
    // Asked on after an answer, it had nothing more to say.
    expect(left({ kind: 'model', in: 1, out: 1, finish: 'end' }, { kind: 'said', who: 'agent', text: 'Done.' }, { kind: 'said', who: 'app', text: 'The turn goes on.' }, { kind: 'model', in: 1, out: 0, finish: 'end' })).toBeUndefined();
  });

  it('what the last answer of a turn left is part of how it ended, and the person can have it go on', () => {
    const ended = (end: object): TurnView =>
      transcript(record({ kind: 'session', format: 1, id: 's', project: '/p', app: 't', parent: null, from: null }, { kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'said', who: 'agent', text: 'Let me check the logs.' }, { kind: 'turn-end', n: 1, reason: 'done', ...end } as Draft)).turns[0]!;
    const news = (turn: TurnView): string => goOnNews(turn, new Date('2026-12-17T10:00:00.000Z')).split('\n')[0]!;
    const named = ended({ left: 'named' });
    expect([named.state, named.left, cutOff(named)]).toEqual(['done', 'named', 'named']);
    expect(news(named)).toBe('Turn 1 was cut off at 2026-12-17T09:00:03.000Z: the answer that ended it named a next step, and nothing of that step was done.');
    expect(news(ended({ left: 'written' }))).toContain('held a tool call written as words');
    expect(news(ended({ left: 'empty' }))).toContain('had no words');
    expect(news(ended({ left: 'commentary' }))).toBe('Turn 1 was cut off at 2026-12-17T09:00:03.000Z: the answer that ended it was words on the way, as the model service marks them.');
    expect(turnLine(ended({ left: 'commentary' }), 'zh')).toMatch(/^最后的回复只是中途说明，没有最终回复 · /);
    // The answer reached the output limit each time it was asked for the rest of it.
    expect(cutOff(ended({ reason: 'cut' }))).toBe('limit');
    expect(news(ended({ reason: 'cut' }))).toContain('reached the output limit');
    // A record from before says nothing of it.
    expect([ended({}).left, cutOff(ended({}))]).toEqual([undefined, undefined]);
  });

  it('several messages of one answer read as so many paragraphs, whatever stood between them', () => {
    const [said] = transcript(record({ kind: 'session', format: 1, id: 's', project: '/p', app: 't', parent: null, from: null }, { kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'said', who: 'agent', parts: [{ type: 'text', text: 'I read both.', phase: 'commentary' }, { type: 'think', text: 'So.' }, { type: 'text', text: 'Now the test.', phase: 'commentary', after: 1 }] })).turns[0]!.items;
    expect(said).toMatchObject({ kind: 'words', parts: [{ type: 'text', text: 'I read both.\n\nNow the test.' }, { type: 'think', text: 'So.' }] });
  });

  it('cut off by a crash, it is over when it was last at work, not when its record was opened again and mended', () => {
    const next = '2026-12-18T08:30:00.000Z';
    const cut = (...mended: Draft[]) =>
      transcript(
        record(
          { kind: 'session', format: 1, id: 's', project: '/p', app: 't', parent: null, from: null },
          { kind: 'turn-start', n: 1, after: 0, by: 'person' },
          { kind: 'said', who: 'person', text: 'go' },
          { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'pnpm test' } },
          { kind: 'gate', call: 'c1.1', allow: true, by: 'rule', rule: 'confined' },
          ...mended,
        ),
      ).turns[0]!;
    const lost = cut({ kind: 'result', call: 'c1.1', ok: false, text: 'No result.', lost: true, at: next }, { kind: 'turn-end', n: 1, reason: 'lost', by: 'app', at: next });
    expect(lost).toMatchObject({ state: 'lost', started: '2026-12-17T09:00:01.000Z', ended: '2026-12-17T09:00:04.000Z' });
    expect(turnLine(lost, 'zh')).toBe('已中断 · 用时 3 秒 · 1 步');
    // One that was closed was at work until then.
    expect(cut({ kind: 'turn-end', n: 1, reason: 'stopped', by: 'app', at: next }).ended).toBe(next);
  });

  it('words, and the work between them gathered into one segment per stretch', () => {
    const view = transcript(
      record(
        { kind: 'session', format: 1, id: 's', project: '/p', app: 't', parent: null, from: null },
        ...turn(
          1,
          0,
          { kind: 'shown', system: 'S', tools: [] },
          { kind: 'model', in: 100, out: 10 },
          { kind: 'said', who: 'agent', text: 'Looking.' },
          { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'ls' } },
          { kind: 'gate', call: 'c1.1', allow: true, by: 'rule', rule: 'confined' },
          { kind: 'result', call: 'c1.1', ok: true, text: 'a.ts', ms: 12 },
          { kind: 'model', in: 90, out: 5, before: { tries: 1, ms: 40, why: 'service', in: 30 } },
          // Calls with no words before them belong to the same stretch of work.
          { kind: 'call', id: 'c1.2', tool: 'edit', args: { path: 'a.ts' } },
          { kind: 'gate', call: 'c1.2', allow: true, by: 'rule', rule: 'writable' },
          { kind: 'result', call: 'c1.2', ok: true, text: 'Edited', changed: [{ path: '/p/a.ts', before: 'files/1', after: 'files/2' }] },
          { kind: 'model', in: 130, out: 20 },
          { kind: 'said', who: 'agent', text: 'Done.' },
        ),
      ),
    );
    expect(view.current).toBe(1);
    const [only] = view.turns;
    expect(only).toMatchObject({ n: 1, state: 'done', steps: 2, tokens: 385, changed: ['/p/a.ts'], started: '2026-12-17T09:00:01.000Z', ended: '2026-12-17T09:00:15.000Z' });
    expect(only!.items.map((item) => (item.kind === 'words' ? `${item.who}: ${item.parts[0]?.type === 'text' ? item.parts[0].text : ''}` : item.kind === 'work' ? `work: ${item.calls.map((call) => call.tool).join(', ')}` : item.kind))).toEqual([
      'person: turn 1',
      'agent: Looking.',
      'work: shell, edit',
      'agent: Done.',
    ]);
    const work = only!.items[2];
    expect(work?.kind === 'work' ? work.calls[0] : undefined).toEqual({ id: 'c1.1', tool: 'shell', args: { command: 'ls' }, began: '2026-12-17T09:00:07.000Z', gate: { allow: true, by: 'rule', rule: 'confined' }, result: { ok: true, text: 'a.ts', ms: 12 }, nested: [] });
  });

  it('a script\'s own calls sit under the call they came from; words added while it ran are marked; a handoff shows where it was', () => {
    const view = transcript(
      record(
        ...turn(
          1,
          0,
          { kind: 'call', id: 'c1.1', tool: 'python', args: { code: 'x' } },
          { kind: 'call', id: 'c1.1.1', tool: 'web.fetch', args: { url: 'u' }, parent: 'c1.1' },
          { kind: 'result', call: 'c1.1.1', ok: true, text: 'page' },
          { kind: 'result', call: 'c1.1', ok: true, text: 'summary' },
          { kind: 'said', who: 'person', text: 'shorter please', typedAt: '2026-12-17T09:00:03.500Z' },
          { kind: 'said', who: 'app', text: 'handoff please' },
          { kind: 'forgot', keep_from: 9, note: 'Handoff: …', by: 'agent' },
        ),
      ),
    );
    const items = view.turns[0]!.items;
    const work = items.find((item) => item.kind === 'work');
    expect(work?.kind === 'work' ? work.calls.map((call) => [call.id, call.nested.map((nested) => nested.id)]) : []).toEqual([['c1.1', ['c1.1.1']]]);
    expect(view.turns[0]!.steps).toBe(1);
    expect(items.find((item) => item.kind === 'words' && item.typedAt !== undefined)).toMatchObject({ who: 'person', typedAt: '2026-12-17T09:00:03.500Z' });
    expect(items.at(-1)).toMatchObject({ kind: 'handoff', note: 'Handoff: …', by: 'agent' });
  });

  it('a handoff reads as one thing: the program\'s request and the model\'s handoff fold into it, with why it was written', () => {
    const view = transcript(
      record(
        ...turn(1, 0, { kind: 'said', who: 'agent', text: 'Read.' }, { kind: 'said', who: 'app', text: HANDOFF }, { kind: 'said', who: 'agent', text: 'Handoff one.' }, { kind: 'forgot', keep_from: 6, note: 'Handoff one.', by: 'agent' }, { kind: 'said', who: 'agent', text: 'Done.' }),
        // The person asked for it between turns: a turn with no words of theirs.
        { kind: 'turn-start', n: 2, after: 1, by: 'person' },
        { kind: 'said', who: 'app', text: HANDOFF_ASKED },
        { kind: 'said', who: 'agent', text: 'Handoff two.' },
        { kind: 'forgot', keep_from: 13, note: 'Handoff two.', by: 'agent' },
        { kind: 'turn-end', n: 2, reason: 'done' },
        // The model could not write one: set aside all the same, by the program.
        ...turn(3, 2, { kind: 'said', who: 'app', text: HANDOFF }, { kind: 'forgot', keep_from: 18, note: 'set aside', by: 'app' }),
        // The model's own, through its hand: what came before it stays as it is.
        ...turn(4, 3, { kind: 'call', id: 'c4.1', tool: 'compact', args: { handoff: 'Mine.' } }, { kind: 'result', call: 'c4.1', ok: true, text: 'ok' }, { kind: 'forgot', keep_from: 25, note: 'Mine.', by: 'agent' }),
      ),
    );
    const shape = (n: number): unknown[] => view.turns[n]!.items.map((item) => (item.kind === 'handoff' ? `handoff ${item.why}` : item.kind === 'words' ? `${item.who}` : item.kind));
    expect(shape(0)).toEqual(['person', 'agent', 'handoff full', 'agent']);
    expect(shape(1)).toEqual(['handoff asked']);
    expect(shape(2)).toEqual(['person', 'handoff full']);
    expect(view.turns[2]!.items.at(-1)).toMatchObject({ by: 'app' });
    expect(shape(3)).toEqual(['person', 'work', 'handoff own']);
  });

  it('read as standing at an earlier turn, as a fork\'s parent is: that turn and the ones it came after', () => {
    const lines = record(...turn(1, 0), ...turn(2, 1), ...turn(3, 2));
    expect(transcript(lines, 2).turns.map((one) => one.n)).toEqual([1, 2]);
    expect(transcript(lines, 2).current).toBe(2);
    expect(transcript(lines).turns.map((one) => one.n)).toEqual([1, 2, 3]);
  });

  it('words in between start a new stretch of work', () => {
    const view = transcript(
      record(
        ...turn(
          1,
          0,
          { kind: 'call', id: 'c1.1', tool: 'shell', args: {} },
          { kind: 'result', call: 'c1.1', ok: true },
          { kind: 'said', who: 'agent', text: 'Now the tests.' },
          { kind: 'call', id: 'c1.2', tool: 'shell', args: {} },
          { kind: 'result', call: 'c1.2', ok: true },
        ),
      ),
    );
    expect(view.turns[0]!.items.map((item) => item.kind)).toEqual(['words', 'work', 'words', 'work']);
  });

  it('a turn still running says so', () => {
    const view = transcript(record({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'said', who: 'person', text: 'go' }));
    expect(view.turns[0]).toMatchObject({ state: 'running' });
    expect(view.turns[0]).not.toHaveProperty('ended');
  });
});

describe('undos', () => {
  it('the turns shown are the branch the conversation stands on; each undo sits where it happened, saying which turns it left out', () => {
    const view = transcript(record(...turn(1, 0), ...turn(2, 1), ...turn(3, 2), { kind: 'undo', to: 1, by: 'person', restored: ['/p/a.ts'], kept: [{ path: '/p/b.ts', why: 'changed' }] }, ...turn(4, 1)));
    expect(view.current).toBe(4);
    expect(view.turns.map((shown) => shown.n)).toEqual([1, 4]);
    expect(view.undos).toEqual([{ afterTurn: 1, from: 3, to: 1, left: [2, 3], returned: [], restored: ['/p/a.ts'], kept: [{ path: '/p/b.ts', why: 'changed' }], line: 9 }]);
  });

  it('back to a branch left before: it is shown again, and the undo that left it is told from where it stood', () => {
    const view = transcript(record(...turn(1, 0), ...turn(2, 1), { kind: 'undo', to: 1, by: 'person' }, ...turn(3, 1), { kind: 'undo', to: 2, by: 'person' }));
    expect(view.turns.map((shown) => shown.n)).toEqual([1, 2]);
    expect(view.undos.map((undo) => [undo.from, undo.to, undo.left, undo.returned])).toEqual([
      [2, 1, [2], []],
      [3, 2, [3], [2]],
    ]);
  });
});

describe('files put back', () => {
  const back = (path: string, before: string | undefined, after: string | undefined, part?: true) => ({ kind: 'restore' as const, by: 'person' as const, changed: [{ path, ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) }], ...(part === undefined ? {} : { part }) });

  it('between two turns are one line of the conversation, and none once they are back again', () => {
    const facts = [...turn(1, 0), back('/p/a.ts', 'files/2', 'files/1b', true), back('/p/n.ts', 'files/n', undefined), back('/p/b.ts', 'files/2', 'files/1')];
    expect(transcript(record(...facts)).restores).toEqual([
      { afterTurn: 1, files: [{ path: '/p/a.ts', before: 'files/2', after: 'files/1b', part: true }, { path: '/p/n.ts', before: 'files/n', part: false }, { path: '/p/b.ts', before: 'files/2', after: 'files/1', part: false }], lines: [3, 4, 5], line: 5 },
    ]);
    expect(transcript(record(...facts, back('/p/a.ts', 'files/1b', 'files/2', true), back('/p/n.ts', undefined, 'files/n'), back('/p/b.ts', 'files/1', 'files/2'))).restores).toEqual([]);
    // Whole after a part, then whole again: only the part is left.
    expect(transcript(record(...turn(1, 0), back('/p/a.ts', 'files/2', 'files/1b', true), back('/p/a.ts', 'files/1b', 'files/1'), back('/p/a.ts', 'files/1', 'files/1b'))).restores[0]?.files).toEqual([{ path: '/p/a.ts', before: 'files/2', after: 'files/1b', part: true }]);
  });

  it('each run where it happened; those of a branch left are not shown', () => {
    const view = transcript(record(...turn(1, 0), back('/p/a.ts', 'files/2', 'files/1'), ...turn(2, 1), back('/p/b.ts', 'files/2', 'files/1'), { kind: 'undo', to: 1, by: 'person' }, back('/p/c.ts', 'files/2', 'files/1'), ...turn(3, 1)));
    expect(view.restores.map((restore) => [restore.afterTurn, restore.files.map((file) => file.path)])).toEqual([
      [1, ['/p/a.ts']],
      [1, ['/p/c.ts']],
    ]);
  });
});
