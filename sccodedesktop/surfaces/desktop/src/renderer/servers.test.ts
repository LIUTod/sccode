/** What the window makes of the person's servers: how one stands in a word and a colour, and which of a session's commands run there. */

import { describe, expect, it } from 'vitest';

import type { ServerView } from './servers.ts';
import { answers, attach, eachAlone, type Asked } from './storekit.ts';

eachAlone();
/** The window as it opens, with a service that has these servers; what is asked of it. */
async function opened(list: readonly ServerView[] = [], said: Readonly<Record<string, object>> = {}) {
  Object.assign(window, { sccode: { platform: 'linux', prefs: { language: 'zh' }, about: { person: '/home/me' }, call: async () => undefined, on: () => () => undefined } });
  const all = { ...(await import('./prefs.ts')), ...(await import('./servers.ts')), ...(await import('./onserver.ts')), ...(await import('./serverwords.ts')) };
  const port = attach();
  const asked: Asked[] = [];
  const serve = (): Promise<void> => answers(port, { held: (request) => (asked.push(request), false), said: { servers: { servers: list }, ...said } });
  await serve();
  all.servers.set({ list });
  return { ...all, port, asked, serve };
}

const SINCE = new Date(Date.now() - 125_000).toISOString();
const view = (more: Partial<ServerView> = {}): ServerView => ({
  name: 'web-1', address: 'deploy@192.0.2.10', system: 'Ubuntu 24.04', cores: 4, state: 'ok', looks: false, projects: [], services: [], others: 0, notes: [],
  readings: [{ id: 'cpu', of: 0.42, line: 0.9, past: [] }, { id: 'memory', of: 0.61, line: 0.9, used: 9.8e9, all: 16e9, past: [] }, { id: 'disk', of: 0.58, line: 0.85, past: [] }],
  ...more,
});
const over = (more: Partial<ServerView> = {}): ServerView => view({ state: 'over', trouble: { what: 'memory', since: SINCE, most: { name: 'shop-worker', of: 9.8e9 } }, readings: view().readings.map((one) => (one.id === 'memory' ? { ...one, of: 0.93 } : one)), ...more });
const shell = (id: string, command: string) => ({ id, tool: 'shell', args: { command }, began: SINCE });

