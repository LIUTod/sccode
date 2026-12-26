/** Work that goes on without a word is one stretch, the thoughts between its steps in it. */

import { describe, expect, it } from 'vitest';

import type { CallView, Item } from '@sccode/session/transcript';

import { runAt, workOf, type Piece } from './stretches.ts';

const call = (id: string, tool = 'shell'): CallView => ({ id, tool, args: {}, nested: [], result: { ok: true } });
const work = (line: number, ...calls: CallView[]): Item => ({ kind: 'work', calls, line });
const thought = (line: number, text: string, thinkMs?: number): Item => ({ kind: 'words', who: 'agent', parts: [{ type: 'think', text }], line, ...(thinkMs === undefined ? {} : { thinkMs }) });
const words = (line: number, text: string): Item => ({ kind: 'words', who: 'agent', parts: [{ type: 'think', text: 'hm' }, { type: 'text', text }], line });
const never = (): boolean => false;
const run = (items: readonly Item[], from = 0, live = false, parted: (after: number, before: number) => boolean = never) => runAt(items, items.map((_, n) => `k${String(n)}`), from, parted, live);
/** `key: a (thought) b …`, a word for each piece. */
const said = (pieces: readonly Piece[] | undefined): string[] =>
  (pieces ?? []).map((piece) =>
    piece.kind === 'steps' ? `${piece.key}: ${[...piece.calls.map((one) => one.id), ''].map((id) => [...(piece.thoughts.has(id) ? [`(${piece.thoughts.get(id)!.text.replaceAll('\n\n', ' + ')})`] : []), id].join(' ')).join(' ').trim()}` : piece.kind === 'thought' ? `${piece.key}: (${piece.thinking.text.replaceAll('\n\n', ' + ')})` : `${piece.key}: ${piece.kind}`,
  );

