import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { again, frontAfter, NO_FRONT, PERSON_MS, STAYS_MS, type Front, type FrontEvent } from './front.ts';

const after = (events: readonly (readonly [number, FrontEvent])[]): Front => events.reduce((front, [now, event]) => frontAfter(front, event, now), NO_FRONT);

describe('which terminal is in front', () => {
  it('follows where the agent works, but not before one has been there a while', () => {
    let front = after([[0, { kind: 'acts', id: 'a' }]]);
    expect(front.id).toBe('a');
    front = frontAfter(front, { kind: 'acts', id: 'b' }, 1000);
    expect(front).toMatchObject({ id: 'a', wanted: 'b' });
    expect(again(front, 1000)).toBe(STAYS_MS - 1000);
    front = frontAfter(front, { kind: 'time' }, STAYS_MS);
    expect(front).toMatchObject({ id: 'b' });
    expect(front.wanted).toBeUndefined();
    expect(again(front, STAYS_MS)).toBeUndefined();
  });

  it('the person’s choice comes first, for a while and no longer; their cursor in it holds it as long as it is there', () => {
    let front = after([[0, { kind: 'acts', id: 'a' }], [10_000, { kind: 'picks', id: 'b' }], [11_000, { kind: 'acts', id: 'a' }]]);
    expect(front.id).toBe('b');
    expect(frontAfter(front, { kind: 'time' }, 10_000 + PERSON_MS).id).toBe('a');
    front = frontAfter(front, { kind: 'holds', on: true }, 12_000);
    front = frontAfter(front, { kind: 'time' }, 200_000);
    expect(front.id).toBe('b');
    expect(again(front, 200_000)).toBeUndefined();
    front = frontAfter(front, { kind: 'holds', on: false }, 200_000);
    expect(front.id).toBe('b');
    expect(frontAfter(front, { kind: 'time' }, 200_000 + PERSON_MS).id).toBe('a');
  });

  it('pinned, it stays; shown by the agent on purpose, it yields; not under the person’s hands as they type', () => {
    let front = after([[0, { kind: 'picks', id: 'a' }], [1, { kind: 'pins', on: true }], [2, { kind: 'acts', id: 'b' }]]);
    front = frontAfter(front, { kind: 'time' }, 1_000_000);
    expect(front).toMatchObject({ id: 'a', pinned: true });
    expect(frontAfter(front, { kind: 'show', id: 'b' }, 1_000_001)).toMatchObject({ id: 'b', pinned: false });
    const typing = frontAfter(frontAfter(front, { kind: 'holds', on: true }, 1_000_000), { kind: 'touches', id: 'a' }, 1_000_000);
    const asked = frontAfter(typing, { kind: 'show', id: 'b' }, 1_000_100);
    expect(asked).toMatchObject({ id: 'a', wanted: 'b' });
    expect(frontAfter(asked, { kind: 'time' }, 1_000_100 + again(asked, 1_000_100)!)).toMatchObject({ id: 'b', pinned: false });
  });

  it('one that is gone gives its place to the next', () => {
    const front = after([[0, { kind: 'picks', id: 'b' }], [1, { kind: 'pins', on: true }]]);
    expect(frontAfter(front, { kind: 'gone', id: 'b', next: 'a' }, 5)).toMatchObject({ id: 'a', pinned: false });
    expect(frontAfter(front, { kind: 'gone', id: 'z', next: 'a' }, 5)).toMatchObject({ id: 'b', pinned: true });
    expect(frontAfter(front, { kind: 'gone', id: 'b' }, 5).id).toBeUndefined();
  });

  it('whatever happens: never moved off by the agent’s work too soon, or while pinned or held; and never stuck', () => {
    const id = fc.constantFrom('a', 'b', 'c');
    const event: fc.Arbitrary<FrontEvent> = fc.oneof(
      fc.record({ kind: fc.constant('acts' as const), id }),
      fc.record({ kind: fc.constant('acts' as const), id }),
      fc.record({ kind: fc.constant('show' as const), id }),
      fc.record({ kind: fc.constant('picks' as const), id }),
      fc.record({ kind: fc.constant('touches' as const), id }),
      fc.record({ kind: fc.constantFrom('pins' as const, 'holds' as const), on: fc.boolean() }),
      fc.constant({ kind: 'time' as const }),
    );
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 6000 }), event), { maxLength: 60 }), (steps) => {
        let now = 0;
        let front: Front = NO_FRONT;
        let movedAt = 0;
        let personAt = -Infinity;
        let worked: string | undefined;
        let shown = false;
        for (const [wait, one] of steps) {
          now += wait;
          const next = frontAfter(front, one, now);
          if (one.kind === 'show') shown = true;
          const moved = next.id !== front.id && front.id !== undefined;
          if (moved && one.kind !== 'picks' && !shown) {
            expect(now - movedAt).toBeGreaterThanOrEqual(STAYS_MS);
            const letGo = (one.kind === 'pins' || one.kind === 'holds') && !one.on;
            expect((front.pinned || front.held) && !letGo).toBe(false);
            expect(now - personAt).toBeGreaterThanOrEqual(PERSON_MS);
          }
          if (next.id !== front.id) {
            movedAt = now;
            // What they did was in the one that was in front.
            personAt = -Infinity;
            shown = false;
          }
          if (one.kind === 'picks' || (one.kind === 'touches' && one.id === next.id) || (one.kind === 'holds' && !one.on && front.held)) personAt = now;
          if (one.kind === 'picks') shown = false;
          if (one.kind === 'acts' || one.kind === 'show') worked = one.id;
          else if (one.kind === 'picks') worked = undefined;
          front = next;
        }
        // Left alone, unpinned and with no cursor in it, it comes to where the agent last worked.
        front = frontAfter(frontAfter(front, { kind: 'pins', on: false }, now), { kind: 'holds', on: false }, now);
        for (let n = 0; n < 5; n += 1) {
          const wait = again(front, now);
          if (wait === undefined) break;
          now += wait;
          front = frontAfter(front, { kind: 'time' }, now);
        }
        if (worked !== undefined) expect(front.id).toBe(worked);
        expect(again(front, now)).toBeUndefined();
      }),
      { numRuns: 5000 },
    );
  });
});
