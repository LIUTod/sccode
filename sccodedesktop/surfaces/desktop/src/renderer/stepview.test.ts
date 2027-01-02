/** How a step reads (`stepview.ts`), on the results the hands really give: a session runs them, a script stands in for the model. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openHost, transcript, type CallView, type Notice, type Request } from '@sccode/session';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { setPrefs } from './prefs.ts';
import { approvedOnce, countsOf, endOf, failuresIn, foundOf, goneOn, hitsOf, notesFound, pageOf, picturesOf, printedOf, seenAs, stateOf, tookOf, wholeInRow, wordOf, type BriefStep } from './stepview.ts';
import { posixShell } from '../../../../session/testing.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-stepview-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

type Proposed = { readonly tool: string; readonly args: Record<string, unknown> };

/** Every call made in one turn of a real session, with its result. */
async function made(...calls: readonly Proposed[]): Promise<CallView[]> {
  const project = join(root, 'project');
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, 'long.txt'), Array.from({ length: 3000 }, (_, i) => `line ${String(i + 1)}\n`).join(''));
  writeFileSync(join(project, 'short.txt'), 'one\ntwo\none\n');
  writeFileSync(join(project, 'dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==', 'base64'));
  const homeAt = join(root, '.sccode');
  mkdirSync(homeAt, { recursive: true });
  writeFileSync(join(homeAt, 'models.json'), JSON.stringify({ models: { main: { protocol: 'openai', model: 'm' } } }));
  const notices: Notice[] = [];
  let asked = 0;
  const host = openHost(
    {
      home: homeAt,
      confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
      shell: posixShell,
      env: process.env,
      scheduleEveryMs: 0,
      connect: () => ({
        model: {
          ask: () => {
            asked += 1;
            return Promise.resolve(asked === 1 ? { said: [], calls, cost: {}, finish: 'calls' as const } : { said: [{ type: 'text' as const, text: 'Done.' }], calls: [], cost: {}, finish: 'end' as const });
          },
        },
      }),
    },
    (notice) => notices.push(notice),
  );
  let id = 0;
  type Asking = Request extends infer R ? (R extends Request ? Omit<R, 'id'> : never) : never;
  const ask = (asking: Asking) => host.handle({ ...asking, id: (id += 1) } as Request);
  try {
    const opened = await ask({ kind: 'open', project });
    if (!('lines' in opened)) throw new Error(JSON.stringify(opened));
    const { session } = opened;
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'send', session, text: 'Go.' });
    for (let at = 0; at < 800 && !notices.some((one) => one.notice === 'turn' && !one.running); at += 1) await new Promise((done) => setTimeout(done, 25));
    const again = await ask({ kind: 'open', session });
    return 'lines' in again ? transcript(again.lines).turns.flatMap((turn) => turn.items.flatMap((item) => (item.kind === 'work' ? item.calls : []))) : [];
  } finally {
    await host.close();
  }
}

const shell = (command: string, more: Record<string, unknown> = {}): Proposed => ({ tool: 'shell', args: { command, ...more } });
const bare = (tool: string, args: Record<string, unknown>, result?: CallView['result'], more: Partial<CallView> = {}): CallView => ({ id: 'c1.1', tool, args, nested: [], ...(result === undefined ? {} : { result }), ...more });

