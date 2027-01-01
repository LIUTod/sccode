/** The index of what was said: words by script, who said it and how long ago, kept up as records grow, rebuilt when broken. */

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';

import { writeLine, type Fact } from '../format/index.ts';
import { openHome, type Home } from './home.ts';
import { pieces } from './pieces.ts';
import { sessionFolder } from './records.ts';
import { openSearch, type Search, type SearchHit } from './search.ts';

const made: string[] = [];
const open: Search[] = [];
afterAll(async () => {
  for (const one of open) await one.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const NOW = new Date('2026-12-23T09:00:00Z');
/** A project's folder, as this system writes one. */
const SHOP = resolve('/work/shop');
function world(): { home: Home; search: Search } {
  const root = mkdtempSync(join(tmpdir(), 'sccode-search-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), '');
  const search = openSearch(home, { now: () => NOW });
  open.push(search);
  return { home, search };
}

type Said = { readonly person?: string; readonly agent?: string; readonly shell?: readonly [string, string]; readonly changed?: readonly string[]; readonly undo?: number; readonly unfinished?: boolean };
interface Of {
  readonly day: string;
  readonly project?: string;
  readonly parent?: { session: string; call: string; name: string };
  readonly from?: { imported: string; title: string; file: string };
  /** It works in a copy of this project. */
  readonly of?: string;
}
/** A session's record on disk, turn by turn. */
function wrote(home: Home, id: string, of: Of, turns: readonly Said[]): string {
  const folder = sessionFolder(home, id);
  mkdirSync(folder.files, { recursive: true });
  const at = `${of.day}T08:00:00.000Z`;
  const facts: Fact[] = [{ kind: 'session', at, format: 1, id, project: of.project ?? SHOP, app: 'test', parent: of.parent ?? null, from: of.from ?? null, ...(of.of === undefined ? {} : { copy: { of: of.of, branch: 'b', base: 'c' } }) }];
  writeFileSync(folder.records, facts.map(writeLine).join(''));
  goesOn(home, id, of.day, 1, turns);
  return id;
}
function goesOn(home: Home, id: string, day: string, from: number, turns: readonly Said[]): void {
  const facts: Fact[] = [];
  let after = from - 1;
  turns.forEach((turn, index) => {
    const n = from + index;
    const at = `${day}T08:${String(n).padStart(2, '0')}:00.000Z`;
    if (turn.undo !== undefined) {
      facts.push({ kind: 'undo', at, to: turn.undo, by: 'person' });
      after = turn.undo;
    }
    facts.push({ kind: 'turn-start', at, n, after, by: 'person' });
    after = n;
    if (turn.person !== undefined) facts.push({ kind: 'said', at, who: 'person', text: turn.person });
    if (turn.shell !== undefined) facts.push({ kind: 'call', at, id: `c${String(n)}.1`, tool: 'shell', args: { command: turn.shell[0] } }, { kind: 'result', at, call: `c${String(n)}.1`, ok: true, text: turn.shell[1] });
    (turn.changed ?? []).forEach((path, k) => facts.push({ kind: 'result', at, call: `e${String(n)}.${String(k)}`, ok: true, text: 'Edited.', changed: [{ path }] }));
    if (turn.agent !== undefined) facts.push({ kind: 'said', at, who: 'agent', parts: [{ type: 'think', text: 'secretly considering bananas' }, { type: 'text', text: turn.agent }] });
    if (turn.unfinished !== true) facts.push({ kind: 'turn-end', at, n, reason: 'done' });
  });
  appendFileSync(sessionFolder(home, id).records, facts.map(writeLine).join(''));
}
const places = (hits: readonly SearchHit[]): string[] => hits.map((hit) => `${hit.session}#${String(hit.turn)} ${hit.who}`);
/** The snippet with what matched in brackets, as a face would light it. */
const lit = (hit: SearchHit | undefined): string => {
  if (hit === undefined) return '';
  let out = '';
  let at = 0;
  for (const [from, to] of hit.snippet.marks) {
    out += `${hit.snippet.text.slice(at, from)}[${hit.snippet.text.slice(from, to)}]`;
    at = to;
  }
  return out + hit.snippet.text.slice(at);
};

describe('words, by script', () => {
  it('Chinese by pieces of two: a phrase is found where its characters stand together; one character works too', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [{ person: '登录接口偶尔超时，查一下原因' }, { person: '页面太慢' }]);
    wrote(home, 's2', { day: '2026-12-21' }, [{ person: '登出之后录像还在播' }]);
    await search.refresh();
    expect(places(search.find('登录').hits)).toEqual(['s1#1 person']);
    expect(places(search.find('录').hits)).toEqual(['s2#1 person', 's1#1 person']);
    // The last character of a run has no piece of two of its own: still found.
    expect(places(search.find('因').hits)).toEqual(['s1#1 person']);
    expect(places(search.find('登录 超时').hits)).toEqual(['s1#1 person']);
    expect(search.find('录接 登出').hits).toEqual([]);
    expect(lit(search.find('接口 超时').hits[0])).toBe('登录[接口]偶尔[超时]，查一下原因');
  });

  it('other scripts by words, in any case, by their beginnings; names in code by their parts too', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [{ person: 'Set refreshTimeoutMs in the config', agent: 'Deployed to Staging with `make ship-it`.' }]);
    wrote(home, 's2', { day: '2026-12-21' }, [{ person: 'Ｕｓｅ pnpm 11 用pnpm安装依赖, see src/login_form.ts' }]);
    await search.refresh();
    expect(places(search.find('STAG').hits)).toEqual(['s1#1 agent']);
    expect(places(search.find('deploy staging').hits)).toEqual(['s1#1 agent']);
    expect(places(search.find('refreshtimeoutms').hits)).toEqual(['s1#1 person']);
    expect(places(search.find('timeout').hits)).toEqual(['s1#1 person']);
    expect(lit(search.find('timeout').hits[0])).toBe('Set refresh[Timeout]Ms in the config');
    expect(places(search.find('ship-it').hits)).toEqual(['s1#1 agent']);
    expect(places(search.find('it-ship').hits)).toEqual([]);
    expect(places(search.find('use').hits)).toEqual(['s2#1 person']);
    expect(lit(search.find('用pnpm安装').hits[0])).toBe('Ｕｓｅ pnpm 11 [用pnpm安装]依赖, see src/login_form.ts');
    expect(places(search.find('src/login_form.ts').hits)).toEqual(['s2#1 person']);
    expect(places(search.find('form').hits)).toEqual(['s2#1 person']);
    // Words between quotes stand together.
    expect(places(search.find('"in the config"').hits)).toEqual(['s1#1 person']);
    expect(places(search.find('"in config"').hits)).toEqual([]);
  });

  it('what is typed is never read as anything but words: signs, quotes, operators, none at all', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [{ person: 'a "quoted" word AND another; NOT this p1' }]);
    await search.refresh();
    for (const odd of ['"', '""', '* (', 'NEAR(', 'person:', '^a', "it's", '{x', '😀', '', '   ', '\u0000']) expect(() => search.find(odd)).not.toThrow();
    expect(search.find('').hits).toEqual([]);
    expect(places(search.find('AND').hits)).toEqual(['s1#1 person']);
    expect(places(search.find('p1').hits)).toEqual(['s1#1 person']);
    // Only words said are searched, not how the index files them (its project, `p1`), nor what the model thought.
    expect(search.find('p2').hits).toEqual([]);
    expect(search.find('bananas').hits).toEqual([]);
  });
});

