/** A new session finds the earlier ones about the same thing: a clear likeness or nothing, told once, in few words. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { writeLine, type Fact } from '@sccode/home/format';
import { openHome, openSearch, sessionFolder, type Home, type Search } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { earlier, topic } from './earlier.ts';
import { foundNews, foundOf, type Earlier } from './found.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
const searches: Search[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const search of searches) await search.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const temp = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sccode-earlier-'));
  made.push(root);
  return root;
};

function wrote(home: Home, project: string, id: string, day: number, turns: readonly (readonly [string, string | readonly string[]])[], more: Partial<Extract<Fact, { kind: 'session' }>> = {}): void {
  const folder = sessionFolder(home, id);
  mkdirSync(folder.files, { recursive: true });
  const at = (n: number): string => new Date(Date.UTC(2026, 10, day, 8, n)).toISOString();
  const facts: Fact[] = [{ kind: 'session', at: at(0), format: 1, id, project, app: 'test', parent: null, from: null, ...more }];
  turns.forEach(([person, agent], k) => {
    const n = k + 1;
    facts.push({ kind: 'turn-start', at: at(n), n, after: k, by: 'person' }, { kind: 'said', at: at(n), who: 'person', text: person }, ...[agent].flat().map((text): Fact => ({ kind: 'said', at: at(n), who: 'agent', text })), { kind: 'turn-end', at: at(n), n, reason: 'done' });
  });
  writeFileSync(folder.records, facts.map(writeLine).join(''));
}

/** What people ask an agent, in two languages, as they ask it: short, with much in common that means nothing. */
const SESSIONS: readonly (readonly [string, readonly (readonly [string, string])[]])[] = [
  ['login', [['登录接口偶尔超时，查一下原因并修好，测试要全过。', '原因是刷新令牌的请求没有设超时，已加 5 秒超时并重试一次。'], ['重试改成两次吧', '已改为重试两次。']]],
  ['paging', [['给商品列表加分页，默认每页 20 条', '已加分页，参数是 page 和 size，上限 100。']]],
  ['memory-leak', [['导出报表的时候内存一直涨，帮我看看', '导出时一次读出全部记录；改为分批读取，每批 500 条，内存平稳。']]],
  ['docs', [['把接口文档补齐，尤其是错误码', '错误码一节补了 14 条。']]],
  ['ci', [['CI 上 Windows 的测试老是失败，本地没问题', '换行符不同：已在 .gitattributes 里固定为 lf。']]],
  ['i18n', [['首页的英文翻译有几处不对，改一下', '改了 6 处。']]],
  ['dark', [['深色模式下表格的边线看不清', '边线颜色改用变量，深色下提高到 14% 不透明。']]],
  ['webhook', [['支付回调的签名校验老是不过', '签名前没有按字段名排序，已修正，加了三条测试。']]],
  ['upgrade', [['Upgrade vitest to version 4 and fix whatever breaks', 'Upgraded to vitest 4; the mock factories needed a default export.']]],
  ['docker', [['The Docker image is 1.8 GB, make it smaller', 'Multi-stage build with a slim base: 240 MB now.']]],
  ['flaky', [['checkout.spec.ts is flaky on CI, find out why', 'It raced the animation; it now waits for the drawer to settle.']]],
  ['rate', [['Add rate limiting to the public API, 100 requests a minute per key', 'Added a sliding window limiter keyed by API key.']]],
  ['migrate', [['Move the billing tables to the new schema without downtime', 'Dual writes behind a flag, then a backfill, then the switch.']]],
  ['port', [['What does refreshTimeoutMs default to?', 'It defaults to 5000 in config/session.ts.']]],
  ['readme', [['看一下这个项目是做什么的', '一个小型的网店后台。']]],
  ['tests', [['跑一下测试，有问题修一下', '全部通过，没有要修的。']]],
  ['refactor', [['Refactor this file, it is too long', 'Split it into three modules.']]],
  ['csv', [['导出的 CSV 用 Excel 打开是乱码', '加了 UTF-8 的 BOM，Excel 能正确识别。']]],
];
const PROJECT = '/work/shop';

