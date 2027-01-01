import { describe, expect, it } from 'vitest';

import type { CallView } from '@sccode/session/transcript';

import { chaptersOf, failuresOf, folded, lastWords, squaresOf, stretchesOf, toneOf, type Part } from './course.ts';

const at = (seconds: number): string => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();
const call = (id: string, tool: string, { ok = true, began = 0, ms = 1000, ...rest }: Partial<Omit<CallView, 'began'>> & { readonly ok?: boolean; readonly began?: number; readonly ms?: number } = {}): CallView => ({ id, tool, args: { path: `${id}.ts` }, began: at(began), result: { ok, text: '', ms }, nested: [], ...rest });
const words = (key: string, second = 0, on = false): Part<string> => ({ kind: 'words', key, text: `said ${key}`, body: `row ${key}`, at: at(second), ...(on ? { on } : {}) });
const steps = (key: string, ...calls: readonly CallView[]): Part<string> => ({ kind: 'steps', key, calls, thoughts: new Map() });
const thought = (key: string): Part<string> => ({ kind: 'thought', key, body: `thought ${key}`, thinking: { key, text: `thought ${key}` } });
const crew = (key: string, ...ids: readonly string[]): Part<string> => ({ kind: 'crew', key, calls: ids.map((id) => call(id, 'member', { args: { name: id } })) });

describe('the chapters of a turn', () => {
  it('begin where the model said something, and hold the steps that followed', () => {
    const chapters = chaptersOf([steps('s0', call('a', 'read')), words('w1'), steps('s1', call('b', 'read'), call('c', 'shell')), words('w2'), words('w3'), steps('s3', call('d', 'edit'))]);
    expect(chapters.map(({ text, calls }) => [text, calls.map(({ id }) => id).join('')])).toEqual([['', 'a'], ['said w1', 'bc'], ['said w2', ''], ['said w3', 'd']]);
  });

  it('keep the pieces of long words together, and what was thought with what came after it', () => {
    const chapters = chaptersOf([words('w1'), words('w1/2', 0, true), steps('s1', call('a', 'read')), thought('t'), words('w2'), steps('s2', call('b', 'read'))]);
    expect(chapters.map(({ rows }) => rows)).toEqual([['row w1', 'row w1/2'], ['thought t', 'row w2']]);
  });

  it('have what was thought last after the last steps, and as one of its own where there are none', () => {
    const [only, ...none] = chaptersOf([steps('s1', call('a', 'read')), thought('t'), thought('u')]);
    expect(none).toEqual([]);
    expect(only!.thoughts.get('')).toMatchObject({ key: 't', text: 'thought t\n\nthought u' });
    expect(chaptersOf([steps('s1', call('a', 'read')), words('w'), thought('t')]).map(({ rows }) => rows)).toEqual([[], ['row w'], ['thought t']]);
  });

  it('take as long as from their words to the end of the last of their steps', () => {
    const [first, second] = chaptersOf([words('w1', 10), steps('s1', call('a', 'read', { began: 12, ms: 9000 }), call('b', 'read', { began: 12, ms: 1000 })), steps('s2')]);
    expect(first!.ms).toBe(11_000);
    expect(second).toBeUndefined();
    expect(chaptersOf([words('w1')])[0]!.ms).toBeUndefined();
  });
});