describe('any run of words that was said', () => {
  it('finds the turn it was said in, whatever the script and the signs around it', async () => {
    const { home, search } = world();
    const word = fc.constantFrom('登录', '超时', '一', '的', 'pnpm', 'Install', 'refreshTimeoutMs', 'login_form', 'src/a.ts', '--no-verify', 'НЕТ', 'ＡＢ', '𠮷野', 'v2', 'é', '日本語', '__init__');
    const between = fc.constantFrom('', ' ', '，', '\n', '" ', "'", ' * ', ' (', ') ', ': ', '-');
    const said = fc.array(fc.tuple(word, between), { minLength: 2, maxLength: 14 }).map((all) => all.flat().join(''));
    const texts = fc.sample(said, { numRuns: 120, seed: 11 });
    wrote(home, 's1', { day: '2026-12-20' }, texts.slice(0, 50).map((person) => ({ person })));
    wrote(home, 's2', { day: '2026-12-21' }, texts.slice(50).map((agent) => ({ agent })));
    await search.refresh();
    texts.forEach((text, at) => {
      const all = pieces(text);
      const first = all[at % all.length]!;
      const last = all[Math.min(all.length - 1, all.indexOf(first) + (at % 5))]!;
      const typed = text.slice(first.from, Math.max(first.to, last.to));
      const hits = search.find(typed, { limit: 200, perSession: 200 }).hits;
      expect(places(hits), JSON.stringify({ typed, text })).toContain(at < 50 ? `s1#${String(at + 1)} person` : `s2#${String(at - 49)} agent`);
    });
    expect(search.state().problem).toBeUndefined();
  });
});