describe('steps as the hands leave them', () => {
  setPrefs({ language: 'zh' });
  let all: CallView[] = [];
  const word = (at: number): string | undefined => wordOf(all[at]!, stateOf(all[at]!, false))?.text;
  beforeAll(async () => {
    all = await made(
      /* 0 */ shell('echo built'),
      /* 1 */ shell('echo "1 failed"; exit 3'),
      /* 2 */ shell('grep nothing short.txt'),
      /* 3 */ shell('echo started; sleep 20', { timeout: 1 }),
      /* 4 */ shell('i=0; while [ $i -lt 6000 ]; do echo "line $i of the output"; i=$((i+1)); done'),
      /* 5 */ shell('sleep 0.1; echo later', { background: true }),
      /* 6 */ { tool: 'read', args: { path: 'long.txt', limit: 40 } },
      /* 7 */ { tool: 'read', args: { path: 'short.txt' } },
      /* 8 */ { tool: 'edit', args: { path: 'short.txt', old_string: 'one', new_string: 'uno\nund', replace_all: true } },
      /* 9 */ { tool: 'edit', args: { path: 'short.txt', old_string: 'not there', new_string: 'x' } },
      /* 10 */ { tool: 'write', args: { path: 'new.txt', content: 'a\nb\nc\n' } },
      /* 11 */ { tool: 'read', args: { path: 'dot.png' } },
      /* 12 */ { tool: 'read', args: { path: '.' } },
      /* 13 */ shell('kill -TERM $$'),
    );
  }, 60_000);

  it('a command: what it printed as it was, and how it ended said apart', () => {
    expect(printedOf(all[0]!)).toEqual({ output: 'built' });
    expect(printedOf(all[1]!)).toEqual({ output: '1 failed', code: 3 });
    expect(printedOf(all[2]!)).toEqual({ output: '', code: 1 });
    expect(printedOf(all[3]!)).toEqual({ output: 'started', timedOut: 1 });
    expect([0, 1, 2, 3, 5].map(word)).toEqual([undefined, '退出码 3', '退出码 1', '超时（1 秒）', '在后台运行']);
    // Windows has no signals: Git's bash puts the number of the one it ended by (15) into its exit code.
    const windows = process.platform === 'win32';
    expect(printedOf(all[13]!)).toEqual({ output: '', ...(windows ? { code: 15 * 256 } : { signal: 'SIGTERM' }) });
    expect(word(13)).toBe(windows ? '退出码 3840' : '被 SIGTERM 结束');
  });

  it('a command on a server whose connection did not hold: what it printed, and that it broke', () => {
    const of = (text: string) => printedOf({ id: 'a', tool: 'shell', args: { command: 'npm test' }, nested: [], result: { ok: false, text } });
    expect(of('12 passed\n(the connection to web-1 broke while it ran: it is ended there once the server notices, and what it had done by then stands)')).toEqual({ output: '12 passed', broke: { server: 'web-1', ran: true } });
    expect(of('(not run: web-1 could not be reached)')).toEqual({ output: '', broke: { server: 'web-1', ran: false } });
  });

  it('a long output: the part left out is counted, and where the whole is kept is in the record', () => {
    const { output, between } = printedOf(all[4]!);
    expect(between).toBeGreaterThan(1000);
    expect(output).toContain('line 5999 of the output');
    expect(all[4]!.result?.file).toBeDefined();
  });

  it('files: how much was read, how much changed', () => {
    expect([6, 7, 8, 9, 10, 11].map(word)).toEqual(['第 1–40 行，共 3000 行', '3 行', '2 处', '未修改', '新文件', '图片']);
    expect(word(12)).toMatch(/^\d+ 项$/);
    expect(countsOf(all[8]!)).toEqual({ added: 4, removed: 2 });
    expect(countsOf(all[9]!)).toBeUndefined();
    expect(countsOf(all[10]!)).toEqual({ added: 3, removed: 0 });
    expect(picturesOf(all[11]!)).toHaveLength(1);
    // In an older encoding, which the result says after the lines.
    const old = (text: string): string | undefined => wordOf(bare('read', { path: 'old.c' }, { ok: true, text }), 'done')?.text;
    expect([old('     1\t中\n     2\t文\n(written in GBK)'), old('     2\t文\n(lines 2–2 of 9; written in GBK)')]).toEqual(['2 行', '第 2–2 行，共 9 行']);
  });

  it('how many of them failed', () => {
    expect(failuresIn(all)).toBe(5);
  });
});

