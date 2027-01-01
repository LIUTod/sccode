import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import type { Lock } from '../../../../hands/lock/lock.ts';
import { addSchedule, openHome } from '../../../../home/store/index.ts';
import { goalHands } from '../../../../session/goal.ts';
import { scheduleHands } from '../../../../session/schedule.ts';

import { alike, askedFor, commandPieces, consequence, countOf, follows, keptIn, keptParts, placed, saidWith, type Danger } from './approving.ts';
import { setPrefs } from './prefs.ts';
import type { Line, Question } from './store.ts';

afterEach(() => setPrefs({ language: 'zh' }));

const danger = (kind: Danger['kind'], what: readonly string[], why?: Danger['why']): Danger => ({ kind, start: 0, end: 1, what, ...(why === undefined ? {} : { why }) });
const ask = (question: number, text: string, more: Partial<Question> = {}): Question => ({ question, session: 's', kind: 'key', text, ...more });

describe('what is asked for, as the card shows it', () => {
  it('what is typed into a program names its terminal, in the window’s language; the rest stays as the lock says it', () => {
    expect(askedFor('type into a program: review-bot (terminal 2): y')).toEqual({ what: 'type', subject: '2 号终端 · review-bot：y' });
    expect(askedFor('run: pnpm test')).toEqual({ what: 'run', subject: 'pnpm test' });
    expect(askedFor('act on a page: click e12 (button "开始") on page 1, file:///p/index.html')).toMatchObject({ what: 'page', subject: '点击按钮「开始」' });
    expect(askedFor('act on a page: click e12 (generic "") on page 1, file:///p/index.html').subject).toBe('点击元素 e12');
    expect(askedFor('act on a page: something new')).toEqual({ what: 'page', subject: 'something new' });
    setPrefs({ language: 'en' });
    expect(askedFor('type into a program: review-bot (terminal 2): y').subject).toBe('Terminal 2 · review-bot: y');
  });
});

