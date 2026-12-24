/** Tidying the notes: a draft of moves, merges and retirements, word for word, checked line by line; any fault, none of it. */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHistory, openHome, type Home } from '@sccode/home/store';
import type { Answer, Model, Request } from '@sccode/kernel';
import { notesIn } from '@sccode/ruler/memory';

import { roughTokens } from './tokens.ts';
import { lastTidy, notesHash, tidyDue, tidyNotes } from './tidy.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const PERSON = [
  '- 2026-12-01 · fact · Lives in Singapore. · said "I live in Singapore now" · from s1#1',
  '- 2026-12-02 · fact · The shop project uses pnpm. · said "the shop project uses pnpm" · from s1#2',
  '- 2026-12-03 · fact · Lives in Singapore now. · said "I am in Singapore now" · from s2#1',
  '- 2026-12-04 · correction · No emojis in commit messages. · said "no emojis in commits please" · from s2#3',
  'My own line about tea.',
];
const SHOP = ['- 2026-12-05 · environment · Node 20 in .nvmrc. · from s3#1 · files: .nvmrc@aaaa1111'];

function world() {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-tidy-'));
  made.push(dir);
  const home = openHome(join(dir, '.sccode'), '');
  mkdirSync(join(home.notes, 'projects'), { recursive: true });
  writeFileSync(join(home.notes, 'person.md'), `${PERSON.join('\n')}\n`);
  writeFileSync(join(home.notes, 'projects', 'shop-1a2b3c4d.md'), `${SHOP.join('\n')}\n`);
  return home;
}
const answering = (draft: unknown, before?: (home: Home) => void, home?: Home): Model & { asked: Request[] } => {
  const asked: Request[] = [];
  return {
    asked,
    async ask(request) {
      asked.push(request);
      if (before !== undefined && home !== undefined) before(home);
      const text = typeof draft === 'string' ? draft : `Here is the draft:\n\`\`\`json\n${JSON.stringify(draft)}\n\`\`\``;
      return { said: [{ type: 'text', text }], calls: [], cost: { in: 900, out: 120 }, finish: 'end' } satisfies Answer;
    },
  };
};
const files = (home: Home): string => [join(home.notes, 'person.md'), join(home.notes, 'projects', 'shop-1a2b3c4d.md'), join(home.notes, 'retired.md')].map((path) => (existsSync(path) ? readFileSync(path, 'utf8') : '')).join('\n---\n');

