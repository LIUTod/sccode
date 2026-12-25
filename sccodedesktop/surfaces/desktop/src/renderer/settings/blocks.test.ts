import { describe, expect, it } from 'vitest';

import { blocksOf, rowsOf, saidOf, sizeIn, standOf, toTry, type Connection } from './blocks.ts';
import type { Failed, Tried } from './trouble.ts';

const at = (host: string, more: Partial<Connection> = {}): Connection => ({ protocol: 'openai', model: 'm', baseUrl: `https://${host}/v1`, hasKey: false, ...more });
const keyed = (mask: string, ...keyWith: string[]): Partial<Connection> => ({ hasKey: true, keyMask: mask, ...(keyWith.length === 0 ? {} : { keyWith }) });
const failed = (why: Failed['why'], detail = ''): Failed => ({ answered: false, why, detail });
const answered = (ms: number): Tried => ({ answered: true, ms }) as Tried;

describe('the connections as the services they are of', () => {
  it('one block for a service and its key, in the order they stand in', () => {
    const models = {
      large: at('cloud.test', { service: 'Cloud', ...keyed('····1', 'small') }),
      local: at('localhost:11434'),
      small: at('cloud.test', { service: 'Cloud', ...keyed('····1', 'large') }),
      gateway: at('gate.test'),
      other: at('localhost:11434'),
    };
    expect(blocksOf(models).map(({ names }) => names)).toEqual([['large', 'small'], ['local', 'other'], ['gateway']]);
  });

  it('another key of the same service is another block, and so is one without', () => {
    const models = { a: at('cloud.test', { service: 'Cloud', ...keyed('····1') }), b: at('cloud.test', { service: 'Cloud', ...keyed('····2', 'c') }), c: at('cloud.test', { service: 'Cloud', ...keyed('····2', 'b') }), d: at('cloud.test', { service: 'Cloud' }) };
    expect(blocksOf(models).map(({ names, mask }) => [names, mask])).toEqual([[['a'], '····1'], [['b', 'c'], '····2'], [['d'], undefined]]);
  });

  it('two addresses of one service, by its name in the catalogue; one address written by hand goes with it', () => {
    const models = { a: at('one.cloud.test', { service: 'Cloud' }), b: at('two.cloud.test', { service: 'Cloud' }), c: at('one.cloud.test') };
    expect(blocksOf(models).map(({ names }) => names)).toEqual([['a', 'b', 'c']]);
    // One key kept for two services is no reason to show them as one.
    expect(blocksOf({ a: at('one.test', keyed('····1', 'b')), b: at('two.test', keyed('····1', 'a')) })).toHaveLength(2);
  });
});

describe('a block goes on as the one it is', () => {
  const cloud = (host: string, mask: string, ...keyWith: string[]): Connection => at(host, keyed(mask, ...keyWith));
  const ids = (models: Readonly<Record<string, Connection>>): Record<string, string> => Object.fromEntries(blocksOf(models).flatMap(({ id, names }) => names.map((name) => [name, id])));
  const small = cloud('cloud.test', '····1', 'large');
  const large = cloud('cloud.test', '····1', 'small');
  const own = at('localhost:11434');

  it('whichever of its models comes first', () => {
    const before = ids({ small, large, own });
    expect(ids({ large, small, own })).toEqual(before);
    expect(ids({ own, large, small })).toEqual(before);
    expect(new Set(Object.values(before)).size).toBe(2);
  });

  it('with another key, and with another address given to its models one after another', () => {
    const { small: id } = ids({ small, large });
    expect(ids({ small: { ...small, keyMask: '····9' }, large: { ...large, keyMask: '····9' } })['small']).toBe(id);
    // Halfway there are two of them: one is the block it was, and in the end it is that one.
    expect(Object.values(ids({ small: { ...small, baseUrl: 'https://new.test/v1' }, large }))).toContain(id);
    expect(ids({ small: cloud('new.test', '····1', 'large'), large: cloud('new.test', '····1', 'small') })).toEqual({ small: id, large: id });
  });
});

describe('what is typed as the size of the context', () => {
  it('is read with its separators, in thousands and millions', () => {
    expect(['200000', '200,000', '200，000', '200k', '1M', '1.5m', ' 64 K '].map((typed) => sizeIn(typed, undefined))).toEqual([200_000, 200_000, 200_000, 200_000, 1_000_000, 1_500_000, 64_000].map((size) => ({ size })));
  });
  it('not understood it is wrong, also where none was set before', () => {
    for (const had of [undefined, 200_000]) for (const typed of ['abc', '200x', '-5', '1.2.3', '0', '999']) expect([had, typed, sizeIn(typed, had)]).toEqual([had, typed, 'wrong']);
  });
  it('as it was there is nothing to keep; emptied, none is set', () => {
    expect([sizeIn('', undefined), sizeIn('200k', 200_000), sizeIn('512', 512)]).toEqual([undefined, undefined, undefined]);
    expect(sizeIn('', 200_000)).toEqual({ size: undefined });
  });
});

describe('how a block stands', () => {
  const names = ['a', 'b', 'c'];
  it('what is wrong with the service or its key is said once, not in the rows', () => {
    const of = { a: failed('key', '401'), b: failed('key', '401'), c: failed('model') };
    const stand = standOf(names, of);
    expect(stand).toEqual({ how: 'bad', name: 'a', failed: of.a });
    expect(names.map((name) => saidOf(of[name as 'a'], stand))).toEqual([undefined, undefined, of.c]);
  });

  it('one that answered says the service is well: what another has is its own', () => {
    const of = { a: failed('credit'), b: answered(400), c: undefined };
    const stand = standOf(names, of);
    expect(stand).toEqual({ how: 'ok', tried: of.b });
    expect(saidOf(of.a, stand)).toBe(of.a);
    expect(saidOf(of.b, stand)).toBeUndefined();
  });

  it('nothing is said of one not tried, nor of a service where only a model was wrong', () => {
    expect(standOf(names, {})).toBeUndefined();
    expect(standOf(names, { a: failed('model') })).toBeUndefined();
    expect(standOf(names, { a: 'busy', b: failed('key') })).toEqual({ how: 'busy' });
  });

  it('is tried by those in use, else its first, and by each that failed', () => {
    expect(toTry(names, {}, [])).toEqual(['a']);
    expect(toTry(names, {}, ['c', 'x'])).toEqual(['c']);
    expect(toTry(names, { b: failed('model'), c: answered(1) }, [])).toEqual(['a', 'b']);
  });
});

describe('the rows of a block', () => {
  const many = Array.from({ length: 40 }, (_, index) => `m${String(index)}`);
  it('are all there while they are few', () => {
    expect(rowsOf(many.slice(0, 8), new Set(), 1)).toEqual(many.slice(0, 8));
  });
  it('are the first of many, with every one that is in use or has something to say, in their place', () => {
    expect(rowsOf(many, new Set(['m30', 'm2']), 1)).toEqual([...many.slice(0, 6), 'm30']);
  });
  it('are only those where there are many blocks', () => {
    expect(rowsOf(['a', 'b'], new Set(['b']), 20)).toEqual(['b']);
    expect(rowsOf(['a', 'b'], new Set(), 20)).toEqual([]);
  });
});
