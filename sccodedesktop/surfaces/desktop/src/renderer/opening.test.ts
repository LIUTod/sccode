import type { Response } from '@sccode/session/protocol';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Asking } from './client.ts';
import { ahead, arrived, openInParts } from './opening.ts';
import { transcriptOf } from './steady.ts';
import type { Line } from './store.ts';

const fact = (line: number, body: Record<string, unknown>): Line => ({ line, at: new Date(Date.UTC(2026, 11, 1, 0, 0, line)).toISOString(), ...body }) as unknown as Line;
const turn = (n: number, from: number): Line[] => [fact(from, { kind: 'turn-start', n, after: n - 1, by: 'person' }), fact(from + 1, { kind: 'said', who: 'person', text: `第 ${String(n)} 件` }), fact(from + 2, { kind: 'turn-end', n, reason: 'done' })];
const record = (turns: number): Line[] => [fact(0, { kind: 'session', id: 's', project: '/p' }), ...Array.from({ length: turns }, (_, at) => turn(at + 1, 1 + at * 3)).flat()];
const state = { session: 's', running: false, mode: 'careful', model: 'm', window: 1 };

/** A service with a record of `lines` in parts of `size`; `then`: what it says instead, by the request's place among all. */
function service(lines: readonly Line[], size: number, then: (asked: Record<string, unknown>, n: number) => object | undefined = () => undefined) {
  const asked: Record<string, unknown>[] = [];
  let waiting = 0;
  let most = 0;
  const ask = async (request: Asking): Promise<Response> => {
    const its = request as unknown as Record<string, unknown>;
    asked.push(its);
    waiting += 1;
    most = Math.max(most, waiting);
    await Promise.resolve();
    waiting -= 1;
    const answer = (): object => {
      const other = then(its, asked.length);
      if (other !== undefined) return other;
      if (its['kind'] === 'record') {
        const from = Number(its['part']) * size;
        return { part: lines.slice(from, from + size), more: from + size < lines.length };
      }
      if (its['inParts'] === true) return { glance: { project: '/p', lines: lines.slice(-6) } };
      const had = its['had'] as number | undefined;
      return { ...state, lines: lines.slice(had ?? 0), ...(had === undefined ? {} : { had }) };
    };
    const said = answer();
    return { id: asked.length, ok: !('error' in said), ...said } as Response;
  };
  return { ask, asked, most: () => most };
}
const always = (): boolean => true;
const soon = (): Promise<void> => Promise.resolve();

describe('a long session, opened', () => {
  beforeEach(() => arrived('s'));

  it('its last turns are there until it is let go of; then the record as it is, read as it came', async () => {
    const lines = record(20);
    const { ask, asked, most } = service(lines, 10);
    let seen: readonly Line[] | undefined;
    const answer = await openInParts('s', (request) => {
      if ('part' in request) seen ??= ahead.get().sessions['s']?.lines;
      return ask(request);
    }, always, soon);
    expect(seen).toEqual(lines.slice(-6));
    expect(ahead.get().sessions['s']).toBeDefined();
    arrived('s');
    expect(ahead.get().sessions['s']).toBeUndefined();
    expect(answer).toMatchObject({ ...state, lines });
    expect(asked.filter((one) => one['kind'] === 'record').map((one) => one['part']).slice(0, 7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(asked.at(-1)).toEqual({ kind: 'open', session: 's', had: lines.length });
    // A few on the way at a time, and no more: the service goes on with other sessions between them.
    expect(most()).toBe(2);
    if (!('lines' in answer)) throw new Error('not opened');
    expect(transcriptOf(answer.lines).turns.map((one) => one.n)).toEqual(Array.from({ length: 20 }, (_, at) => at + 1));
  });

  it('what was written since the parts were read follows them', async () => {
    const lines = record(20);
    const more = turn(21, 61);
    const { ask } = service(lines, 25, (request) => (request['had'] === undefined ? undefined : { ...state, lines: more, had: 61 }));
    expect(await openInParts('s', ask, always, soon)).toMatchObject({ lines: [...lines, ...more] });
  });

  it('one that is short, or a service from before, answers with the whole at once', async () => {
    const lines = record(3);
    const { ask, asked } = service(lines, 10, () => ({ ...state, lines }));
    expect(await openInParts('s', ask, always, soon)).toMatchObject({ lines });
    expect(asked).toHaveLength(1);
    expect(ahead.get().sessions['s']).toBeUndefined();
  });

  it('a part that cannot be had: it is asked for whole', async () => {
    const lines = record(20);
    const { ask } = service(lines, 10, (request) => (request['part'] === 3 ? { error: 'no' } : undefined));
    expect(await openInParts('s', ask, always, soon)).toMatchObject({ lines });
  });

  it('a last answer that does not go on from the parts holds the whole record, and is taken as it is', async () => {
    const lines = record(20);
    const { ask } = service(lines, 10, (request) => (request['had'] === undefined ? undefined : { ...state, lines }));
    expect(await openInParts('s', ask, always, soon)).toMatchObject({ lines });
  });

  it('its tab closed meanwhile, no more is asked for', async () => {
    const { ask, asked } = service(record(200), 10);
    let wanted = true;
    const answer = await openInParts('s', (request) => {
      if ('part' in request && request.part === 5) wanted = false;
      return ask(request);
    }, () => wanted, soon);
    expect('lines' in answer).toBe(false);
    expect(asked.length).toBeLessThan(9);
  });
});