describe('tidying the notes', () => {
  it('a sound draft: lines moved, merged and retired word for word; no tools; the history keeps it, and what it cost', async () => {
    const home = world();
    const history = openHistory(home);
    const model = answering({
      ops: [
        { op: 'move', from: 'person.md', line: PERSON[1], to: 'projects/shop-1a2b3c4d.md' },
        { op: 'merge', file: 'person.md', keep: PERSON[0], drop: [PERSON[2]] },
        { op: 'retire', file: 'projects/shop-1a2b3c4d.md', line: SHOP[0], why: 'its file has changed since' },
      ],
    });
    const done = await tidyNotes({ home, model, history, now: () => new Date('2026-12-22T19:00:00Z') });
    expect(done).toEqual({ applied: true, moved: 1, merged: 1, retired: 1, tokens: 1020 });
    expect(model.asked[0]!.tools).toEqual([]);
    expect(model.asked[0]!.messages[0]!.parts[0]).toMatchObject({ type: 'text', text: expect.stringContaining(`## person.md\n${PERSON.join('\n')}`) as unknown });
    expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toBe(`${[PERSON[0], PERSON[3], PERSON[4]].join('\n')}\n`);
    expect(readFileSync(join(home.notes, 'projects', 'shop-1a2b3c4d.md'), 'utf8')).toBe(`${PERSON[1]}\n`);
    expect(readFileSync(join(home.notes, 'retired.md'), 'utf8')).toBe(`${PERSON[2]}\n${SHOP[0]}\n`);
    expect((await history.log())[0]?.message).toBe('notes tidied: 1 moved, 1 merged, 1 retired');
    const logged = readFileSync(join(home.derived, 'tidy.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(logged.at(-1)).toMatchObject({ applied: true, tokens: 1020, hash: notesHash(home) });
    // What was done and the change that holds it are logged: a face shows them, and takes it back by that change.
    const { ops, change } = lastTidy(home)!;
    expect(ops).toHaveLength(3);
    expect(await history.revert(change!, 'the person')).toHaveProperty('id');
    expect(files(home)).toBe([`${PERSON.join('\n')}\n`, `${SHOP.join('\n')}\n`, ''].join('\n---\n'));
  });

  it('a file that cannot be written: no line is lost, and it is not asked for again the same night', async () => {
    for (const locked of [['projects', 'shop-1a2b3c4d.md'], ['retired.md']]) {
      const home = world();
      const path = join(home.notes, ...locked);
      if (!existsSync(path)) writeFileSync(path, '');
      chmodSync(path, 0o444);
      const model = answering({
        ops: [
          { op: 'move', from: 'person.md', line: PERSON[1], to: 'projects/shop-1a2b3c4d.md' },
          { op: 'merge', file: 'person.md', keep: PERSON[0], drop: [PERSON[2]] },
        ],
      });
      const now = new Date('2026-12-22T19:00:00Z');
      expect(await tidyNotes({ home, model, now: () => now })).toMatchObject({ applied: false, refused: expect.stringMatching(/^the notes could not be written: /) as unknown, tokens: 1020 });
      for (const line of [...PERSON, ...SHOP]) expect(files(home)).toContain(line);
      expect(tidyDue(lastTidy(home), notesHash(home), now)).toBe(false);
      chmodSync(path, 0o644);
    }
  });

  it('an operation that does not hold is not applied: a word changed, a correction let go, the person\'s own line, a file of its own, too much at once', async () => {
    const drafts: [unknown, RegExp][] = [
      [{ ops: [{ op: 'move', from: 'person.md', line: '- 2026-12-02 · fact · The shop uses pnpm. · said "the shop project uses pnpm" · from s1#2', to: 'projects/shop-1a2b3c4d.md' }] }, /is not in person\.md word for word/],
      [{ ops: [{ op: 'retire', file: 'person.md', line: PERSON[3], why: 'old' }] }, /a correction is never let go/],
      [{ ops: [{ op: 'merge', file: 'person.md', keep: PERSON[0], drop: [PERSON[3]] }] }, /a correction is never let go/],
      [{ ops: [{ op: 'retire', file: 'person.md', line: PERSON[4], why: 'tea' }] }, /is not a note/],
      [{ ops: [{ op: 'move', from: 'person.md', line: PERSON[1], to: 'projects/new.md' }] }, /not one of the notes' files/],
      [{ ops: [{ op: 'retire', file: 'person.md', line: PERSON[0], why: 'a' }, { op: 'retire', file: 'person.md', line: PERSON[2], why: 'b' }, { op: 'retire', file: 'projects/shop-1a2b3c4d.md', line: SHOP[0], why: 'c' }] }, /more than a quarter/],
      ['I would rather not.', /no draft/],
    ];
    for (const [draft, why] of drafts) {
      const home = world();
      const before = files(home);
      const done = await tidyNotes({ home, model: answering(draft) });
      expect(done.applied, JSON.stringify(draft)).toBe(false);
      expect(done.applied === false ? done.refused : '').toMatch(why);
      expect(files(home)).toBe(before);
    }
  });

  it('a fact about a project, resting on its files, is not moved among what holds in every project', async () => {
    const home = world();
    for (const to of ['person.md', 'self.md']) {
      writeFileSync(join(home.notes, 'self.md'), '');
      expect(await tidyNotes({ home, model: answering({ ops: [{ op: 'move', from: 'projects/shop-1a2b3c4d.md', line: SHOP[0], to }] }) })).toMatchObject({ applied: false, refused: expect.stringMatching(/rests on the files of a project/) as unknown });
    }
  });

  it('one that does not hold leaves the others as they are: those are applied, and why it was left is logged', async () => {
    const home = world();
    const done = await tidyNotes({
      home,
      model: answering({
        ops: [
          { op: 'retire', file: 'person.md', line: PERSON[3], why: 'old' },
          { op: 'move', from: 'person.md', line: PERSON[1], to: 'projects/shop-1a2b3c4d.md' },
          { op: 'move', from: 'person.md', line: PERSON[1], to: 'projects/shop-1a2b3c4d.md' },
        ],
      }),
    });
    expect(done).toMatchObject({ applied: true, moved: 1, merged: 0, retired: 0 });
    expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toBe(`${[PERSON[0], PERSON[2], PERSON[3], PERSON[4]].join('\n')}\n`);
    expect(lastTidy(home)).toMatchObject({ ops: [{ op: 'move' }], left: [expect.stringMatching(/a correction is never let go/), expect.stringMatching(/named twice/)] as unknown });
  });

  it('whether two lines say the same is the model’s to judge, in other words and in another language too; the one let go is kept with the retired', async () => {
    const home = world();
    const said = ['- 2026-12-01 · fact · Works in the billing team. · said "I am in billing" · from s1#1', '- 2026-12-05 · fact · Is on the billing team. · said "we in billing" · from s3#1', '- 2026-12-06 · fact · 在账单组工作。 · said "我在账单组" · from s4#1'];
    writeFileSync(join(home.notes, 'person.md'), `${said.join('\n')}\n`);
    expect(await tidyNotes({ home, model: answering({ ops: [{ op: 'merge', file: 'person.md', keep: said[0], drop: said.slice(1) }] }) })).toMatchObject({ applied: true, merged: 1 });
    expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toBe(`${said[0]!}\n`);
    expect(readFileSync(join(home.notes, 'retired.md'), 'utf8')).toBe(`${said.slice(1).join('\n')}\n`);
  });

  it('a note the person wrote is theirs to let go: moved to where it belongs, never merged away or retired', async () => {
    const home = world();
    const own = '- 2026-12-06 · fact · Works from Lisbon. · by the person';
    const twice = '- 2026-12-06 · fact · Works from Lisbon now. · said "I work from Lisbon now" · from s4#1';
    writeFileSync(join(home.notes, 'person.md'), `${[...PERSON, own, twice].join('\n')}\n`);
    for (const op of [{ op: 'retire', file: 'person.md', line: own }, { op: 'merge', file: 'person.md', keep: twice, drop: [own] }]) {
      expect(await tidyNotes({ home, model: answering({ ops: [op] }) })).toMatchObject({ applied: false, refused: expect.stringMatching(/theirs to let go/) as unknown });
    }
    expect(await tidyNotes({ home, model: answering({ ops: [{ op: 'merge', file: 'person.md', keep: own, drop: [twice] }] }) })).toMatchObject({ applied: true, merged: 1 });
  });

  const [english, chinese] = ['- 2026-12-05 · correction · 提交说明用英文写。 · said "提交说明用英文" · from s1#1 · by review', '- 2026-12-20 · correction · 提交说明改用中文写。 · said "提交说明以后还是用中文吧" · from s2#1'];

  it('a correction goes when a later note in their own words takes its place: kept aside with the day and what replaced it, counted still, and taken back', async () => {
    const home = world();
    const history = openHistory(home);
    writeFileSync(join(home.notes, 'person.md'), `${english}\n`);
    writeFileSync(join(home.notes, 'self.md'), `${chinese}\n`);
    const model = answering({ ops: [{ op: 'retire', file: 'person.md', line: english, why: '改用中文', later: chinese }] });
    expect(await tidyNotes({ home, history, model })).toMatchObject({ applied: true, retired: 1 });
    expect(model.asked[0]!.system).toContain('"later"');
    expect([readFileSync(join(home.notes, 'person.md'), 'utf8'), readFileSync(join(home.notes, 'self.md'), 'utf8')]).toEqual(['', `${chinese}\n`]);
    expect(readFileSync(join(home.notes, 'retired.md'), 'utf8')).toBe('- 2026-12-05 · correction · 提交说明用英文写。 · said "提交说明用英文" · from s1#1 · replaced 2026-12-20 by "提交说明改用中文写。" · by review\n');
    expect(notesIn(home.notes).filter((note) => note.kind === 'correction')).toHaveLength(2);
    const { ops, change } = lastTidy(home)!;
    expect(ops).toMatchObject([{ line: english, later: chinese }]);
    expect(await history.revert(change!, 'the person')).toBeDefined();
    expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toBe(`${english}\n`);
    expect(existsSync(join(home.notes, 'retired.md'))).toBe(false);
  });

  it('it stays without such a note: none named, none there, not later, not in their words, or itself let go; and one the person wrote is theirs', async () => {
    const typed = '- 2026-12-21 · correction · 提交说明用日文写。 · by the person';
    const sameDay = '- 2026-12-05 · correction · 提交说明用法文写。 · said "提交说明用法文写" · from s7#1';
    const theirs = '- 2026-12-01 · correction · 提交说明用德文写。 · said "提交说明用德文" · from s0#1 · by the person';
    for (const [line, later, why] of [
      [english, undefined, /a correction is never let go/],
      [english, '- 2026-12-22 · correction · 没有这一条。 · said "没有这一条啊" · from s8#1', /is in none of the files/],
      [chinese, english, /is not later/],
      [english, sameDay, /is not later/],
      [english, english, /is not later/],
      [english, typed, /does not rest on the person's own words/],
      [theirs, chinese, /theirs to let go/],
    ] as const) {
      const home = world();
      const all = `${[english, chinese, typed, sameDay, theirs].join('\n')}\n`;
      writeFileSync(join(home.notes, 'person.md'), all);
      expect(await tidyNotes({ home, model: answering({ ops: [{ op: 'retire', file: 'person.md', line, why: 'w', ...(later === undefined ? {} : { later }) }] }) })).toMatchObject({ applied: false, refused: expect.stringMatching(why) as unknown });
      expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toBe(all);
    }
    // What takes its place stays: whichever of the two the draft names first.
    const again = '- 2026-12-21 · correction · 提交说明用中文写，不加署名。 · said "用中文，不要署名" · from s3#1';
    const [first, second] = [{ op: 'retire', file: 'person.md', line: english, later: chinese }, { op: 'retire', file: 'person.md', line: chinese, later: again }];
    for (const ops of [[first, second], [second, first]]) {
      const home = world();
      writeFileSync(join(home.notes, 'person.md'), `${[english, chinese, again].join('\n')}\n`);
      expect(await tidyNotes({ home, model: answering({ ops }) })).toMatchObject({ applied: true, retired: 1 });
      expect(lastTidy(home)).toMatchObject({ ops: [ops[0]!], left: [expect.any(String) as unknown] });
    }
  });

  it('an answer that is no draft is asked for once more; what both cost is counted', async () => {
    const home = world();
    const answers = ['merged"}]}{"ops":[{"op":"merge"', JSON.stringify({ ops: [{ op: 'merge', file: 'person.md', keep: PERSON[0], drop: [PERSON[2]] }] })];
    const model: Model = { ask: async () => ({ said: [{ type: 'text', text: answers.shift()! }], calls: [], cost: { in: 900, out: 120 }, finish: 'end' }) };
    expect(await tidyNotes({ home, model })).toMatchObject({ applied: true, merged: 1, tokens: 2040 });
  });

  it('notes changed while the draft was made: none of it is applied', async () => {
    const home = world();
    const model = answering({ ops: [{ op: 'merge', file: 'person.md', keep: PERSON[0], drop: [PERSON[2]] }] }, (at) => writeFileSync(join(at.notes, 'self.md'), '- 2026-12-22 · fact · New. · said "a new thing said" · from s9#1\n'), home);
    expect(await tidyNotes({ home, model })).toMatchObject({ applied: false, refused: expect.stringMatching(/changed while the draft was made/) as unknown });
    expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toBe(`${PERSON.join('\n')}\n`);
  });

  it('lines alike but for what they set are two things: not merged', async () => {
    const home = world();
    const [old, now] = ['- 2026-12-01 · decision · 列表默认每页 20 条。 · said "默认每页 20 条" · from s1#1', '- 2026-12-09 · decision · 列表默认每页 50 条。 · said "改成每页 50 条" · from s5#1'];
    writeFileSync(join(home.notes, 'person.md'), `${[...PERSON, old, now].join('\n')}\n`);
    expect(await tidyNotes({ home, model: answering({ ops: [{ op: 'merge', file: 'person.md', keep: old, drop: [now] }] }) })).toMatchObject({ applied: false, refused: expect.stringMatching(/do not say the same thing/) as unknown });
    expect(await tidyNotes({ home, model: answering({ ops: [{ op: 'retire', file: 'person.md', line: old, why: '改成了 50 条' }] }) })).toMatchObject({ applied: true, retired: 1 });
  });

  it('the person’s headings and blank lines stay where they are, and a file no operation touches is not written', async () => {
    const home = world();
    writeFileSync(join(home.notes, 'person.md'), `# Mine\r\n\r\n${PERSON.join('\r\n')}\r\n`);
    writeFileSync(join(home.notes, 'self.md'), 'One.\n\nTwo.\n');
    await tidyNotes({ home, model: answering({ ops: [{ op: 'merge', file: 'person.md', keep: PERSON[0], drop: [PERSON[2]] }] }) });
    expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toBe(`# Mine\n\n${[PERSON[0], PERSON[1], PERSON[3], PERSON[4]].join('\n')}\n`);
    expect(readFileSync(join(home.notes, 'self.md'), 'utf8')).toBe('One.\n\nTwo.\n');
  });

  it('hundreds of notes in many projects: as many as the model has room for, the person’s and the latest first; the rest said to be there', async () => {
    const home = world();
    for (let k = 0; k < 40; k += 1) {
      const file = join(home.notes, 'projects', `p${String(k).padStart(2, '0')}-00000000.md`);
      writeFileSync(file, Array.from({ length: 20 }, (_, n) => `- 2026-12-05 · fact · 第 ${String(k)} 个项目的第 ${String(n)} 条，说的是它怎么构建、怎么测试、怎么发布。 · said "记下来吧这一条" · from s${String(k)}#${String(n)}\n`).join(''));
      utimesSync(file, new Date(Date.UTC(2026, 10, 1 + k)), new Date(Date.UTC(2026, 10, 1 + k)));
    }
    const model = answering({ ops: [] });
    await tidyNotes({ home, model, window: 32_000 });
    const text = (model.asked[0]!.messages[0]!.parts[0] as { readonly text: string }).text;
    expect(roughTokens(text)).toBeLessThan(18_000);
    expect(text).toContain(PERSON[0]);
    expect(text).toContain('第 39 个项目的第 0 条');
    expect(text).not.toContain('第 0 个项目的');
    expect(text).toMatch(/## projects\/p00-00000000\.md\n\(20 more lines, not shown\)/);
  });

  it('a night the model did not answer is made up for the next, though no note changed', async () => {
    const home = world();
    const silent: Model = { ask: async () => ({ failure: 'other', message: 'no route to the service' }) };
    await tidyNotes({ home, model: silent, now: () => new Date('2026-12-22T03:10:00') });
    const last = lastTidy(home);
    expect(tidyDue(last, notesHash(home), new Date('2026-12-22T09:00:00'))).toBe(false);
    expect(tidyDue(last, notesHash(home), new Date('2026-12-23T03:10:00'))).toBe(true);
    // An answer with nothing to do is one: not asked again until a note changes.
    await tidyNotes({ home, model: answering({ ops: [] }), now: () => new Date('2026-12-23T03:10:00') });
    expect(tidyDue(lastTidy(home), notesHash(home), new Date('2026-12-24T03:10:00'))).toBe(false);
  });

  it('due each night after three, when the notes changed since the last tidying', () => {
    const at = (text: string): Date => new Date(text);
    expect(tidyDue(undefined, 'h1', at('2026-12-22T03:30:00'))).toBe(true);
    expect(tidyDue(undefined, 'h1', at('2026-12-22T02:30:00'))).toBe(false);
    expect(tidyDue({ at: '2026-12-21T03:30:00', hash: 'h1' }, 'h2', at('2026-12-22T03:10:00'))).toBe(true);
    expect(tidyDue({ at: '2026-12-22T03:05:00', hash: 'h1' }, 'h2', at('2026-12-22T09:00:00'))).toBe(false);
    expect(tidyDue({ at: '2026-12-21T03:30:00', hash: 'h1' }, 'h1', at('2026-12-22T04:00:00'))).toBe(false);
  });
});