describe('the servers in the window', () => {
  it('one look: what waits for the person first, then what sccode does there, then how it is', async () => {
    const { calling, lookOf, needing, needs, overIn } = await opened();
    const asks = { kind: 'password', text: '' } as const;
    expect([view(), over(), view({ state: 'away' }), view({ state: 'comes' }), view({ state: 'off' })].map((one) => lookOf(one))).toEqual(['ok', 'wait', 'bad', 'live', 'off']);
    expect(lookOf(over(), 'live')).toBe('live');
    expect(lookOf(over({ asks }), 'live')).toBe('wait');
    expect([view(), view({ state: 'comes' }), over(), view({ state: 'away' }), view({ asks })].map(needs)).toEqual([false, false, true, true, true]);
    // One they want to hear no more of still needs them, and calls for them no more.
    expect(needing([view(), over(), over({ quiet: true })])).toBe(2);
    expect(calling([view(), over(), over({ quiet: true })])).toBe(1);
    expect(overIn(over())?.id).toBe('memory');
    expect(overIn(view())).toBeUndefined();
  });

  it('that all of them are well is said where each was read; not of one that is on its way in, paused, or cannot be read', async () => {
    const { needing, togetherWords } = await opened();
    const said = (...list: ServerView[]): string => togetherWords(list, needing(list));
    expect([said(), said(view(), view({ name: 'db' })), said(view(), over())]).toEqual(['暂无服务器', '2 台服务器 · 全部正常', '2 台服务器 · 1 台需要处理']);
    expect([said(view({ state: 'comes' })), said(view(), view({ state: 'off' })), said(view({ unread: 'rights' }))]).toEqual(['1 台服务器', '2 台服务器', '1 台服务器']);
  });

  it('a command that runs on a server is told as that server and the command there', async () => {
    const { askedThere, onServer, servers, sshOf, stepLine } = await opened();
    servers.set({ list: [view(), view({ name: 'db' })] });
    expect(onServer("ssh web-1 'systemctl status nginx'")).toEqual({ server: 'web-1', command: 'systemctl status nginx' });
    expect(onServer('ssh web-1 df -h')).toEqual({ server: 'web-1', command: 'df -h' });
    for (const command of ['ssh elsewhere uptime', 'echo ssh web-1 uptime', 'ls', 'ssh web-1 uptime && rm -rf data']) expect(onServer(command), command).toBeUndefined();
    expect(sshOf("ssh -p 22 web-1 'uptime'")).toBeDefined();
    // In a line of words it is where it runs, not the program that takes it there.
    expect(stepLine({ verb: '运行', object: "ssh web-1 'free -m'" })).toBe('在 web-1 上运行 free -m');
    expect(stepLine({ verb: '运行', object: 'ssh elsewhere uptime' })).toBe('运行 ssh elsewhere uptime');
    expect(stepLine({ verb: '思考', object: '' })).toBe('思考');
    expect(askedThere("reaches beyond this computer: ssh web-1 'sudo reboot'")).toEqual({ server: 'web-1', command: 'sudo reboot', joins: false });
    expect(askedThere("use a server this session is not joined to (db): ssh db 'df -h'")).toEqual({ server: 'db', command: 'df -h', joins: true });
    // Two at once, or in a line of several commands: the whole line stands.
    expect(askedThere('use a server this session is not joined to (web-1, db): ssh web-1 uptime; ssh db uptime')).toEqual({ server: 'web-1、db', command: 'ssh web-1 uptime; ssh db uptime', joins: true });
    expect(askedThere('write: /p/a.ts')).toBeUndefined();
    expect(askedThere('reaches beyond this computer: git push')).toBeUndefined();
  });

  it('what keeps a session from working on the server its project lies on', async () => {
    const { keptBy } = await opened();
    expect(keptBy(view())).toBeUndefined();
    expect(keptBy(over())).toBeUndefined();
    expect(keptBy(view({ state: 'off' }))).toBeUndefined();
    expect(keptBy(view({ state: 'away', why: 'timeout', since: SINCE }))).toEqual({ words: '连接超时', look: 'bad' });
    expect(keptBy(view({ state: 'comes', asks: { kind: 'password', text: "deploy@web-1's password:" } }))).toEqual({ words: '需要密码', look: 'wait' });
  });

  it('which servers the sessions are at work on now', async () => {
    const { atWork, servers, workIn } = await opened();
    servers.set({ list: [view(), view({ name: 'db' })] });
    const doing = { lately: [{ ...shell('s0', 'ssh db uptime'), ok: true, ms: 40 }, shell('s1', "ssh web-1 'free -m'")], servers: ['web-1', 'db'] } as never;
    // One that is over there is not at work any more.
    expect([...workIn(doing)].map(([server, { args }]) => [server, args['command']])).toEqual([['web-1', 'free -m']]);
    expect([...atWork({ s: doing })]).toEqual(['web-1']);
    expect([...workIn(undefined).keys()]).toEqual([]);
  });

  it('the row, the title and what the agent is told say the same thing', async () => {
    const { setPrefs, aboutOf, askedToLook, lineOf, troubleTitle, troubleWords } = await opened();
    expect(lineOf(view())).toBe('CPU 42% · 内存 61%');
    expect(lineOf(over())).toBe('内存 93%');
    expect(lineOf(view(), true)).toBe('会话正在使用');
    // With nothing to say of it, the address it is known by; one that is named by it says how it is.
    expect(lineOf(view({ ip: '203.0.113.12' }))).toBe('203.0.113.12');
    expect(lineOf(over({ ip: '203.0.113.12' }))).toBe('内存 93%');
    expect(lineOf(view({ name: '203.0.113.12', ip: '203.0.113.12' }))).toBe('CPU 42% · 内存 61%');
    expect(lineOf(view({ state: 'away', why: 'timeout', since: SINCE }))).toBe('连接超时 · 2 分钟');
    expect(lineOf(view({ asks: { kind: 'print', text: '' } }))).toBe('待确认指纹');
    expect(troubleTitle(over())).toBe('内存 93%，已持续 2 分钟');
    expect(troubleWords(over())).toBe('阈值 90%。占用最多：shop-worker，9.1 GB。');
    expect(askedToLook(over())).toBe('服务器 web-1（deploy@192.0.2.10，Ubuntu 24.04）：内存 93%，已持续 2 分钟。阈值 90%。占用最多：shop-worker，9.1 GB。查明原因。需要更改服务器时，先说明原因和处理方法。');
    expect(askedToLook(view({ state: 'away', why: 'refused', since: SINCE }))).toContain('：连接被拒绝，已持续 2 分钟。查明原因。');
    // Under its line again, and not well yet.
    const falls = over({ trouble: { what: 'memory', since: SINCE, under: new Date(Date.now() - 65_000).toISOString(), most: { name: 'shop-worker', of: 9.8e9 } }, readings: view().readings });
    expect(lineOf(falls)).toBe('内存 61%');
    expect(troubleTitle(falls)).toBe('内存超过 90%，1 分钟前回落');
    expect(askedToLook(falls)).toContain('：内存超过 90%，1 分钟前回落。阈值 90%。占用最多：shop-worker，9.1 GB。查明原因。');
    const failed = view({ state: 'over', trouble: { what: 'service', name: 'nginx', of: 'service', since: SINCE } });
    expect(troubleTitle(failed)).toBe('服务 nginx 异常，已持续 2 分钟');
    expect(aboutOf(view().readings[1]!, 4)).toBe('9.1 / 14.9 GB');
    expect(aboutOf(view().readings[0]!, 4)).toBe('4 核');
    setPrefs({ language: 'en' });
    expect(lineOf(view())).toBe('CPU 42% · Mem 61%');
    for (const one of [over(), falls]) expect(askedToLook(one)).not.toMatch(/[\u4e00-\u9fff]|\.\.| \./);
  });

  it('every reason, note and piece of news has words, in both languages', async () => {
    const { setPrefs, noteWords, newsWords, serviceWords, shortWhy, whyWords } = await opened();
    const whys = ['ssh', 'key', 'offline', 'name', 'route', 'timeout', 'refused', 'closed', 'changed', 'declined', 'denied', 'lost', 'silent', 'other', undefined] as const;
    const at = SINCE;
    const notes = [
      { at, kind: 'added' }, { at, kind: 'over', what: 'disk', line: 0.85 }, { at, kind: 'back', what: 'cpu', line: 0.9, ms: 60_000 }, { at, kind: 'failed', name: 'nginx', of: 'service' }, { at, kind: 'well', name: 'api', of: 'container' },
      { at, kind: 'away', why: 'timeout' }, { at, kind: 'again', ms: 60_000 }, { at, kind: 'unwatched', ms: 3_600_000 }, { at, kind: 'unwatched', ms: 3_600_000, paused: true }, { at, kind: 'patrol', needs: 0 }, { at, kind: 'patrol', needs: 2 }, { at, kind: 'check', session: 's' },
    ] as never[];
    expect(noteWords(notes[8]!).words).toBe('监测暂停了 1 小时');
    for (const language of ['zh', 'en'] as const) {
      setPrefs({ language });
      for (const why of whys) for (const words of [shortWhy(why), whyWords(why, 'web-1.example')]) expect(words, String(why)).toMatch(language === 'zh' ? /[\u4e00-\u9fff]/ : /^[^\u4e00-\u9fff]{4,}$/);
      for (const note of notes) expect(noteWords(note).words, JSON.stringify(note)).toMatch(language === 'zh' ? /[\u4e00-\u9fff]/ : /^[^\u4e00-\u9fff]{4,}$/);
      for (const news of [notes[1], notes[3], notes[5]]) expect(newsWords(news as never).length).toBeGreaterThan(3);
      for (const is of ['ok', 'wait', 'bad'] as const) expect(serviceWords({ name: 'nginx', kind: 'service', is, again: 2 }).look).toBe(is === 'ok' ? 'ok' : is);
    }
  });

  it('what it is reached by, whose work it is, and where a new session about it begins', async () => {
    const { projectFor, projectNames, reachedAt } = await opened();
    expect(reachedAt(view({ address: 'deploy@web-1.example', ip: '203.0.113.12' }))).toBe('203.0.113.12 · deploy@web-1.example');
    expect(reachedAt(view({ ip: '192.0.2.10' }))).toBe('deploy@192.0.2.10');
    expect(reachedAt(view())).toBe('deploy@192.0.2.10');
    expect(projectNames(view({ projects: ['/p/shop', '/p/api'] }))).toBe('shop、api');
    expect(projectNames(view())).toBe('');
    const its = view({ projects: ['/p/shop', '/p/api'] });
    expect([projectFor(its, '/p/api'), projectFor(its, '/p/notes'), projectFor(its, undefined), projectFor(view(), '/p/notes'), projectFor(view(), undefined)]).toEqual(['/p/api', '/p/shop', '/p/shop', '/p/notes', undefined]);
  });

  it('an address that is not taken says why, and nothing at the top', async () => {
    const { serverActions, asked, serve } = await opened([view()], { 'server-change': { serverNot: 'there' } });
    const { getState } = await import('./store.ts');
    const why = serverActions.move('web-1', 'db.example');
    await serve();
    expect(await why).toBe('此服务器已添加');
    expect(asked.at(-1)).toMatchObject({ kind: 'server-change', server: 'web-1', patch: { to: 'db.example' } });
    expect(asked.at(-1)).not.toHaveProperty('patch.key');
    expect(getState().message).toBeUndefined();
    // Its key is changed only where the person did.
    for (const key of ['/keys/web.pem', null]) {
      const moved = serverActions.move('web-1', 'web-1.example', key);
      await serve();
      await moved;
      expect(asked.at(-1)).toMatchObject({ patch: { to: 'web-1.example', key } });
    }
  });

  it('a key file others may read is named, with what puts it right; one that is not there is said', async () => {
    const { whyWords, notAddedWords, triesAgain } = await opened();
    const said = 'Load key "/keys/my web.pem": bad permissions\nubuntu@web: Permission denied (publickey).';
    expect(whyWords('key', 'ubuntu@web', said)).toContain('chmod 600 "/keys/my web.pem"');
    expect(triesAgain('key')).toBe(false);
    expect(notAddedWords('key')).toContain('未找到密钥文件');
  });

  it('the way in: done up to where it stands, the one that waits or broke, the rest still to come', async () => {
    const { linksOf } = await opened();
    const is = (more: object): (string | undefined)[] => linesFor(more);
    const linesFor = (more: object): string[] => linksOf(more).map((link) => link.is);
    expect(is({ step: 'login' })).toEqual(['ok', 'ok', 'now', 'rest']);
    expect(is({ step: 'print', asks: { kind: 'print', text: '' } })).toEqual(['ok', 'wait', 'rest', 'rest']);
    expect(is({ step: 'net', why: 'timeout' })).toEqual(['bad', 'rest', 'rest', 'rest']);
  });

  it('one added in the window is shown once it is one of them; what was typed that is no address says so', async () => {
    const { servers, serverActions, port, asked, serve } = await opened([], { 'server-add': { serverNot: 'address' } });
    servers.set({ adding: true });
    const wrong = serverActions.add('no address');
    await serve();
    await wrong;
    expect(servers.get().notAdded).toContain('用户@地址');
    const coming = { name: 'web-1', address: 'deploy@192.0.2.10', step: 'login' } as const;
    port.give({ notice: 'servers', changed: [], names: [], coming });
    expect(servers.get()).toMatchObject({ coming, adding: true, open: undefined });
    port.give({ notice: 'servers', changed: [view()], names: ['web-1'] });
    expect(servers.get()).toMatchObject({ coming: undefined, adding: false, open: 'web-1', list: [{ name: 'web-1' }] });
    // Only those that changed are told: the others stay as they are, in the order they were added.
    port.give({ notice: 'servers', changed: [view({ name: 'db' })], names: ['web-1', 'db'] });
    port.give({ notice: 'servers', changed: [over()], names: ['web-1', 'db'] });
    expect(servers.get().list.map(({ name, state }) => [name, state])).toEqual([['web-1', 'over'], ['db', 'ok']]);
    port.give({ notice: 'servers', changed: [], names: ['db'] });
    expect(servers.get()).toMatchObject({ open: undefined, list: [{ name: 'db' }] });
    expect(asked.some(({ kind }) => kind === 'server-add')).toBe(true);
  });

  it("a host of the person's own settings is out of the list at one press, and the message at the top puts it back", async () => {
    const old = { name: 'old', to: 'root@192.0.2.9' };
    const { servers, serverActions, asked, port } = await opened();
    const { getState } = await import('./store.ts');
    servers.set({ known: [old] });
    const out = serverActions.unlist('old');
    await answers(port, { held: (request) => (asked.push(request), false), said: { 'server-known': { known: [] } } });
    await out;
    expect(servers.get().known).toEqual([]);
    const { message } = getState();
    expect(message).toMatchObject({ text: '已移除 old', ok: true, act: { label: '撤销' } });
    message!.act!.run();
    await answers(port, { held: (request) => (asked.push(request), false), said: { 'server-known': { known: [old] } } });
    expect(servers.get().known).toEqual([old]);
    expect(asked.filter(({ kind }) => kind === 'server-known')).toMatchObject([{ out: 'old' }, { back: 'old' }]);
  });

  it('what is asked on the way to one names the machine that asks, where it is another', async () => {
    const { serverSays } = await opened();
    const says = (kind: 'print' | 'password' | 'phrase', text: string, more: { readonly again?: true } = {}) => serverSays({ kind, text, ...more }, 'root@db.example:2222');
    expect(says('password', "root@db.example's password:")).toBe('登录此服务器需要密码');
    expect(says('password', '(root@db.example) Password:')).toBe('登录此服务器需要密码');
    expect(says('password', 'Password:')).toBe('登录此服务器需要密码');
    expect(says('password', "ops@gate.example's password:")).toBe('登录 gate.example 需要密码');
    expect(says('password', '(ops@gate.example) Password:')).toBe('登录 gate.example 需要密码');
    expect(says('password', "ops@gate.example's password:", { again: true })).toBe('gate.example：上次输入的内容未被接受');
    expect(says('phrase', "Enter passphrase for key '/home/ann/.ssh/id':")).toBe('登录此服务器需要密钥口令');
    expect(says('print', "The authenticity of host '[db.example]:2222 ([192.0.2.7]:2222)' can't be established.")).toBe('首次连接此服务器，需要确认指纹');
    expect(says('print', "The authenticity of host 'gate.example (192.0.2.1)' can't be established.")).toBe('首次连接 gate.example，需要确认指纹');
  });
});