describe('clearly about the same thing, or nothing', () => {
  let search: Search;
  const found = (text: string): string[] => earlier(search, text, { project: PROJECT, session: 'new' }).map((one) => one.session);
  beforeAll(async () => {
    const home = openHome(join(temp(), '.sccode'), '');
    SESSIONS.forEach(([id, turns], day) => wrote(home, PROJECT, id, day + 1, turns));
    wrote(home, '/work/other', 'elsewhere', 25, [['登录接口偶尔超时，查一下原因', '是网关的超时。']]);
    wrote(home, PROJECT, 'scout', 26, [['核对登录接口的超时设置', '是五秒。']], { parent: { session: 'login', call: 'c1.1', name: 'scout' } });
    search = openSearch(home, { now: () => new Date('2026-12-23T00:00:00Z') });
    searches.push(search);
    await search.refresh();
  });

  it.each([
    ['登录接口又超时了', 'login'],
    ['昨天的登录超时，线上还是有，再查查', 'login'],
    ['商品列表的分页，每页改成 50 条', 'paging'],
    ['导出报表还是占很多内存', 'memory-leak'],
    ['支付回调偶尔报签名校验失败', 'webhook'],
    ['深色模式里表格边线的颜色再调一下', 'dark'],
    ['导出的 CSV 在 Excel 里还是乱码', 'csv'],
    ['checkout.spec.ts is flaky again', 'flaky'],
    ['The Docker image grew back to 1 GB', 'docker'],
    ['Raise the rate limiting on the public API to 200 requests', 'rate'],
    ['Is the billing schema migration finished? The old billing tables are still there', 'migrate'],
    ['change refreshTimeoutMs to 8000', 'port'],
    [`用户反馈：昨晚八点到九点之间，手机上登录一直转圈，最后提示超时。日志里能看到登录接口等了三十多秒，上游的令牌服务当时很慢。请查一下刷新令牌这一段，看看重试是不是没有生效，再把超时的时间调到合适的值，顺便补一条监控告警。`, 'login'],
  ])('%s → %s', (text, session) => {
    expect(found(text)[0]).toBe(session);
  });

  it.each([
    // What any request says: these alone are about nothing.
    '帮我看一下这个问题',
    '跑一下测试',
    '继续',
    '把这个文件改一下，然后跑测试',
    'Fix this bug please, and run the tests',
    'Refactor the code, it is too long',
    'hello',
    '👍',
    '',
    // One word in common, about something else.
    '登录页的背景图换成新的',
    '列表里的图标大小不一样',
    '给导航栏加一个搜索框',
    '首页加载太慢，优化一下首屏',
    '接口返回的时间格式改成 ISO 8601',
    '把支付方式的图标换掉',
    'Add a Docker healthcheck',
    'The public website needs a new footer',
    'Write a script that renames the images in this folder',
    'Move the logo to the left',
    '导出按钮放到右上角',
    '登录接口的验证码换成滑块',
    '商品列表的图片懒加载',
    'Build the invoice page for the billing section',
  ])('%s → nothing', (text) => {
    expect(found(text)).toEqual([]);
  });

  it('another project’s sessions, members’ work and this session itself are not among them; at most three, one place each', async () => {
    expect(found('登录接口偶尔超时，查一下原因')).toEqual(['login']);
    expect(earlier(search, '登录接口又超时了', { project: PROJECT, session: 'login' })).toEqual([]);
    const home = openHome(join(temp(), '.sccode'), '');
    for (let n = 1; n <= 6; n += 1) wrote(home, PROJECT, `s${String(n)}`, n, [['登录接口超时', '看过了。'], ['登录接口超时，再看', '再看过了。']]);
    const many = openSearch(home, { now: () => new Date('2026-12-23T00:00:00Z') });
    searches.push(many);
    await many.refresh();
    const hits = earlier(many, '登录接口超时', { project: PROJECT, session: 'new' });
    // As alike as each other: the latest.
    expect(hits.map((one) => one.session)).toEqual(['s6', 's5', 's4']);
  });

  it('what a request is about: its words but for those any request has', () => {
    expect(topic('帮我看一下登录接口为什么会超时，谢谢')).toEqual(['登录', '录接', '接口', '超时']);
    expect(topic('Please fix the flaky checkout.spec.ts on CI')).toEqual(['flaky', 'checkout', 'spec']);
    expect(topic('把 refreshTimeoutMs 改成 8000')).toEqual(['refreshtimeoutms']);
    // What is asked about it is not what it is about.
    expect(topic('购物车会留多长时间')).toEqual(['购物', '物车']);
    // A joining character that is part of a word stays in it.
    expect(topic('请求的响应里没有会话内容')).toEqual(['请求', '响应', '会话', '话内', '内容']);
  });
});

describe('told to the model', () => {
  it('a few hundred characters at most, read back as it was written', () => {
    const one = { session: '20261220T080000Z-1a2b', turn: 3, day: '2026-12-20', who: 'person' as const, text: `登录接口偶尔超时，${'查一下原因并修好，'.repeat(30)}` };
    const text = foundNews([one, { ...one, session: '20261219T080000Z-1a2b', who: 'agent', text: 'Fixed: a · b' }, { ...one, session: '20261218T080000Z-ffff' }]);
    expect(text.length).toBeLessThanOrEqual(600);
    const back = foundOf(text)!;
    expect(back.map(({ session, turn, day, who }) => ({ session, turn, day, who }))).toEqual([
      { session: '20261220T080000Z-1a2b', turn: 3, day: '2026-12-20', who: 'person' },
      { session: '20261219T080000Z-1a2b', turn: 3, day: '2026-12-20', who: 'agent' },
      { session: '20261218T080000Z-ffff', turn: 3, day: '2026-12-20', who: 'person' },
    ]);
    expect(back[0]!.text).toMatch(/^登录接口偶尔超时，.*…$/);
    expect(back[1]!.text).toBe('Fixed: a · b');
    expect(foundOf('Working memory: about 62% in use')).toBeUndefined();
  });
});