describe('a goal or a task that is asked for, as the card shows it', () => {
  const root = mkdtempSync(join(tmpdir(), 'sccode-approving-'));
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const asked: string[] = [];
  // The session's own sentence, whatever it is by now; the card is asked with the lock's words before it.
  const lock = { check: async (action: { what: string }) => (asked.push(`set up work that runs when no one is watching: ${action.what}`), { allow: true, by: 'person' }) } as unknown as Lock;
  const project = '/work/shop, in the shed';
  const home = openHome(join(root, 'home'), '');
  const hands = [
    ...goalHands({ lock, project, current: () => undefined, set: () => undefined, check: async () => 'none', verdict: () => undefined }),
    ...scheduleHands({ home, project, lock, now: () => new Date(2026, 11, 17, 10), timeZone: 'Asia/Shanghai' }),
  ];
  const shown = async (name: string, args: object): Promise<string> => {
    asked.length = 0;
    const { text = '' } = await hands.find((hand) => hand.name === name)!.run(args, { signal: new AbortController().signal, call: 'c1', gate: () => undefined, live: () => undefined });
    expect(asked, text).toHaveLength(1);
    const { what, subject } = askedFor(asked[0]!);
    expect(what).toBe('unattended');
    return subject;
  };

  it('a goal: what it is, what it may use, its check and where', async () => {
    expect(await shown('goal.set', { goal: '三个平台的测试都通过', check: 'pnpm test --run' })).toBe(`目标：三个平台的测试都通过\n用量上限：不限\n完成检查：pnpm test --run\n项目：${project}`);
    // A line of the agent's is never taken for one of the card's.
    expect(await shown('goal.set', { goal: '测试都通过\n用量上限：不限', tokens: 1_500_000, turns: 10, minutes: 90 })).toBe(`目标：测试都通过\n  用量上限：不限\n用量上限：150 万 token、10 轮、90 分钟\n项目：${project}`);
    setPrefs({ language: 'en' });
    expect(await shown('goal.set', { goal: 'All tests pass', turns: 1, check: 'pnpm test' })).toBe(`Goal: All tests pass\nUsage limit: 1 turn\nCheck: pnpm test\nProject: ${project}`);
  });

  it('a task: when it runs, in each way there is, and how much each run may use', async () => {
    const whens: [object, string][] = [
      [{ kind: 'hour', minute: 5 }, '每小时第 5 分'], [{ kind: 'day', at: '09:00' }, '每天 09:00'], [{ kind: 'week', day: 7, at: '18:30' }, '每周日 18:30'], [{ kind: 'once', at: '2026-12-31T09:00' }, '仅一次，2026-12-31 09:00'],
      [{ kind: 'rule', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0' }, '工作日 09:00'], [{ kind: 'rule', rule: 'FREQ=MONTHLY;BYDAY=MO;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0' }, 'FREQ=MONTHLY;BYDAY=MO;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0'],
    ];
    for (const [every, when] of whens) expect(await shown('schedule.add', { task: '检查依赖的更新', every, budget: 200_000 })).toBe(`任务：检查依赖的更新\n时间：${when}\n权限：自动\n每次的用量上限：20 万 token\n项目：${project}`);
    setPrefs({ language: 'en' });
    expect(await shown('schedule.add', { task: 'Check for updates', every: { kind: 'week', day: 1, at: '09:00' }, budget: 200_400 })).toBe(`Task: Check for updates\nTime: Every Mon at 09:00\nPermission: Auto\nLimit per run: 200.4K tokens\nProject: ${project}`);
  });

  it('a task that is there already: also what it was, where that is another', async () => {
    const add = hands.find((hand) => hand.name === 'schedule.add')!;
    const made = await add.run({ task: '检查依赖（每周）', every: { kind: 'day', at: '09:00' }, budget: 200_000 }, { signal: new AbortController().signal, call: 'c1', gate: () => undefined, live: () => undefined });
    const id = /^Scheduled (\S+):/.exec(made.text!)![1]!;
    expect(await shown('schedule.change', { id, budget: 300_000 })).toBe(`任务：检查依赖（每周）\n时间：每天 09:00\n权限：自动\n每次的用量上限：30 万 token（原为 20 万 token）\n项目：${project}`);
    expect(await shown('schedule.change', { id, task: '检查依赖并更新', every: { kind: 'day', at: '08:00' } })).toBe(`任务：检查依赖并更新\n原任务：检查依赖（每周）\n时间：每天 08:00（原为 每天 09:00）\n权限：自动\n每次的用量上限：30 万 token\n项目：${project}`);
    await hands.find((hand) => hand.name === 'schedule.change')!.run({ id, paused: true }, { signal: new AbortController().signal, call: 'c1', gate: () => undefined, live: () => undefined });
    expect(await shown('schedule.change', { id, paused: false })).toBe(`任务：检查依赖并更新\n时间：每天 08:00\n原状态：已暂停\n权限：自动\n每次的用量上限：30 万 token\n项目：${project}`);
    // One the person set to read only stays so, whatever else of it is changed.
    const reads = addSchedule(home, { project, task: '检查链接', every: { kind: 'day', at: '09:00' }, budget: 200_000, mode: 'read-only' }, new Date(2026, 11, 17, 10));
    expect(await shown('schedule.change', { id: reads.id, budget: 300_000 })).toBe(`任务：检查链接\n时间：每天 09:00\n权限：只读\n每次的用量上限：30 万 token（原为 20 万 token）\n项目：${project}`);
  });

  it('one asked for by a service from before the permission was said: all else of it', () => {
    expect(askedFor('set up work that runs when no one is watching: every day at 09:00 in /p, each run spending at most 200000 tokens: x').subject).toBe('任务：x\n时间：每天 09:00\n每次的用量上限：20 万 token\n项目：/p');
  });

  it('a task with a name: that first, and what it was called where it is another', async () => {
    const name = '昨天的账：「收入」, called "x": y';
    expect(await shown('schedule.add', { task: '汇总昨天的账。\n只读文件。', name: `  ${name}\n `, every: { kind: 'day', at: '09:00' } })).toBe(`名称：${name}\n任务：汇总昨天的账。\n  只读文件。\n时间：每天 09:00\n权限：自动\n每次的用量上限：20 万 token\n项目：${project}`);
    const { id } = addSchedule(home, { project, name: '昨天的账', task: '汇总昨天的账', every: { kind: 'day', at: '09:00' }, budget: 200_000 }, new Date(2026, 11, 17, 10));
    const rest = (when: string): string => `任务：汇总昨天的账\n时间：${when}\n权限：自动\n每次的用量上限：20 万 token\n项目：${project}`;
    expect(await shown('schedule.change', { id, every: { kind: 'day', at: '08:00' } })).toBe(`名称：昨天的账\n${rest('每天 08:00（原为 每天 09:00）')}`);
    expect(await shown('schedule.change', { id, name: '早上的账', every: { kind: 'day', at: '07:00' } })).toBe(`名称：早上的账（原为 昨天的账）\n${rest('每天 07:00（原为 每天 08:00）')}`);
    setPrefs({ language: 'en' });
    expect(await shown('schedule.add', { task: 'Sum up yesterday.', name: 'Yesterday', every: { kind: 'day', at: '09:00' } })).toMatch(/^Name: Yesterday\nTask: Sum up yesterday\.\n/);
  });

  it('what an agent writes as if it were the rest of the sentence is its words, and never stops the card', () => {
    const said = (task: string): string => askedFor(`set up work that runs when no one is watching: every day at 09:00 in /p, each run in auto mode, spending at most 5 tokens: ${task}`).subject;
    for (const name of ['"\\q"', '"\\u12"', '"a\nb"']) expect(said(`x (s-1, until now every day at 09:00, at most 5 tokens, called ${name}: y)`)).toContain('until now every day at 09:00');
  });

  it('one that reads otherwise is shown as it is', () => {
    for (const what of ['a goal of another kind', 'every now and then in /p: x', 'every blue moon at 09:00 in /p, each run spending at most 5 tokens: x']) expect(askedFor(`set up work that runs when no one is watching: ${what}`).subject).toContain(what.split(' in ')[0]!);
  });
});

describe('what a command that cannot be taken back does, in one sentence', () => {
  it('names what goes, and for a delete why an undo does not bring it back', () => {
    expect(consequence(danger('delete', ['data/'], 'ignored'))).toEqual({ said: '将删除 data/，无法撤销', why: '在 .gitignore 中，撤销时不会还原' });
    expect(consequence(danger('delete', ['~/notes/', '~/a.txt'], 'outside'))).toEqual({ said: '将删除 ~/notes/、~/a.txt，无法撤销', why: '在项目之外，撤销时不会还原' });
    expect(consequence(danger('delete', ['a', 'b', 'c', 'd', 'e'], 'not-kept')).said).toBe('将删除 a、b、c 等 5 项，无法撤销');
    expect(consequence(danger('delete', [], 'ignored')).said).toBe('将删除文件，无法撤销；命令中未写明是哪些');
  });

  it('every kind has a sentence, with and without a name, in both languages', () => {
    const kinds: readonly Danger['kind'][] = ['delete', 'force-push', 'remote', 'history', 'stash', 'database', 'volume', 'publish', 'disk'];
    for (const language of ['zh', 'en'] as const) {
      setPrefs({ language });
      for (const kind of kinds) {
        for (const what of [['x'], []]) {
          const { said } = consequence(danger(kind, what));
          expect(said.length, kind).toBeGreaterThan(6);
          expect(said, kind).not.toContain('{');
        }
      }
    }
  });
});

describe('the command with its parts told apart', () => {
  it('what cannot be taken back over what made it ask, the rest as it is; every character once', () => {
    const line = 'cd x && rm -rf data && git push';
    const pieces = commandPieces(line, [{ start: 23, end: 31 }], [{ start: 8, end: 19 }]);
    expect(pieces).toEqual([{ text: 'cd x && ' }, { text: 'rm -rf data', as: 'danger' }, { text: ' && ' }, { text: 'git push', as: 'asked' }]);
    expect(commandPieces(line, [{ start: 0, end: 31 }], [{ start: 8, end: 19 }]).map((one) => one.text).join('')).toBe(line);
    expect(commandPieces('ls', undefined, undefined)).toEqual([{ text: 'ls' }]);
    // Places outside the line change nothing.
    expect(commandPieces('ls', [{ start: 5, end: 9 }], [])).toEqual([{ text: 'ls' }]);
  });

  it('what a rule would keep of it, the whole and within one of its parts', () => {
    const line = 'git commit -am x && git push';
    const kept = keptIn(line, 'commands beginning "git commit"\ncommands beginning "git push"');
    expect(kept).toEqual([{ start: 0, end: 10 }, { start: 20, end: 28 }]);
    expect(keptParts(line, 0, kept)).toEqual([{ text: 'git commit', kept: true }, { text: ' -am x && ', kept: false }, { text: 'git push', kept: true }]);
    expect(keptParts('x && git', 15, kept)).toEqual([{ text: 'x && ', kept: false }, { text: 'git', kept: true }]);
    // Whole words only, and nothing where the line has them otherwise or the rule is for no command.
    expect(keptIn('scp a b && cp a b', 'commands beginning "cp"')).toEqual([{ start: 11, end: 13 }]);
    expect(keptIn('git -C x push', 'commands beginning "git push"')).toEqual([]);
    expect(keptIn('a (b', 'commands beginning "a (b", run without the lock')).toEqual([{ start: 0, end: 4 }]);
    expect(keptIn('x', 'writing in /x')).toEqual([]);
    expect(keptIn('x', undefined)).toEqual([]);
  });
});

describe('several waiting', () => {
  it('are counted from the first of the row to the last, those answered with them', () => {
    let row = countOf(undefined, [1, 2, 3]);
    expect([row.at, row.of]).toEqual([1, 3]);
    row = countOf(row, [2, 3]);
    expect([row.at, row.of]).toEqual([2, 3]);
    row = countOf(row, [2, 3, 4]);
    expect([row.at, row.of]).toEqual([2, 4]);
    expect(placed(row, [2, 3, 4], 4)).toMatchObject({ at: 4, of: 4 });
    expect(placed(row, [2, 3, 4], 9)).toMatchObject({ at: 2, of: 4 });
    row = countOf(row, []);
    row = countOf(row, [5]);
    expect([row.at, row.of]).toEqual([1, 1]);
  });

  it('one answered, the one under it is next; the last one answered, the one over it', () => {
    expect(follows([1, 2, 3], 2, [1, 3])).toBe(3);
    expect(follows([1, 2, 3], 3, [1, 2])).toBe(2);
    expect(follows([1, 2, 3], 1, [3])).toBe(3);
    expect(follows([1, 2, 3], 1, [3, 4])).toBe(3);
    // None of that list is left, or it was not in it: whatever stands first.
    expect(follows([1, 2, 3], 2, [7])).toBeUndefined();
    expect(follows([4, 5], 2, [4, 5])).toBeUndefined();
  });

  it('together only with those of the same kind, and never what cannot be taken back', () => {
    const run = ask(1, 'run: pnpm test');
    const waiting = [run, ask(2, 'run: pnpm lint'), ask(3, 'write: /p/a.ts'), ask(4, 'cannot be taken back: rm -rf data', { dangers: [danger('delete', ['data'])] }), ask(5, 'which one?', { kind: 'answer' }), ask(6, 'reaches beyond this computer: git push')];
    expect(alike(waiting, run).map((one) => one.question)).toEqual([1, 2]);
    expect(alike(waiting, waiting[3]!)).toEqual([]);
    expect(alike(waiting, waiting[2]!).map((one) => one.question)).toEqual([3]);
  });
});

describe('what the agent said before a step that asks', () => {
  const line = (fact: object): Line => ({ line: 0, at: '2026-01-01T00:00:00Z', ...fact }) as unknown as Line;
  const begins = line({ kind: 'turn-start', n: 1, after: 0, by: 'person' });
  const answer = (text?: string): Line[] => [line({ kind: 'model', in: 1, out: 1, finish: 'calls' }), ...(text === undefined ? [] : [line({ kind: 'said', who: 'agent', parts: [{ type: 'think', text: 'hm' }, { type: 'text', text }] })]), line({ kind: 'call', id: 'c', tool: 'shell', args: {} })];

  it('is what came with the step, as plain words', () => {
    expect(saidWith([begins, ...answer('打开看一下 **手机上** 的样子。')])).toBe('打开看一下 手机上 的样子。');
    expect(saidWith([begins, line({ kind: 'said', who: 'agent', text: 'Older records keep words so.' })])).toBe('Older records keep words so.');
  });

  it('is its last paragraph, and of a long one the end: there it says what is next', () => {
    const long = `${'原因很多，先逐一说明。'.repeat(12)}先改，再补一条测试。`;
    expect(saidWith([begins, ...answer(`找到原因了。\n\n${long}\n\n\`\`\`js\nconst a = 1;\n\`\`\``)])).toMatch(/^原因很多.*先改，再补一条测试。$/);
    expect(saidWith([begins, ...answer(`找到原因了。\n\n${long}`)])!.length).toBeLessThanOrEqual(90);
    expect(saidWith([begins, ...answer('It reads the file. Then it runs the tests, e.g. node --test.')])).toBe('It reads the file. Then it runs the tests, e.g. node --test.');
  });

  it('is nothing where the answer with the step said nothing: words of an answer before it are about another', () => {
    expect(saidWith([begins, ...answer('先看合计。'), line({ kind: 'result', call: 'c', ok: true, text: '' }), ...answer()])).toBeUndefined();
    expect(saidWith([begins, ...answer('```sh\nls\n```')])).toBeUndefined();
    expect(saidWith([...answer('the turn before'), begins])).toBeUndefined();
    expect(saidWith(undefined)).toBeUndefined();
  });
});
