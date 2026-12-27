/** What a session's record comes to, kept: read once, then only what was added; the same as reading it all again. */

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Fact } from '@sccode/home/format';
import { openHome, sessionFolder, type Home } from '@sccode/home/store';

import { openDigests, type Digests } from './digest.ts';
import { sidesOf } from './side.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> & { at: string } : never) : never;
const text = (...facts: Draft[]): string => facts.map((fact) => `${JSON.stringify(fact)}\n`).join('');
const at = (hour: number, minute = 0, day = 17): string => new Date(Date.UTC(2026, 11, day, hour, minute)).toISOString();
function setup(): { home: Home; digests: () => Digests; put: (id: string, body: string) => void; add: (id: string, body: string) => void } {
  const root = mkdtempSync(join(tmpdir(), 'sccode-digest-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), '');
  return {
    home,
    digests: () => openDigests(home, 'Asia/Shanghai'),
    put(id, body) {
      mkdirSync(sessionFolder(home, id).dir, { recursive: true });
      writeFileSync(sessionFolder(home, id).records, body);
    },
    add: (id, body) => appendFileSync(sessionFolder(home, id).records, body),
  };
}
const head = (id: string, more: Partial<Extract<Draft, { kind: 'session' }>> = {}): Draft => ({ kind: 'session', at: at(1), format: 1, id, project: '/w/shop', app: 't', parent: null, from: null, ...more });
const first = text(
  head('a'),
  { kind: 'set', at: at(1), what: 'model', to: 'main (large) thinking=high', by: 'person' },
  { kind: 'turn-start', at: at(1, 1), n: 1, after: 0, by: 'person' },
  { kind: 'said', at: at(1, 1), who: 'person', parts: [{ type: 'image', path: 'files/x.png' }, { type: 'text', text: '  修復登錄\n超時，' + '查'.repeat(200) }] },
  { kind: 'model', at: at(1, 2), in: 100, out: 20, cacheRead: 900, cacheWrite: 5 },
  { kind: 'call', at: at(1, 2), id: 'c1.1', tool: 'shell', args: {} },
  { kind: 'result', at: at(1, 2), call: 'c1.1', ok: true, text: 'x'.repeat(5000) },
  { kind: 'model', at: at(1, 3), in: 10, out: 2 },
  { kind: 'turn-end', at: at(1, 4), n: 1, reason: 'done' },
);

describe('what a record comes to', () => {
  it('the folders beside its project, as last said in it', () => {
    const { digests, put, add } = setup();
    put('a', `${first}${text({ kind: 'set', at: at(2), what: 'folders', to: ['/w/api', '/w/docs'], by: 'person' })}`);
    put('b', first);
    const open = digests();
    expect([open.of('a')!.folders, open.of('b')!.folders]).toEqual([{ at: at(2), paths: ['/w/api', '/w/docs'] }, undefined]);
    add('a', text({ kind: 'set', at: at(3), what: 'folders', to: [], by: 'person' }));
    expect(open.of('a')!.folders).toEqual({ at: at(3), paths: [] });
  });

  it('one brought in is as old as its last words there, until something is done in it here', () => {
    const { digests, put, add } = setup();
    put('i', text(head('i', { from: { imported: 'scream-code', at: at(3, 0, 2) } })));
    put('j', text(head('j', { from: { imported: 'scream-code', at: 'not a time' } })));
    const open = digests();
    expect([open.of('i')!.updated, open.of('j')!.updated]).toEqual([at(3, 0, 2), at(1)]);
    add('i', text({ kind: 'turn-start', at: at(5), n: 1, after: 0, by: 'person' }));
    expect(open.of('i')!.updated).toBe(at(5));
  });

  it('what the agent said last in the turn it stands at, never what a handoff says', () => {
    const { digests, put, add } = setup();
    const says = (hour: number, parts: string, more: object = {}): Draft => ({ kind: 'said', at: at(hour), who: 'agent', parts: [{ type: 'think', text: 'hm', opaque: 's' }, { type: 'text', text: parts }], ...more });
    put('a', `${first}${text(says(2, 'Looking.'), says(2, '**Done**: the login no longer times out.'), says(2, ''), says(3, 'Where it stands: …', { handoff: true }))}`);
    const open = digests();
    expect(open.of('a')!.said).toBe('Done: the login no longer times out.');
    add('a', text({ kind: 'turn-start', at: at(4), n: 2, after: 1, by: 'person' }));
    expect(open.of('a')!.said).toBeUndefined();
    add('a', text(says(4, 'And the test.')));
    expect(open.of('a')!.said).toBe('And the test.');
    add('a', text({ kind: 'undo', at: at(5), to: 1, by: 'person' } as Draft));
    expect(open.of('a')!.said).toBeUndefined();
  });

  it('its project, first words, turns, how the last ended, and tokens by the person\'s day and model', () => {
    const { digests, put } = setup();
    put('a', first);
    const a = digests().of('a')!;
    expect(a).toMatchObject({ id: 'a', project: '/w/shop', turns: 1, stands: 1, updated: at(1, 4), last: { n: 1, by: 'person', state: 'done', started: at(1, 1), ended: at(1, 4) } });
    expect(a.words).toBe(`修復登錄 超時，${'查'.repeat(111)}…`);
    expect(a.words.length).toBe(120);
    expect(a.days).toEqual({ '2026-12-17': { turns: 1, by: { main: [110, 22, 900, 5, 2] } } });
    expect(a.lead).toBeUndefined();
  });

  it('a question answered with nothing said of its tokens is counted as unknown; one refused, or answered from nothing, is not', () => {
    const { digests, put } = setup();
    const asked = (more: object) => ({ kind: 'model' as const, at: at(3), ...more });
    put('a', text(head('a'), asked({ finish: 'done' }), asked({ finish: 'stopped' }), asked({ finish: 'refused' }), asked({ in: 0, out: 0, finish: 'done' }), asked({ in: 5, finish: 'done' })));
    expect(digests().of('a')!.days).toEqual({ '2026-12-17': { turns: 0, by: { '': [5, 0, 0, 0, 5, 2] } } });
  });

  it('what the same question used before it was answered is in the sums, and it stays one question', () => {
    const { digests, put } = setup();
    put('a', text(head('a'), { kind: 'model', at: at(3), in: 5, out: 2, before: { tries: 2, ms: 9, why: 'service', in: 100, out: 1, cacheRead: 40 }, finish: 'done' }, { kind: 'model', at: at(3), before: { tries: 2, ms: 9, why: 'service', in: 7 }, finish: 'other' }));
    expect(digests().of('a')!.days).toEqual({ '2026-12-17': { turns: 0, by: { '': [112, 3, 40, 0, 2] } } });
  });

  it('only what was added is read again, and comes to the same as all of it read at once', () => {
    const { digests, put, add } = setup();
    put('a', first);
    const kept = digests();
    kept.of('a');
    const more = text(
      { kind: 'undo', at: at(2), to: 0, by: 'person' },
      { kind: 'set', at: at(2), what: 'model', to: 'small (tiny)', by: 'person' },
      // Waits, and is not in use.
      { kind: 'set', at: at(2), what: 'model-next', to: 'other (large)', by: 'person' },
      { kind: 'turn-start', at: at(16, 30), n: 2, after: 0, by: 'schedule' },
      { kind: 'model', at: at(16, 31), in: 7, out: 1 },
      { kind: 'turn-end', at: at(16, 32), n: 2, reason: 'failed', error: 'e'.repeat(900) },
      { kind: 'set', at: at(16, 33), what: 'goal', to: { text: 'all green', budget: { turns: 5 }, state: 'paused', from: 3, why: 'the person stopped it' }, by: 'app' },
    );
    // Cut in the middle of a line: the part that is there waits for its end.
    add('a', more.slice(0, 200));
    kept.of('a');
    add('a', more.slice(200));
    const grown = kept.of('a')!;
    expect(grown).toMatchObject({ turns: 2, stands: 2, last: { n: 2, by: 'schedule', state: 'failed' }, goal: { text: 'all green', state: 'paused' } });
    expect(grown.last!.error!.length).toBe(300);
    // 16:31 in UTC is past midnight in Shanghai: the next day there.
    expect(grown.days).toEqual({ '2026-12-17': { turns: 1, by: { main: [110, 22, 900, 5, 2] } }, '2026-12-18': { turns: 1, by: { small: [7, 1, 0, 0, 1] } } });
    expect(digests().of('a')).toEqual(grown);
  });

  it('a turn still open is running; a broken line is passed over; whose member it is, and what it came from', () => {
    const { digests, put } = setup();
    put('a', `${first}{"kind":"turn-start","at":"${at(2)}","n":2,"after":1,"by":"person"}\nnot json\n{"kind":"later-kind","at":"${at(2, 1)}"}\n`);
    put('m', text(head('m', { parent: { session: 'a', call: 'c1.1', name: 'api' } })));
    put('f', text(head('f', { from: { session: 'a', turn: 1 } })));
    put('i', text(head('i', { from: { imported: 'scream-code', title: '舊的會話' } })));
    const all = digests();
    expect(all.of('a')).toMatchObject({ turns: 2, last: { n: 2, state: 'running' }, updated: at(2, 1) });
    expect(all.of('m')?.lead).toEqual({ session: 'a', name: 'api' });
    expect(all.of('f')?.from).toEqual({ session: 'a', turn: 1 });
    expect(all.of('i')?.from).toEqual({ imported: 'scream-code', title: '舊的會話' });
    expect(all.of('none')).toBeUndefined();
    expect(all.all().map((one) => one.id)).toEqual(['a', 'f', 'i', 'm']);
  });
});

describe('kept between starts', () => {
  it('written aside and read back; one changed meanwhile is caught up; one gone is dropped; what cannot be read is made again', async () => {
    const { home, digests, put, add } = setup();
    put('a', first);
    put('b', text(head('b')));
    const one = digests();
    await one.sweep();
    one.keep();
    expect(existsSync(join(home.derived, 'digests.jsonl'))).toBe(true);
    add('a', text({ kind: 'turn-start', at: at(3), n: 2, after: 1, by: 'person' }, { kind: 'turn-end', at: at(3, 1), n: 2, reason: 'stopped' }));
    rmSync(sessionFolder(home, 'b').dir, { recursive: true });
    const two = digests();
    await two.sweep();
    expect(two.all().map((each) => [each.id, each.turns])).toEqual([['a', 2]]);
    writeFileSync(join(home.derived, 'digests.jsonl'), 'nonsense\n{"v":0}\n');
    expect(digests().all().map((each) => [each.id, each.turns])).toEqual([['a', 2]]);
  });

  it('another time zone: the days are counted again', () => {
    const { home, put } = setup();
    put('a', text(head('a'), { kind: 'turn-start', at: at(16, 30), n: 1, after: 0, by: 'person' }, { kind: 'model', at: at(16, 31), in: 7 }));
    const here = openDigests(home, 'Asia/Shanghai');
    expect(Object.keys(here.of('a')!.days)).toEqual(['2026-12-18']);
    here.all();
    here.keep();
    expect(Object.keys(openDigests(home, 'UTC').of('a')!.days)).toEqual(['2026-12-17']);
  });

  it('a long text pasted in is not what the session is known by, unless nothing was typed', () => {
    const { digests, put } = setup();
    const pasted = { type: 'text' as const, name: '粘贴的文字', text: 'line\n'.repeat(50) };
    put('a', text(head('a'), { kind: 'said', at: at(1, 1), who: 'person', parts: [pasted, { type: 'text', text: '看看這段日誌' }] }));
    put('b', text(head('b'), { kind: 'said', at: at(1, 1), who: 'person', parts: [pasted] }));
    expect(digests().of('a')!.words).toBe('看看這段日誌');
    expect(digests().of('b')!.words).toMatch(/^line line/);
  });

  it('begun with a greeting, a session is known by the first words that say more, and then stays', () => {
    const { digests, put, add } = setup();
    const words = (day: number, said: string) => text({ kind: 'said', at: at(1, day), who: 'person', text: said });
    put('a', text(head('a')) + words(1, '你好！'));
    const kept = digests();
    expect(kept.of('a')!.words).toBe('你好！');
    add('a', words(2, 'hello?'));
    expect(kept.of('a')!.words).toBe('你好！');
    add('a', words(3, '修復測試') + words(4, '再寫發佈說明'));
    expect(kept.of('a')!.words).toBe('修復測試');
  });

  it('side questions count with the session they were asked beside, and are no sessions of the list', () => {
    const { home, digests, put } = setup();
    put('a', first);
    const side = sessionFolder(sidesOf(home, 'a'), 's');
    mkdirSync(side.dir, { recursive: true });
    writeFileSync(side.records, text(head('s'), { kind: 'model', at: at(2), in: 7, out: 3 }));
    const all = digests().all();
    expect(all.map((one) => one.lead?.session)).toEqual([undefined, 'a']);
    expect(all[1]!.days).toEqual({ '2026-12-17': { turns: 0, by: { '': [7, 3, 0, 0, 1] } } });
    renameSync(sessionFolder(home, 'a').dir, join(home.root, 'gone'));
    expect(digests().all()).toEqual([]);
  });

  it('a session moved aside still counts, marked as such', () => {
    const { home, digests, put } = setup();
    put('a', first);
    mkdirSync(join(home.root, 'trash'));
    renameSync(sessionFolder(home, 'a').dir, join(home.root, 'trash', 'a'));
    expect(digests().all()).toMatchObject([{ id: 'a', aside: true, turns: 1 }]);
  });
});