describe('what comes first', () => {
  it('the person’s own words before the agent’s, those before a tool’s, on the same day; newer before older', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [{ shell: ['cat notes', 'the cache is warm'] }, { agent: 'The cache is cold.' }, { person: 'clear the cache' }]);
    wrote(home, 's2', { day: '2026-06-01' }, [{ person: 'cache everything' }]);
    wrote(home, 's3', { day: '2026-12-22' }, [{ person: 'cache nothing' }]);
    await search.refresh();
    expect(places(search.find('cache').hits)).toEqual(['s3#1 person', 's1#3 person', 's1#2 agent', 's2#1 person', 's1#1 tool']);
    expect(places(search.find('cache', { limit: 2 }).hits)).toEqual(['s3#1 person', 's1#3 person']);
  });

  it('a word in the turn anywhere counts: the person said one, the agent the other', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [{ person: 'why is the build red', agent: 'A snapshot test drifted.' }]);
    await search.refresh();
    expect(search.find('build snapshot').hits).toHaveLength(1);
  });

  it('no turn holds every word: the closest are given, and that they are only close', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [{ person: 'migrate the billing tables to the new schema' }, { person: 'rename the button' }]);
    await search.refresh();
    const found = search.find('billing schema rollback');
    expect(found.close).toBe(true);
    expect(places(found.hits)).toEqual(['s1#1 person']);
    expect(search.find('billing schema').close).toBeUndefined();
    // One word of three is not close.
    expect(search.find('button rollback elephant').hits).toEqual([]);
    // Unless asked for: those that hold any of them, the rarest first.
    expect(search.find('button rollback elephant', { any: true })).toMatchObject({ close: true, hits: [{ session: 's1', turn: 2 }] });
    expect(places(search.find('billing schema button', { any: true }).hits)).toEqual(['s1#1 person']);
    expect(search.find('rollback elephant', { any: true })).toEqual({ hits: [] });
  });

  it('a session does not fill the answer: a few of its turns at most', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-22' }, Array.from({ length: 12 }, (_, n) => ({ person: `lint again ${String(n)}` })));
    wrote(home, 's2', { day: '2026-12-01' }, [{ person: 'lint once' }]);
    await search.refresh();
    const hits = search.find('lint', { perSession: 3 }).hits;
    expect(hits.map((hit) => hit.session)).toEqual(['s1', 's1', 's1', 's2']);
  });
});

describe('the nearest place in one session', () => {
  it('by the one thing said that holds the most of the words, not by what a turn holds here and there; what was undone and what tools printed are no place', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [
      { person: '加一个导出按钮', agent: '加好了。' },
      { person: '换成链接', agent: '导出是一个链接了。' },
      { person: '加预算', agent: '预算好了。', shell: ['echo 导出链接', '导出链接'] },
      { person: '导出链接换个颜色', agent: '换好了。' },
      { undo: 3, person: '提交', agent: '好了，导出也在里面。' },
    ]);
    wrote(home, 's2', { day: '2026-12-21' }, [{ person: '导出链接' }]);
    await search.refresh();
    const near = (...words: string[]): string => ((its) => `${places(its.hits).join()}: ${[...(its.hits[0]?.shared ?? [])].join(' ')}`)(search.nearest(words, 's1'));
    expect(near('导出')).toBe('s1#1 person: 导出');
    expect(near('导出', '链接')).toBe('s1#2 agent: 导出 链接');
    expect(near('预算')).toBe('s1#3 person: 预算');
    expect(near('颜色')).toBe(': ');
    expect(search.nearest(['导出'], 'gone').hits).toEqual([]);
    expect(search.nearest([], 's1').hits).toEqual([]);
  });
});