describe('a stretch of work', () => {
  it('goes on over the thoughts between its steps, and keeps each before the step it led to', () => {
    const items = [thought(1, 'one', 900), work(2, call('a')), thought(3, 'two'), work(4, call('b'), call('c')), words(5, 'Done.')];
    const found = run(items)!;
    expect(found.to).toBe(3);
    expect(said(found.pieces)).toEqual(['k0: (one) a (two) b c']);
    expect(found.pieces[0]).toMatchObject({ thoughts: new Map([['a', { key: 'k0', text: 'one', ms: 900 }], ['b', { key: 'k2', text: 'two' }]]) });
  });

  it('a thought at its end is of it while the turn goes on, and a row of its own once nothing followed', () => {
    const items = [work(1, call('a')), thought(2, 'and then')];
    expect(run(items, 0, true)).toMatchObject({ to: 1 });
    expect(said(run(items, 0, true)!.pieces)).toEqual(['k0: a (and then)']);
    expect(run(items)).toMatchObject({ to: 0 });
    expect(said(run(items)!.pieces)).toEqual(['k0: a']);
  });

  it('words, and what the window says in between, end it; thoughts alone are none', () => {
    const items = [work(1, call('a')), words(2, 'Now the rest.'), work(3, call('b')), thought(5, 'x'), work(6, call('c'))];
    expect(run(items)!.to).toBe(0);
    expect(run(items, 1)).toBeUndefined();
    expect(run(items, 2)!.to).toBe(4);
    expect(run(items, 2, false, (after, before) => after < 4 && before > 4)!.to).toBe(2);
    expect(run([thought(1, 'only')], 0, true)).toBeUndefined();
  });

  it('a question and members given tasks together are cards of their own, a key for each piece', () => {
    const items = [thought(1, 'ask'), work(2, call('q', 'ask'), call('b')), thought(3, 'split'), work(4, call('m1', 'member'), call('m2', 'member')), thought(5, 'last'), work(6, call('c'))];
    const { pieces } = run(items)!;
    expect(said(pieces)).toEqual(['k0: (ask)', 'k1:q: ask', 'k1.b: b (split)', 'k3:m1: crew', 'k4: (last) c']);
    expect(new Set(pieces.map((piece) => piece.key)).size).toBe(pieces.length);
  });

  it('questions asked one after another are one card; a step between them parts them', () => {
    const [{ calls } = { calls: [] }, ...rest] = run([work(1, call('q1', 'ask'), call('q2', 'ask'), call('b'), call('q3', 'ask'))])!.pieces as Extract<Piece, { calls: unknown }>[];
    expect(calls.map((one) => one.id)).toEqual(['q1', 'q2']);
    expect(rest.map((piece) => [piece.kind, piece.calls.map((one) => one.id)])).toEqual([['steps', ['b']], ['ask', ['q3']]]);
  });

  it('questions that wait have no row, and the steps beside them are one stretch; the first answer makes them a card', () => {
    const waits = (id: string): CallView => ({ id, tool: 'ask', args: {}, nested: [] });
    const items = [work(1, call('a')), thought(2, 'which'), work(3, waits('q1'), waits('q2'), call('b'))];
    expect(said(run(items, 0, true)!.pieces)).toEqual(['k0: a (which) b']);
    expect(said(run([work(1, waits('q1'))], 0, true)!.pieces)).toEqual([]);
    expect(said(run([items[0]!, items[1]!, work(3, call('q1', 'ask'), waits('q2'), call('b'))], 0, true)!.pieces)).toEqual(['k0: a (which)', 'k2:q1: ask', 'k2.b: b']);
    // The turn is over, and nobody answered: the card says so.
    expect(said(run(items)!.pieces)).toEqual(['k0: a (which)', 'k2:q1: ask', 'k2.b: b']);
  });

  it('the to-do list is no step: the thought before it is one with the next, for as long as both took', () => {
    const items = [thought(1, 'plan'), work(2, call('t', 'todo')), thought(3, 'go'), work(4, call('a'))];
    expect(said(run(items)!.pieces)).toEqual(['k0: (plan + go) a']);
    expect(said(run([work(1, call('t', 'todo'))])!.pieces)).toEqual([]);
    const ticked = [thought(1, 'one', 900), work(2, call('t1', 'todo')), thought(3, 'two'), work(4, call('t2', 'todo')), thought(5, 'three', 2_000), work(6, call('t3', 'todo'))];
    expect(run(ticked)!.pieces).toEqual([{ kind: 'thought', key: 'k0', thinking: { key: 'k0', text: 'one\n\ntwo\n\nthree', ms: 2_900 } }]);
  });

  it('is the same object while nothing in it changed, whatever follows it', () => {
    const items = [work(1, call('a')), thought(2, 'x'), work(3, call('b'))];
    const first = run(items)!.pieces;
    expect(run([...items, words(4, 'Done.')])!.pieces).toBe(first);
    expect(run([...items, thought(4, 'y'), work(5, call('c'))])!.pieces).not.toBe(first);
  });
});

describe('the work of a turn', () => {
  const worked = (...items: readonly Item[]) => workOf(items, items.map((_, n) => `k${String(n)}`));
  const told = ({ calls, thoughts }: ReturnType<typeof workOf>): string => [...calls.map((one) => one.id), ''].flatMap((id) => [...(thoughts.has(id) ? [`(${thoughts.get(id)!.text.replaceAll('\n\n', ' + ')})`] : []), ...(id === '' ? [] : [id])]).join(' ');

  it('is every step of it, whatever was said between them, with what was thought before each and at the end', () => {
    expect(told(worked(thought(1, 'one'), work(2, call('a')), words(3, 'Now the rest.'), thought(4, 'two'), work(5, call('b'), call('c')), words(6, 'Done.')))).toBe('(one) a (hm + two) b c (hm)');
    expect(worked(words(1, 'Done.')).thoughts.get('')).toMatchObject({ key: 'k0' });
  });

  it('leaves out what has rows of its own: questions, and members given tasks together', () => {
    expect(told(worked(work(1, call('q', 'ask'), call('a')), work(2, call('m1', 'member'), call('m2', 'member')), work(3, call('m3', 'member'))))).toBe('a m3');
  });

  it('is nothing where it only spoke', () => {
    const spoken: Item = { kind: 'words', who: 'agent', parts: [{ type: 'text', text: 'Hello.' }], line: 1 };
    expect(worked(spoken)).toMatchObject({ calls: [] });
    expect(worked(spoken).thoughts.size).toBe(0);
  });
});
