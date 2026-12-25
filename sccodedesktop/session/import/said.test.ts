/** A conversation brought in, read back from the document it is kept as, a part at a time. */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { markdown, readBack, type Said } from './said.ts';

const HEAD = { from: 'scream-code', title: 'Rounding in the cart', project: '/work/shop', begun: '2026-11-30T02:00:00.000Z', last: '2026-11-30T03:00:00.000Z' };
/** All of it, part by part. */
function whole(text: string, size?: number): { said: Said[]; parts: number } {
  const said: Said[] = [];
  let parts = 0;
  for (let from: number | undefined = 0; from !== undefined; parts += 1) {
    const part: ReturnType<typeof readBack> = readBack(text, from, size);
    expect(part.next === undefined || part.next > from).toBe(true);
    said.push(...part.said);
    from = part.next;
  }
  return { said, parts };
}

/** Lines a message is made of: Markdown of every sort, and what looks a little like the document's own marks. */
const line = fc.constantFrom('', '改好了。', 'Changed it in `login.ts`.', '**Note:** two of them', '# Heading', '- one', '    indented', '```ts', 'const a = 1;', '```', '**Person:**', '▸', '  ✓ passed', 'From here · project x', '(aside)');
const words = fc.array(line, { minLength: 1, maxLength: 8 }).map((lines) => lines.join('\n').trim()).filter((text) => text !== '');
const output = fc.option(fc.array(line, { maxLength: 5 }).map((lines) => lines.join('\n').replace(/\s+$/, '')), { nil: undefined });
const one: fc.Arbitrary<Said> = fc.oneof(
  fc.record({ who: fc.constantFrom('person' as const, 'meanwhile' as const, 'agent' as const, 'summary' as const), text: words }),
  fc.tuple(fc.constantFrom('Read `src/cart/total.ts`', 'shell `pnpm test`', 'todo'), output, fc.boolean()).map(([text, gave, failed]): Said => ({ who: 'tool', text, ...(gave === undefined ? {} : { output: gave, ...(failed ? { failed } : {}) }) })),
);

describe('a conversation brought in, read back', () => {
  it('who said what, each tool with what it gave back', () => {
    const said: Said[] = [
      { who: 'summary', text: 'They had begun with the cart.' },
      { who: 'person', text: '满减和优惠券叠加时总价算错了\n\n查一下原因' },
      { who: 'tool', text: 'Read `src/cart/total.ts`', output: 'return Math.round(sum) * rate;\n\n}' },
      { who: 'tool', text: 'shell `pnpm test`', output: 'exit 1', failed: true },
      { who: 'tool', text: 'todo' },
      { who: 'meanwhile', text: 'And the tests.' },
      { who: 'agent', text: '原因是先取整再打折。\n\n```ts\nconst a = 1;\n```' },
    ];
    expect(whole(markdown(HEAD, said)).said).toEqual(said);
  });

  it('whatever is said, and however it is cut into parts', () => {
    fc.assert(
      fc.property(fc.array(one, { minLength: 1, maxLength: 30 }), fc.integer({ min: 1, max: 400 }), (said, size) => {
        const text = markdown(HEAD, said);
        expect(whole(text).said).toEqual(said);
        expect(whole(text, size).said).toEqual(said);
      }),
      { numRuns: 300 },
    );
  });

  it('what was left out of a long one is said where it is missing', () => {
    const said: Said[] = Array.from({ length: 40 }, (_, n) => [{ who: 'person' as const, text: `question ${String(n)}` }, { who: 'tool' as const, text: 'Read `a`', output: 'x'.repeat(300) }, { who: 'agent' as const, text: 'answer'.repeat(20) }]).flat();
    const shorter = whole(markdown(HEAD, said, 8000)).said;
    expect(shorter[0]).toEqual({ who: 'note', text: '(what the tools printed is left out: the conversation is very long)' });
    expect(shorter[2]).toEqual({ who: 'tool', text: 'Read `a`' });
    const least = whole(markdown(HEAD, said, 1000)).said;
    expect(least.slice(0, 3).map((each) => each.who)).toEqual(['note', 'person', 'note']);
    expect(least[2]!.text).toMatch(/^\(\d+ messages and steps in between are left out\)$/);
    expect(least.at(-1)).toEqual({ who: 'agent', text: 'answer'.repeat(20) });
  });

  it('nothing recorded, or a document of another shape: what stands there, and no error', () => {
    expect(whole(markdown(HEAD, [])).said).toEqual([{ who: 'note', text: '(no conversation was recorded)' }]);
    expect(whole('# Login page\n\n**Person:** Hello.\n\n**Agent:** Hello.\n').said).toEqual([{ who: 'person', text: 'Hello.' }, { who: 'agent', text: 'Hello.' }]);
    expect(whole('Only words.\n\nAnd more.').said).toEqual([{ who: 'note', text: 'Only words.\n\nAnd more.' }]);
    expect(whole('').said).toEqual([]);
    expect(readBack('**Person:** x', 900)).toEqual({ said: [] });
  });

  it('the longest there can be, a part at a time: none large, tools not parted from those beside them, each as quick as if it were all', () => {
    const said: Said[] = Array.from({ length: 6000 }, (_, n) => [{ who: 'person' as const, text: `第 ${String(n)} 个问题` }, { who: 'tool' as const, text: 'Read `a.ts`', output: 'const a = 1;\n'.repeat(20).trim() }, { who: 'tool' as const, text: 'shell `pnpm test`', output: 'ok' }, { who: 'agent' as const, text: '改好了，'.repeat(60) }]).flat();
    const text = markdown(HEAD, said);
    expect(text.length).toBeGreaterThan(3_000_000);
    const starts: number[] = [];
    let count = 0;
    for (let from: number | undefined = 0; from !== undefined; ) {
      starts.push(from);
      const part: ReturnType<typeof readBack> = readBack(text, from);
      expect((part.next ?? text.length) - from).toBeLessThan(300_000);
      expect(part.said[0]!.who).not.toBe('tool');
      count += part.said.length;
      from = part.next;
    }
    expect(count).toBe(said.length);
    // One from the middle of it, beside the same words with nothing around them. The least of several times each, in
    // turn: what else the computer does then is in neither.
    const [from, to] = starts.slice(starts.length / 2) as [number, number];
    const alone = text.slice(from, to);
    const least = [Infinity, Infinity];
    for (let n = 0; n < 40; n += 1) {
      const began = performance.now();
      if (n % 2 === 0) readBack(text, from);
      else readBack(alone);
      least[n % 2] = Math.min(least[n % 2]!, performance.now() - began);
    }
    expect(starts.length).toBeGreaterThan(15);
    expect(least[0]! / least[1]!).toBeLessThan(2);
  });
});