describe('where', () => {
  it('one project or every one; a member’s work is found under its lead; what was undone says so and comes last', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [{ person: 'add paging to the list' }, { person: 'paging by cursor' }, { undo: 1, person: 'paging by page number' }]);
    wrote(home, 's2', { day: '2026-12-21', project: '/work/other' }, [{ person: 'paging elsewhere' }]);
    wrote(home, 's3', { day: '2026-12-20', project: join(SHOP, 'api'), parent: { session: 's1', call: 'c1.1', name: 'api' } }, [{ agent: 'The api has paging now.' }]);
    await search.refresh();
    const here = search.find('paging', { project: SHOP }).hits;
    expect(places(here)).toEqual(['s1#3 person', 's1#1 person', 's3#1 agent', 's1#2 person']);
    expect(here[2]!.member).toEqual({ lead: 's1', name: 'api' });
    expect(here[2]!.began).toBe('add paging to the list');
    expect(here[2]!.project).toBe(SHOP);
    expect(here.map((hit) => hit.undone === true)).toEqual([false, false, false, true]);
    expect(places(search.find('paging', { project: SHOP, except: 's1' }).hits)).toEqual(['s3#1 agent']);
    expect(search.find('paging').hits).toHaveLength(5);
    expect(search.find('paging', { project: '/work/none' }).hits).toEqual([]);
  });

  it('a conversation brought in is found before any turn, by its own title', async () => {
    const { home, search } = world();
    const file = 'files/abc.md';
    mkdirSync(sessionFolder(home, 's1').files, { recursive: true });
    writeFileSync(join(sessionFolder(home, 's1').dir, file), '# Old\n\nYou: tune the kiln temperature\n');
    wrote(home, 's1', { day: '2026-12-20', from: { imported: 'an earlier program', title: 'Kiln work', file } }, []);
    await search.refresh();
    expect(search.find('kiln temperature').hits[0]).toMatchObject({ session: 's1', turn: 0, who: 'imported', began: 'Kiln work' });
  });

  it('a long output is searched by its beginning and its end; the snippet is where the words are', async () => {
    const { home, search } = world();
    const long = `start-mark ${'noise line\n'.repeat(1500)} middle-mark ${'noise line\n'.repeat(1500)} end-mark`;
    wrote(home, 's1', { day: '2026-12-20' }, [{ shell: ['pnpm test', long] }]);
    await search.refresh();
    expect(search.find('start-mark').hits).toHaveLength(1);
    expect(lit(search.find('end-mark').hits[0])).toMatch(/\[end-mark\]$/);
    expect(search.find('middle-mark').hits).toEqual([]);
    expect(places(search.find('pnpm test').hits)).toEqual(['s1#1 tool']);
  });
});