describe('members given tasks together, in the line of their turn', () => {
  const told = (...parts: readonly Part<string>[]): string[] =>
    chaptersOf(parts).flatMap((chapter) => [chapter.text, ...stretchesOf(chapter).map(({ calls, thoughts, crew: its }) => `${its ? 'crew' : 'steps'}: ${calls.map(({ id }) => `${thoughts.has(id) ? `(${thoughts.get(id)!.key}) ` : ''}${id}`).join(' ')}${thoughts.has('') ? ` (${thoughts.get('')!.key})` : ''}`)]);

  it('stand where they were given their tasks, with what was thought before them and after', () => {
    expect(told(thought('t1'), crew('m', 'a', 'b'), thought('t2'))).toEqual(['', 'steps:  (t1)', 'crew: a b', 'steps:  (t2)']);
    expect(told(steps('s1', call('x', 'read')), crew('m', 'a', 'b'), steps('s2', call('y', 'read')))).toEqual(['', 'steps: x', 'crew: a b', 'steps: y']);
  });

  it('keep each thought before what it led to, also with other members after', () => {
    const led = (key: string, before: string, ...calls: readonly CallView[]): Part<string> => ({ kind: 'steps', key, calls, thoughts: new Map([[before, { key: `t-${key}`, text: 'hm' }]]) });
    expect(told(led('s1', '', call('x', 'read')), crew('m1', 'a', 'b'), led('s2', '', call('y', 'read')), crew('m2', 'c', 'd'), thought('t'))).toEqual(['', 'steps: x (t-s1)', 'crew: a b', 'steps: y (t-s2)', 'crew: c d', 'steps:  (t)']);
  });

  it('are told apart from those given theirs in another step', () => {
    expect(told(crew('m1', 'a', 'b'), crew('m2', 'c', 'd'), steps('s', call('e', 'member')))).toEqual(['', 'crew: a b', 'crew: c d', 'steps: e']);
  });

  it('are a square each, by how each ended', () => {
    const came = (id: string, ok: boolean, text: string): CallView => ({ ...call(id, 'member', { args: { name: id } }), result: { ok, text, ms: 5 } });
    const its = [came('a', true, 'Member a: done, 3 steps.\n\nFine.'), came('b', false, 'Member b: failed (no key), 0 steps.'), came('c', false, 'Member c: stopped, 2 steps.'), came('d', true, 'Member d is working on it; you are told when it ends.')];
    expect(its.map((one) => toneOf(one))).toEqual(['ran', 'bad', 'not', 'ran']);
    expect(failuresOf([{ calls: its }])).toBe(1);
  });
});

describe('the squares of a turn', () => {
  it('are as dark as what a step touched', () => {
    expect(['read', 'shell', 'edit', 'write', 'python'].map((tool) => toneOf(call('a', tool)))).toEqual(['saw', 'ran', 'did', 'did', 'ran']);
    expect(toneOf(call('a', 'python', { nested: [call('b', 'read'), call('c', 'edit')] }))).toBe('did');
    expect(toneOf(call('a', 'shell', { ok: false }))).toBe('bad');
    expect(toneOf(call('a', 'shell', { gate: { allow: false, by: 'person' } }))).toBe('not');
    expect(toneOf({ id: 'a', tool: 'shell', args: {}, nested: [] })).toBe('not');
  });

  it('are one for each step, by chapter; of very many each stands for some, and says the most of them', () => {
    const chapters = [{ calls: [call('a', 'read'), call('b', 'read')] }, { calls: [call('c', 'edit')] }];
    expect(squaresOf(chapters).map((one) => one.map(({ tone }) => tone))).toEqual([['saw', 'saw'], ['did']]);
    const many = Array.from({ length: 1000 }, (_, n) => call(`s${String(n)}`, 'read', { ok: n !== 501 }));
    const [squares] = squaresOf([{ calls: many }]);
    expect(squares!.length).toBeLessThanOrEqual(160);
    expect(squares!.filter(({ tone }) => tone === 'bad').map((one) => one.call.id)).toEqual(['s501']);
    expect(squares!.flatMap(({ calls }) => calls)).toHaveLength(1000);
    expect(failuresOf([{ calls: many }])).toBe(1);
    // Many chapters of a few steps are no more squares than one of many, and each square knows its chapter.
    const few = squaresOf(many.map((one) => ({ calls: [one] })));
    expect(few.flat().length).toBeLessThanOrEqual(160);
    expect(few.flat().find(({ tone }) => tone === 'bad')).toMatchObject({ chapter: 501, call: { id: 's501' } });
  });
});