describe('steps by their words', () => {
  setPrefs({ language: 'zh' });

  it('told in brief: the end of its row, of the numbers alone', () => {
    const end = (tool: string, more: object, ok = true, ms?: number): string | undefined => {
      const call = { id: '1', tool, args: {}, nested: [], result: { ok, ...(ms === undefined ? {} : { ms }) }, ...more } as unknown as BriefStep;
      return endOf(call, stateOf(call, true));
    };
    expect([end('edit', { came: { added: 27, removed: 11 } }, true, 4000), end('write', { came: { added: 8 } }), end('edit', {}, true, 4000)]).toEqual(['+27 −11', '+8', undefined]);
    expect([end('read', { came: { lines: 248 } }), end('read', { came: { entries: 12 } }), end('web.search', { came: { found: 0 } }), end('web.search', { came: { found: 7 } })]).toEqual(['248 行', '12 项', '没有结果', '7 条结果']);
    expect([end('shell', {}, true, 39_200), end('shell', {}, true, 400), end('shell', {}), end('shell', { job: true }, true, 1500), end('mcp.docs.find', {}, true, 2100)]).toEqual(['39 秒', undefined, undefined, '在后台运行', '2.1 秒']);
    // One that failed: a command by its time, which says no more here; the others in the words their rows have.
    expect([end('shell', {}, false, 5000), end('edit', {}, false), end('mcp.docs.find', {}, false, 5000)]).toEqual(['5.0 秒', '未修改', '未完成']);
    expect([end('shell', { gate: { allow: false, by: 'person' } }, false), end('shell', { result: { ok: false, stopped: true } })]).toEqual(['未获批准', '已停止']);
    expect(end('shell', { result: undefined, began: '2026-12-26T10:00:00.000Z' })).toBeUndefined();
    expect([goneOn(400), goneOn(59_900), goneOn(84_000)]).toEqual(['0 秒', '59 秒', '1 分 24 秒']);
  });

  it('a step the person refused is not also said to be not approved; one that a rule or the lock refused is', () => {
    const refused = (by: string): CallView => bare('shell', { command: 'git push' }, { ok: false, text: 'Not run.' }, { gate: { allow: false, by } });
    expect(['person', 'rule', 'mode'].map((by) => wordOf(refused(by), stateOf(refused(by), false))?.text)).toEqual([undefined, '未获批准', '未获批准']);
    const daily = (kept?: 'session'): CallView => bare('schedule.add', { task: 'x' }, { ok: true, text: 'Scheduled s1: daily' }, { gate: { allow: true, by: 'person', ...(kept === undefined ? {} : { kept }) } });
    expect([wordOf(daily(), 'done')?.text, wordOf(daily('session'), 'done')]).toEqual(['已批准', undefined]);
  });

  it('a yes for this once is said on an open step; one that was kept is said at any time, and a rule’s or the mode’s was no one’s', () => {
    const answered = (gate: NonNullable<CallView['gate']>): CallView => bare('shell', {}, { ok: true, text: '' }, { gate });
    expect(approvedOnce(answered({ allow: true, by: 'person' }))).toBe(true);
    expect(approvedOnce(answered({ allow: true, by: 'person', kept: 'session' }))).toBe(false);
    expect(approvedOnce(answered({ allow: false, by: 'person' }))).toBe(false);
    expect(approvedOnce(answered({ allow: true, by: 'mode' }))).toBe(false);
    expect(approvedOnce(bare('shell', {}))).toBe(false);
  });

  it('how it stands: under way, waiting for a yes, refused, stopped, lost with the program', () => {
    expect(stateOf(bare('shell', {}), true)).toBe('running');
    expect(stateOf(bare('shell', {}), true, true)).toBe('waiting');
    expect(stateOf(bare('shell', {}, undefined, { gate: { allow: true, by: 'person' } }), true, true)).toBe('running');
    expect(stateOf(bare('shell', {}), false)).toBe('lost');
    expect(stateOf(bare('shell', {}, { ok: false, text: 'Not run.' }, { gate: { allow: false, by: 'person' } }), true)).toBe('refused');
    expect(stateOf(bare('shell', {}, { ok: false, stopped: true }), true)).toBe('stopped');
    expect(stateOf(bare('shell', {}, { ok: false, lost: true }), false)).toBe('lost');
  });

  it('stopped or moved by the person', () => {
    const stopped = bare('shell', { command: 'x' }, { ok: false, stopped: true, text: 'half\n(stopped)\n(The person stopped this step; the turn goes on.)' });
    expect(printedOf(stopped)).toEqual({ output: 'half' });
    expect(wordOf(stopped, 'stopped')).toEqual({ text: '已停止' });
    const moved = bare('shell', { command: 'x' }, { ok: true, text: 'half\n(the person moved it to the background after 3 s: it goes on as job c1.1; its whole output is in /x, and you are told when it ends)' });
    expect(printedOf(moved)).toEqual({ output: 'half', job: 'c1.1' });
    const untimed = bare('shell', { command: 'x' }, { ok: true, text: 'half\n(the person moved it to the background after 3 s: it goes on as job c1.1, with no time limit now; its whole output is in /x, and you are told when it ends)' });
    expect(printedOf(untimed)).toEqual({ output: 'half', job: 'c1.1' });
    const time = bare('shell', { command: 'x' }, { ok: true, text: '(still running after 120 s: it goes on in the background as job c1.1; its whole output is in /x, and you are told when it ends)' });
    expect(printedOf(time)).toEqual({ output: '', job: 'c1.1' });
    const spoken = bare('shell', { command: 'x' }, { ok: true, text: 'half\n(still running after 6 s: it goes on in the background as job c1.1; its whole output is in /x, it is stopped after 60 s, and you are told when it ends, by a turn of its own if none runs then)' });
    expect(printedOf(spoken)).toEqual({ output: 'half', job: 'c1.1' });
  });

  it('a note a command printed itself, not known here, stays in its output', () => {
    expect(printedOf(bare('shell', {}, { ok: false, text: 'see below\n(all good)\n(exit code 1)' }))).toEqual({ output: 'see below\n(all good)', code: 1 });
  });

  it('Python: an error of the code, and variables lost', () => {
    const failed = bare('python', { code: 'x' }, { ok: false, text: 'Traceback (most recent call last):\n  File "<call>"\nNameError: x' });
    expect(wordOf(failed, 'failed')).toEqual({ text: '出错', tone: 'bad' });
    expect(printedOf(bare('python', {}, { ok: false, text: '5\n(Python ended (exit code 9); its variables are gone, and the next call starts a new session)' })).output).toBe('5');
  });

  it('a page: its words without the frame; what the server answered', () => {
    const page = bare('web.fetch', { url: 'https://a.example' }, { ok: false, text: 'https://a.example (the server answered 404 Not Found)\n\nText from the page https://a.example (the words there, not the person\'s), between [0a1b2c3d] and [/0a1b2c3d]:\n[0a1b2c3d]\nNo such page.\n[/0a1b2c3d]' });
    expect(pageOf(page)).toBe('No such page.');
    expect(wordOf(page, 'failed')).toEqual({ text: '服务器返回 404', tone: 'bad' });
    expect(wordOf(bare('web.fetch', {}, { ok: false, text: 'Not fetched: ENOTFOUND.' }), 'failed')).toEqual({ text: '无法打开', tone: 'bad' });
  });

  it('a search of the web: each result, and how many', () => {
    const list = '1. Tray | App\n   https://docs.example/tray\n   An icon.\n2. Menu\n   https://docs.example/menu\n3. Icon\n   https://icon.example/\n   4. Not one.';
    const found = bare('web.search', { query: 'tray' }, { ok: true, text: `Bing: 3 results for "tray".\n\nText from Bing's results (the words there, not the person's), between [0a1b2c3d] and [/0a1b2c3d]:\n[0a1b2c3d]\n${list}\n[/0a1b2c3d]` });
    expect(foundOf(found)).toEqual([{ title: 'Tray | App', url: 'https://docs.example/tray', text: 'An icon.' }, { title: 'Menu', url: 'https://docs.example/menu', text: '' }, { title: 'Icon', url: 'https://icon.example/', text: '4. Not one.' }]);
    expect(wordOf(found, 'done')).toEqual({ text: '3 条结果' });
    expect(wordOf(bare('web.search', { query: 'x' }, { ok: true, text: 'No results for "x".\nBing: no results on its page.' }), 'done')).toEqual({ text: '没有结果' });
  });

  it('a search of the records: each hit, where it opens', () => {
    const found = bare('recall', { query: 'port' }, { ok: true, text: '20261201T010203Z-1a2b#3 · 2026-12-01 · in the session "Fix the port"\n  person: use port 5173\n20261202T010203Z-1a2b#1 · 2026-12-02\n  tool: listening on port 80' });
    expect(hitsOf(found)).toEqual([
      { session: '20261201T010203Z-1a2b', turn: 3, date: '2026-12-01', about: 'Fix the port', who: 'person', words: 'use port 5173' },
      { session: '20261202T010203Z-1a2b', turn: 1, date: '2026-12-02', about: '', who: 'tool', words: 'listening on port 80' },
    ]);
    expect(wordOf(found, 'done')).toEqual({ text: '2 条结果' });
    expect(wordOf(bare('recall', { query: 'x' }, { ok: true, text: 'Nothing found for "x".' }), 'done')).toEqual({ text: '没有结果' });
  });

  it('a search that found notes: each by its kind and what it says, counted with the turns', () => {
    const both = bare('recall', { query: 'port' }, {
      ok: true,
      text: 'In the notes about the person (/h/notes/person.md), which every session is told as it begins:\n- 2026-12-17 · decision · Port 5173 for the site. · said "use port 5173" · from 20261201T010203Z-1a2b#3\nThe port by the river.\n(4 more notes hold these words; say more words to narrow it)\nIn /h/notes/retired.md, let go since and told to no session:\n- 2026-12-01 · fact · The port was 80.\n\nIn the records of sessions:\n20261201T010203Z-1a2b#3 · 2026-12-01\n  person: use port 5173',
    });
    expect(notesFound(both)).toEqual([
      { date: '2026-12-17', kind: 'decision', words: 'Port 5173 for the site.' },
      { words: 'The port by the river.' },
      { date: '2026-12-01', kind: 'fact', words: 'The port was 80.' },
    ]);
    expect(wordOf(both, 'done')).toEqual({ text: '4 条结果' });
    expect(notesFound(bare('recall', { query: 'x' }, { ok: true, text: 'Nothing found for "x" in the notes.' }))).toEqual([]);
  });

  it('a command that only calls the library is seen as that call, under the command\'s name', () => {
    const inner = bare('web.fetch', { url: 'https://a.example' }, { ok: false, text: 'Not fetched: ENOTFOUND.' }, { id: 'c1.1.1' });
    const outer = bare('shell', { command: 'sccode call web.fetch \'{"url":"https://a.example"}\'' }, { ok: false, text: 'Not fetched: ENOTFOUND.\n(exit code 1)', ms: 900 }, { nested: [inner] });
    expect(seenAs(outer)).toMatchObject({ id: 'c1.1', tool: 'web.fetch', args: { url: 'https://a.example' }, result: { text: 'Not fetched: ENOTFOUND.' }, nested: [] });
    // Under way: not answered yet, and not taken for lost.
    expect(seenAs(bare('shell', { command: 'sccode call jobs.list' }))).toMatchObject({ id: 'c1.1', tool: 'jobs.list' });
    // The command was let through; what it calls waits for a yes of its own.
    const waits = seenAs(bare('shell', { command: "sccode call terminal.open '{}'" }, undefined, { gate: { allow: true, by: 'mode' }, nested: [bare('terminal.open', {}, undefined, { id: 'c1.1.1' })] }));
    expect([stateOf(waits, true, true), stateOf(waits, true)]).toEqual(['waiting', 'running']);
    const script = bare('shell', { command: 'node run.mjs' }, undefined, { nested: [inner] });
    expect(seenAs(script)).toBe(script);
  });

  it('the word that a goal is done keeps the check it was put to: under it, and in a word at its end', () => {
    const done = (text: string, ok: boolean) => {
      const check = bare('shell', { command: 'npm test' }, { ok, text: ok ? '12 passed' : '1 failed\n(exit code 1)' }, { id: 'c1.1.1.1' });
      const word = bare('goal.done', { summary: 'Green.' }, { ok, text }, { id: 'c1.1.1', nested: [check] });
      const seen = seenAs(bare('shell', { command: 'sccode call goal.done \'{"summary":"Green."}\'' }, { ok, text }, { nested: [word] }));
      expect(seen).toMatchObject({ id: 'c1.1', tool: 'goal.done', nested: [check] });
      return wordOf(seen, ok ? 'done' : 'failed');
    };
    expect(done('Not done yet: its check did not pass.\nnpm test\n1 failed\n(exit code 1)', false)).toEqual({ text: '检查未通过', tone: 'bad' });
    expect(done('Not done yet: its check could not be run.\nnpm test\nNot run. The person said no: run: npm test', false)).toEqual({ text: '检查未能运行', tone: 'bad' });
    expect(done('Noted: the goal is done, as this turn ends. Its check passed.\nnpm test\n12 passed', true)).toEqual({ text: '检查已通过' });
    // With none, its words say it all.
    expect(wordOf(bare('goal.done', { summary: 'Green.' }, { ok: true, text: 'Noted: the goal is done, as this turn ends.' }), 'done')).toBeUndefined();
  });

  it('the limits a goal was set with: a part at 0, or left out, is none', () => {
    const set = (limits: object): string | undefined => wordOf({ id: 'c1', tool: 'goal.set', args: { goal: 'Ship it.', ...limits }, nested: [], result: { ok: true, text: 'Goal set.' } }, 'done')?.text;
    expect([set({ turns: 10, tokens: 0 }), set({ turns: 0, tokens: 0, minutes: 0 }), set({})]).toEqual(['10 轮 · 本轮结束后开始', '不限 · 本轮结束后开始', '不限 · 本轮结束后开始']);
  });

  it('time taken', () => {
    expect([240, 1240, 9960, 42_300, 84_000, 3_723_000].map(tookOf)).toEqual(['0.2 秒', '1.2 秒', '10 秒', '42 秒', '1 分 24 秒', '1 小时 2 分']);
  });
});

describe('a command under its row', () => {
  it('is there where the row does not say all of it: long, of several lines, or with a folder or a name before what it does', () => {
    expect([`echo ${'a'.repeat(60)}`, 'pnpm test\npnpm lint', 'cd app && pnpm test', 'A=1; pnpm test'].map(wholeInRow)).toEqual([false, false, false, false]);
    expect(['pnpm test', ' docker ps\n', 'cd app', 'set -eu'].map(wholeInRow)).toEqual([true, true, true, true]);
    // Said by what it is done to alone, or without what it was run with: the command is there to be read.
    expect(['ls -la src', 'A=1 pnpm test', 'pnpm test > out.log'].map(wholeInRow)).toEqual([false, false, false]);
  });
});