describe('kept up, and rebuilt', () => {
  it('reads what a record gained, once a turn has ended; a session gone from the disk is gone from the index', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [{ person: 'first apple' }]);
    await search.refresh();
    goesOn(home, 's1', '2026-12-21', 2, [{ person: 'second pear', unfinished: true }]);
    await search.grown('s1');
    expect(search.find('pear').hits).toEqual([]);
    appendFileSync(sessionFolder(home, 's1').records, writeLine({ kind: 'turn-end', at: '2026-12-21T09:00:00.000Z', n: 2, reason: 'done' }));
    await search.grown('s1');
    await search.grown('s1');
    expect(places(search.find('pear').hits)).toEqual(['s1#2 person']);
    rmSync(sessionFolder(home, 's1').dir, { recursive: true });
    await search.refresh();
    expect(search.find('apple').hits).toEqual([]);
  });

  it('a session in a copy of the project is one of the project’s, and the files it changed are named as they are there', async () => {
    const { home, search } = world();
    const copy = join(home.root, 'copies', '1223-7f3a');
    wrote(home, 's1', { day: '2026-12-20', project: join(copy, 'shop'), of: SHOP }, [{ person: 'paging in a copy', changed: [join(copy, 'shop', 'src', 'days.ts'), '/etc/hosts'] }]);
    wrote(home, 's2', { day: '2026-12-21', project: join(copy, 'work', 'shop'), of: SHOP }, [{ person: 'paging in a folder of it', changed: [join(copy, 'work', 'shop', 'days.ts'), join(copy, 'work', 'other.ts')] }]);
    await search.refresh();
    expect(places(search.find('paging', { project: SHOP }).hits)).toEqual(['s2#1 person', 's1#1 person']);
    expect(search.sessions({ project: SHOP }).map((one) => one.files)).toEqual([['src/days.ts'], ['days.ts']]);
  });

  it('a project’s sessions one by one, the earliest first: how the person’s words began in each turn that still stands, and the files changed', async () => {
    const { home, search } = world();
    wrote(home, 's2', { day: '2026-12-20' }, [{ person: '发布的日子\n定一下', agent: '周二和周四？' }, { person: '就这样' }]);
    wrote(home, 's1', { day: '2026-12-02' }, [{ person: 'first try', changed: [join(SHOP, 'src', 'days.ts'), '/etc/hosts'] }, { person: 'taken back since', changed: [join(SHOP, 'gone.ts')] }, { person: 'x'.repeat(400), undo: 1, changed: [join(SHOP, 'src', 'days.ts'), join(SHOP, 'README.md')] }]);
    wrote(home, 's3', { day: '2026-12-21', project: '/work/other' }, [{ person: 'elsewhere' }]);
    wrote(home, 's4', { day: '2026-12-21', parent: { session: 's2', call: 'c1.1', name: 'scout' } }, [{ person: 'a member’s' }]);
    wrote(home, 's5', { day: '2026-12-22' }, [{ agent: 'no one said a word' }]);
    wrote(home, 's6', { day: '2026-12-23', project: '/work/older', from: { imported: 'scream-code', title: 'Moving the tables', file: 'files/imported.md' } }, []);
    writeFileSync(join(sessionFolder(home, 's6').files, 'imported.md'), 'User: move the tables');
    await search.refresh();
    const all = search.sessions({ project: SHOP });
    expect(all.map((one) => [one.session, one.at.slice(0, 10), one.words.map(({ n }) => n)])).toEqual([['s1', '2026-12-02', [1, 3]], ['s2', '2026-12-20', [1, 2]]]);
    // The files changed in it, from the project's folder, in the turns that stand; those outside it are left out.
    expect(all.map((one) => one.files)).toEqual([['src/days.ts', 'README.md'], []]);
    expect(all[1]!.words).toEqual([{ n: 1, text: '发布的日子 定一下' }, { n: 2, text: '就这样' }]);
    expect(all[0]!.words[1]!.text.length).toBeLessThanOrEqual(120);
    expect(search.sessions({ project: [SHOP, '/work/other'], except: 's2' }).map((one) => one.session)).toEqual(['s1', 's3']);
    expect(search.sessions({ project: '/work/older' })).toMatchObject([{ session: 's6', words: [{ n: 0, text: 'Moving the tables' }] }]);
    expect(search.sessions({ project: '/nowhere' })).toEqual([]);
  });

  it('kept between runs; broken, of another make, or gone: made again', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [{ person: 'only once' }]);
    await search.refresh();
    await search.close();
    const file = join(home.derived, 'search.db');
    expect(existsSync(file)).toBe(true);
    const again = openSearch(home, { now: () => NOW });
    // Before it looks at any record: what the last run read is there.
    expect(places(again.find('once').hits)).toEqual(['s1#1 person']);
    await again.close();
    writeFileSync(file, 'not an index at all, whatever it was before');
    const mended = openSearch(home, { now: () => NOW });
    // Found out by asking, or by reading: either way it is thrown away and made again.
    expect(mended.find('once').hits).toEqual([]);
    await mended.refresh();
    expect(places(mended.find('once').hits)).toEqual(['s1#1 person']);
    await mended.close();
    for (const end of ['', '-wal', '-shm']) rmSync(file + end, { force: true });
    const fresh = openSearch(home, { now: () => NOW });
    open.push(fresh);
    await fresh.refresh();
    expect(places(fresh.find('once').hits)).toEqual(['s1#1 person']);
  });

  it('a record with broken lines, words in many scripts, and characters outside the basic plane', async () => {
    const { home, search } = world();
    wrote(home, 's1', { day: '2026-12-20' }, [{ person: '𠮷野家の牛丼 сервер упал 서버가 멈췄다 ระบบล่ม' }]);
    appendFileSync(sessionFolder(home, 's1').records, '{"kind":"said","at":"2026-12-2\nnot json\n');
    goesOn(home, 's1', '2026-12-21', 2, [{ person: 'after the broken lines' }]);
    await search.refresh();
    for (const word of ['𠮷野家', '牛丼', 'СЕРВЕР', '서버', 'ระบบ', 'broken']) expect(search.find(word).hits, word).toHaveLength(1);
  });

  it('while a long reading goes on, the rest of the program keeps running, and what is read so far can be found', async () => {
    const { home, search } = world();
    for (let n = 0; n < 60; n += 1) wrote(home, `s${String(n).padStart(3, '0')}`, { day: '2026-12-20' }, Array.from({ length: 20 }, (_, k) => ({ person: `question ${String(k)} about ${String(n * k)}`, shell: ['cat log', 'line of output, many words in it '.repeat(120)], agent: `Answer ${String(k)}. ${'More words follow here. '.repeat(20)}` })));
    let longest = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
    }, 1);
    await search.refresh();
    clearInterval(beat);
    expect(search.state()).toMatchObject({ reading: false });
    // Read by a thread of its own: this one only starts it. Room for a machine doing nine other things.
    expect(longest).toBeLessThan(150);
    expect(search.find('question').hits).toHaveLength(20);
  });
});