describe('what is folded of a turn', () => {
  interface Row {
    readonly name: string;
    readonly part?: Part<string>;
  }
  const row = (part: Part<string>): Row => ({ name: part.key, part });
  const other = (name: string): Row => ({ name });
  const beside = ({ name }: Row): boolean => name.startsWith('note');
  const seen = (...rows: readonly Row[]): string[] => folded<Row, string>(rows, beside).map((one) => ('row' in one ? one.row.name : `[${one.rows.map(({ name }) => name).join(' ')}]`));
  const two = [call('a', 'read'), call('b', 'read')];

  it('is all that led to the last words', () => {
    expect(seen(other('person'), row(words('w1')), row(steps('s1', ...two)), row(words('w2')), row(steps('s2', call('c', 'shell'))), row(words('end')), row(words('end/2', 0, true)))).toEqual(['person', '[w1 s1 w2 s2]', 'end', 'end/2']);
  });

  it('leaves the whole of the answer open: words with no work after them but thinking and notes are of it', () => {
    // A to-do list marked done with the summary is no row at all: between them there is nothing, or only thinking.
    expect(seen(row(steps('s', ...two)), row(words('summary')), row(words('end')))).toEqual(['[s]', 'summary', 'end']);
    expect(seen(row(words('w')), row(steps('s', ...two)), row(words('summary')), row(words('summary/2', 0, true)), row(thought('t')), row(words('end')))).toEqual(['[w s]', 'summary', 'summary/2', 't', 'end']);
    expect(seen(row(steps('s', ...two)), row(words('summary')), row(steps('kept', call('k', 'remember'))), row(words('end')))).toEqual(['[s]', 'summary', 'kept', 'end']);
    // What was done after words makes them words on the way, and so do words of the person's.
    expect(seen(row(steps('s', ...two)), row(words('w')), row(steps('more', call('c', 'shell'), call('k', 'remember'))), row(words('end')))).toEqual(['[s w more]', 'end']);
    expect(seen(row(steps('s', ...two)), row(words('w')), other('added'), row(words('end')))).toEqual(['[s w]', 'added', 'end']);
  });

  it('has words on the way told from the last ones, also while the turn runs', () => {
    const on = (more: boolean, ...rows: readonly Row[]): string[] => rows.slice(0, Math.max(0, lastWords(rows, more))).filter(({ part }) => part?.kind === 'words').map(({ name }) => name);
    const [w1, w2, s1, s2, kept] = [row(words('w1')), row(words('w2')), row(steps('s1', ...two)), row(steps('s2', call('c', 'shell'))), row(steps('kept', call('k', 'remember')))];
    // The newest are not on the way, whatever is done after them, until others come: those that still come out are others.
    expect(on(false, w1)).toEqual([]);
    expect(on(false, w1, s1)).toEqual([]);
    expect(on(true, w1, s1)).toEqual(['w1']);
    expect(on(false, w1, s1, w2, s2)).toEqual(['w1']);
    expect(on(true, w1, s1, w2, s2)).toEqual(['w1', 'w2']);
    // A note kept between them does not part the answer.
    expect(on(false, w1, s1, w2, kept, row(words('end')))).toEqual(['w1']);
    expect(on(true, w1, s1, w2, kept)).toEqual(['w1']);
    // One step alone is not folded, and the words before it are on the way all the same.
    expect(on(false, w1, s2, row(words('end')))).toEqual(['w1']);
    expect(on(false, other('person'), s1)).toEqual([]);
    expect(on(true, other('person'), s1)).toEqual([]);
  });

  it('leaves what is not the agent\'s work in its place, a line on each side of it', () => {
    expect(seen(row(steps('s1', ...two)), other('added'), row(words('w')), row(steps('s2', ...two)), row(words('end')))).toEqual(['[s1]', 'added', '[w s2]', 'end']);
  });

  it('has the members in it, and what was thought around them', () => {
    expect(seen(other('person'), row(thought('t1')), row(crew('m', 'a', 'b')), row(thought('t2')), row(words('end')))).toEqual(['person', '[t1 m t2]', 'end']);
  });

  it('puts what is noted of a step under the line', () => {
    expect(seen(row(steps('s1', ...two)), other('note 1'), row(words('w')), row(steps('s2', ...two)), other('note 2'), row(words('end')))).toEqual(['[s1 w s2]', 'note 1', 'note 2', 'end']);
  });

  it('is nothing where there is one step, no words, or only work after them', () => {
    expect(seen(row(words('w')), row(steps('s', call('a', 'read'))), row(words('end')))).toEqual(['w', 's', 'end']);
    expect(seen(other('person'), row(steps('s', ...two)))).toEqual(['person', 's']);
    expect(seen(row(words('w')), row(steps('s', ...two)))).toEqual(['w', 's']);
  });
});