/** One session of several turns, each with what the agent said as it went and at its end: the words asked about are in three of them. */
const LEDGER: readonly (readonly [string, readonly string[]])[] = [
  ['本月合计把退款也算进去了，改一下', ['先看合计是怎么算的。', '改好了：退款不再计入「本月合计」，补了一条测试。']],
  ['记一笔的时候金额要能写小数', ['金额现在最多两位小数。']],
  ['加一个「导出 CSV」按钮，Excel 打开中文不能乱码', ['先看页面上哪里放得下。']],
  ['不要按钮了，页面上放成一个链接就行', ['换成链接，再看一遍页面。', '「导出 CSV」做好了，是「本月合计」旁边的一个链接，文件开头带 BOM，Excel 打开中文正常。']],
  ['提交一下', ['提交好了。']],
  ['加一个每月预算，超了要标红', ['页面三种情况都对。收掉临时的服务、页面和文件，最后再跑一遍测试。', '每月预算做好了，超了的月份标红。还没有提交，和导出 CSV 放在一起共 7 个文件。']],
];

describe('where in the session', () => {
  const world = async (turns: readonly (readonly [string, readonly string[]])[]): Promise<Search> => {
    const home = openHome(join(temp(), '.sccode'), '');
    wrote(home, PROJECT, 'ledger', 1, turns);
    const search = openSearch(home, { now: () => new Date('2026-12-23T00:00:00Z') });
    searches.push(search);
    await search.refresh();
    return search;
  };
  const at = { project: PROJECT, session: 'new' };

  it('the turn nearest to what was asked, and the words there that say so: not a later one that only names it beside', async () => {
    const search = await world(LEDGER);
    expect(earlier(search, '上次导出那个最后是怎么做的', at)).toEqual([{ session: 'ledger', turn: 3, day: '2026-11-01', who: 'person', text: '加一个「导出 CSV」按钮，Excel 打开中文不能乱码' }]);
    // What only the agent said: where it said it, in the words that hold the most of it.
    expect(earlier(search, '本月合计旁边的链接点了没反应', at)).toMatchObject([{ turn: 4, who: 'agent', text: expect.stringContaining('「本月合计」旁边的一个链接') as string }]);
    expect(earlier(search, '每月预算标红的颜色太深', at)).toMatchObject([{ turn: 6, who: 'person', text: '加一个每月预算，超了要标红' }]);
  });

  it('asked about in turns as alike as each other: the last of them', async () => {
    const search = await world([['登录接口超时', ['看过了。']], ['先不管它', ['好。']], ['登录接口超时，再看', ['重试改成两次。']]]);
    expect(earlier(search, '登录接口超时', at)).toMatchObject([{ turn: 3, who: 'person' }]);
  });

  it('only scattered over what was said in a turn, no words of it hold the subject: the session itself, by the person’s own words', async () => {
    const search = await world([['看看页面', ['好。']], ['整理一下', ['先看报表。', '再看导出。', '然后是权限。', '缓存也清了。']]]);
    expect(earlier(search, '报表导出权限缓存', at)).toEqual([{ session: 'ledger', turn: 1, day: '2026-11-01', who: 'person', text: '看看页面 / 整理一下' }]);
  });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const done = (text = 'Done.'): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' });
function start(home: Home, project: string, answers: Answer[], more: { from?: { session: string; turn: number }; search?: Search; meant?: NonNullable<SessionSetup['meant']> } = {}) {
  const requests: Request[] = [];
  const model: Model = {
    async ask(request) {
      requests.push(request);
      return answers.shift() ?? done();
    },
  };
  const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', ...more });
  open.push(session);
  return { session, requests };
}
/** The index as it stands with every record read, so that no test waits for a thread; `reading`: read only once that is done. */
async function read(home: Home, reading?: Promise<void>): Promise<Search> {
  const search = openSearch(home);
  searches.push(search);
  let done = reading === undefined;
  if (done) await search.refresh();
  return {
    ...search,
    refresh: async () => {
      if (done) return;
      await reading;
      await search.refresh();
      done = true;
    },
  };
}
const appWords = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' ? [line.text ?? ''] : []));

describe('in a session', () => {
  it('its first words find them: told after the words, before the first question, once; the head of the request stays', async () => {
    const root = temp();
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = real(root);
    const first = start(home, project, [done('刷新令牌没有设超时，已加。')]);
    await first.session.send('登录接口偶尔超时，查一下原因');
    const next = start(home, project, [done(), done()], { search: await read(home) });
    await next.session.send('登录接口又超时了');
    const told = appWords(next.session);
    expect(told).toHaveLength(1);
    expect(foundOf(told[0]!)).toMatchObject([{ session: first.session.id, turn: 1, who: 'person', text: '登录接口偶尔超时，查一下原因' }]);
    const asked = next.requests[0]!.messages;
    expect(asked.map((message) => (message.role === 'user' ? message.who : message.role))).toEqual(['person', 'app']);
    // Never again in it, however alike the next words are; the system text is the one the turn before had.
    await next.session.send('登录接口偶尔超时，查一下原因');
    expect(appWords(next.session)).toHaveLength(1);
    expect(next.requests[1]!.system).toBe(next.requests[0]!.system);
    expect(next.requests[1]!.messages.slice(0, 2)).toEqual(asked);
  });

  it('nothing alike: not a word; a fork, which carries its conversation, does not look', async () => {
    const root = temp();
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = real(root);
    const first = start(home, project, [done()]);
    await first.session.send('登录接口偶尔超时，查一下原因');
    const search = await read(home);
    const other = start(home, project, [done()], { search });
    await other.session.send('给导航栏加一个搜索框');
    expect(appWords(other.session)).toEqual([]);
    const fork = start(home, project, [done()], { from: { session: first.session.id, turn: 1 }, search });
    await fork.session.send('登录接口又超时了');
    expect(appWords(fork.session)).toEqual([]);
  });

  it('what a model finds is told before the question after it came, without the first one waiting; what is told once is not told again', async () => {
    const root = temp();
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = real(root);
    const first = start(home, project, [done()]);
    await first.session.send('登录接口偶尔超时，查一下原因');
    const search = await read(home);
    const asked: string[] = [];
    let answer = (_: Earlier[]): void => {};
    const meant: NonNullable<SessionSetup['meant']> = (_search, text, where) => {
      asked.push(`${text} ${where.project[0] === project ? 'here' : 'elsewhere'}`);
      return new Promise((done) => (answer = done));
    };
    const one = (session: string): Earlier => ({ session, turn: 1, day: '2026-12-01', who: 'person', text: `about ${session}` });
    const next = start(home, project, [done(), done(), done()], { search, meant });
    await next.session.send('登录接口又超时了');
    expect(asked).toEqual(['登录接口又超时了 here']);
    // Its words found one before the first question; the model names that one too, and another.
    expect(appWords(next.session).map((text) => foundOf(text)?.map((it) => it.session))).toEqual([[first.session.id]]);
    answer([one('newer'), one(first.session.id)]);
    await new Promise((done) => setImmediate(done));
    await next.session.send('是刷新令牌那里吗');
    await next.session.send('改好它');
    expect(appWords(next.session).map((text) => foundOf(text)?.map((it) => it.session))).toEqual([[first.session.id], ['newer']]);
    expect(asked).toHaveLength(1);
    // A session closed before the model answered: it is told to stop, and nothing is left behind.
    let stopped = false;
    const gone = start(home, project, [done()], { search, meant: (_search, _text, _where, signal) => new Promise((_, fail) => signal.addEventListener('abort', () => ((stopped = true), fail(new Error('stopped'))))) });
    await gone.session.send('登录接口又超时了');
    await gone.session.close();
    expect(stopped).toBe(true);
  });

  it('records read only after the first question: told before the next one, once, and never for words since undone', async () => {
    const root = temp();
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = real(root);
    const first = start(home, project, [done()]);
    await first.session.send('登录接口偶尔超时，查一下原因');
    let go = (): void => {};
    const search = await read(home, new Promise<void>((done) => (go = done)));
    const next = start(home, project, [done('先看代码。'), done(), done()], { search });
    const undone = start(home, project, [done(), done()], { search });
    await Promise.all([next.session.send('登录接口又超时了'), undone.session.send('登录接口又超时了')]);
    expect(appWords(next.session)).toEqual([]);
    await undone.session.undo(0);
    go();
    await search.refresh();
    // What waits for the reading goes on after it.
    await new Promise((done) => setImmediate(done));
    await undone.session.send('给导航栏加一个搜索框');
    expect(appWords(undone.session)).toEqual([]);
    await next.session.send('是刷新令牌那里吗');
    await next.session.send('改好它');
    const told = appWords(next.session);
    expect(told).toHaveLength(1);
    expect(foundOf(told[0]!)).toMatchObject([{ session: first.session.id, turn: 1 }]);
    expect(next.requests[1]!.messages.map((message) => (message.role === 'user' ? message.who : message.role))).toEqual(['person', 'assistant', 'person', 'app']);
  });
});
