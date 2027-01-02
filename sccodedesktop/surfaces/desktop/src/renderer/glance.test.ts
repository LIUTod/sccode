import { describe, expect, it } from 'vitest';

import { AT_FIRST, endsAt, glance, OVER_MS, pageAtWork, putAt, readPut, RESTS_MS, terminalAtWork } from './glance.ts';
import type { BrowserView } from './pages.ts';
import type { TerminalView } from './terminals.ts';

const page = { tool: 'browser', id: '1' } as const;
const shell = { tool: 'terminal', id: 'a' } as const;

describe('what the agent works in, over the conversation', () => {
  it('comes with the first act, stays while the model thinks between two, and goes when nothing more is done there', () => {
    expect(glance(undefined, undefined, true, 0)).toBeUndefined();
    const began = glance(undefined, page, true, 1000);
    expect(began).toEqual(page);
    expect(glance(began, page, true, 1500)).toBe(began);
    const rests = glance(began, undefined, true, 2000);
    expect(rests).toEqual({ ...page, rested: 2000 });
    expect(glance(rests, undefined, true, 9000)).toBe(rests);
    expect(glance(rests, page, true, 9000)).toEqual(page);
    expect(endsAt(rests!)).toBe(2000 + RESTS_MS);
    expect(glance(rests, undefined, true, 2000 + RESTS_MS)).toBeUndefined();
  });

  it('goes soon after the turn is over, and comes back to its full time when another begins', () => {
    const rests = glance(page, undefined, true, 1000);
    const over = glance(rests, undefined, false, 5000);
    expect(endsAt(over!)).toBe(5000 + OVER_MS);
    expect(glance(over, undefined, false, 5000 + OVER_MS)).toBeUndefined();
    expect(endsAt(glance(over, undefined, true, 6000)!)).toBe(1000 + RESTS_MS);
  });

  it('shows the other one as soon as the agent works there', () => {
    expect(glance({ ...page, rested: 1000 }, shell, true, 2000)).toEqual(shell);
  });

  it('a page: the one in front only, at work or waiting for the person', () => {
    const view = (more: object): BrowserView => ({ front: 1, pages: [{ page: 1 }, { page: 2 }], steps: [], ...more }) as unknown as BrowserView;
    expect(pageAtWork(undefined)).toBeUndefined();
    expect(pageAtWork(view({}))).toBeUndefined();
    expect(pageAtWork(view({ working: { page: 1, now: true } }))).toBe('1');
    expect(pageAtWork(view({ working: { page: 1, now: false } }))).toBeUndefined();
    expect(pageAtWork(view({ working: { page: 2, now: true } }))).toBeUndefined();
    expect(pageAtWork(view({ pages: [{ page: 1, proof: true }] }))).toBe('1');
  });

  it('a terminal: the one this session\'s agent opened and uses, not one the person has in hand', () => {
    const one = (more: object): TerminalView => ({ id: 'a', by: 'agent', session: 's', taken: false, using: 'reading', ...more }) as unknown as TerminalView;
    expect(terminalAtWork([one({})], 's')).toBe('a');
    for (const not of [{ session: 'other' }, { by: 'person' }, { taken: true }, { using: undefined }, { exited: { code: 0 } }]) expect(terminalAtWork([one(not)], 's')).toBeUndefined();
  });
});

describe('where the person put it', () => {
  it('by its nearest edges, never outside the room', () => {
    const room = { width: 1000, height: 600 };
    expect(putAt({ left: 648, top: 20, width: 340, height: 240 }, room)).toEqual({ side: 'right', edge: 'top', x: 12, y: 20 });
    expect(putAt({ left: 30, top: 350, width: 340, height: 240 }, room)).toEqual({ side: 'left', edge: 'bottom', x: 30, y: 10 });
    expect(putAt({ left: -5, top: -5, width: 340, height: 240 }, room)).toEqual({ side: 'left', edge: 'top', x: 0, y: 0 });
  });
  it('is read again, and what is not one is where it begins', () => {
    const put = { side: 'left', edge: 'bottom', x: 30, y: 10 } as const;
    expect(readPut(JSON.stringify(put))).toEqual(put);
    for (const not of [null, '', '{}', '{"side":"middle"}', '{"side":"left","edge":"top","x":-1,"y":0}', 'null']) expect(readPut(not)).toEqual(AT_FIRST);
  });
});
