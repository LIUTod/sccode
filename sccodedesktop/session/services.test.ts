/** Outside services in a session: reached from code; a project's own only once the person said yes to what it names. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { check, type Line } from '@sccode/home/format';
import { changeService, openHome, readRecord, readSignIn, sessionFolder, writeSignIn } from '@sccode/home/store';
import { signIn, type Action, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { serve } from '../hands/oauth-server.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { posixShell, until } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const FAKE = fileURLToPath(new URL('../hands/mcp-server.mjs', import.meta.url));
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

function setup(commands: readonly (string | { readonly python: string } | { readonly member: string })[], more: Partial<SessionSetup> = {}, answers: (question: { action: Action; why: string }) => boolean | undefined = () => true) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-services-')));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = join(root, 'project');
  mkdirSync(project);
  const requests: Request[] = [];
  const steps = commands.map((one) => (typeof one === 'string' ? { tool: 'shell', args: { command: one } } : 'python' in one ? { tool: 'python', args: { code: one.python } } : { tool: 'member', args: { task: one.member } }));
  const model: Model = {
    async ask(request) {
      requests.push(request);
      const next = steps.shift();
      return next === undefined ? said('Done.') : said('', [next]);
    },
  };
  const asked: { action: Action; why: string }[] = [];
  const begin = (again: Partial<SessionSetup> = {}): Session => {
    const session = openSession({
      home,
      project,
      model,
      confinement: notShutIn,
      snapshots: false,
      shell: posixShell,
      env: { ...process.env, TRACKER_KEY: 'k-123' },
      timeZone: 'UTC',
      ask: async (question) => (asked.push(question), answers(question)),
      ...more,
      ...again,
    });
    open.push(session);
    return session;
  };
  const connect = (name: string, env: Readonly<Record<string, string>> = {}): void => changeService(home, name, { command: process.execPath, args: [FAKE], env: { FAKE_NOTES: root, ...env } });
  return { root, home, project, requests, asked, begin, connect, tell: (...next: readonly string[]) => steps.push(...next.map((command) => ({ tool: 'shell', args: { command } }))) };
}
const results = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'result' && line.call.split('.').length === 2 ? [line.text ?? ''] : []));
const nested = (session: Session): Line[] => session.lines().filter((line) => line.kind === 'call' && line.parent !== undefined);

// Real processes and commands, several to a test.
vi.setConfig({ testTimeout: atLeast(30_000) });

describe('a service the person connected', () => {
  it('is reached from code: listed with its arguments, called, recorded, its data there for a script', async () => {
    const { begin, connect, requests } = setup([
      'sccode list mcp.tracker | head -3',
      `sccode call mcp.tracker.list_issues '{"state":"open"}'`,
      `sccode call mcp.tracker.list_issues --json | "${process.execPath}" -e 'let t="";process.stdin.on("data",(d)=>t+=d).on("end",()=>console.log(JSON.parse(t).data.map((one)=>one.title).join(", ")))'`,
      'sccode list mcp.tracker.create_issue',
    ]);
    connect('tracker', { FAKE_TOOLS: 'few' });
    const session = begin();
    await session.send('What is open?');
    expect(requests[0]!.system).toContain("mcp.<service>.<tool>: the tools of the outside services connected (tracker)");
    const [listed, called, data, one] = results(session);
    expect(listed).toMatch(/^mcp\.tracker\.list_issues \{state\?, limit\?\}: 列出议题\nmcp\.tracker\.get_issue /);
    expect(called).toMatch(/^Text from the outside service tracker .*\n\[\w+\]\n\[\{"id":12,"title":"登录超时"/);
    expect(data).toBe('登录超时, Export fails');
    expect(one).toBe(`sccode call mcp.tracker.create_issue '{"title": …}'\n    新建议题 (may change things beyond this computer: needs the person's yes)\n    title: string\n    labels (optional): list of string`);
    expect(nested(session).map((line) => (line.kind === 'call' ? line.tool : ''))).toEqual(['mcp.tracker.list_issues', 'mcp.tracker.list_issues']);
    // What code is given besides is not the record's.
    expect(session.lines().filter((line) => line.kind === 'result').some((line) => 'data' in line)).toBe(false);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('how it is used, in its own words, whole and marked as its words, comes with the list of its tools, and not with one of them', async () => {
    const { begin, connect, requests } = setup(['sccode list mcp.tracker', 'sccode list mcp.tracker.get_issue', 'sccode list']);
    connect('tracker', { FAKE_TOOLS: 'few', FAKE_SAYS: 'Ask list_issues first. Then get_issue.\nNever guess an id.' });
    const session = begin();
    await session.send('What is open?');
    const [its, one, all] = results(session);
    expect(its).toMatch(/^mcp\.tracker\.\*: how it is used, as it says itself\. Text from the outside service tracker .*\n\[\w+\]\nAsk list_issues first\. Then get_issue\.\nNever guess an id\.\n\[\/\w+\]\nmcp\.tracker\.list_issues /);
    expect(one).not.toContain('Never guess');
    expect(all).toContain('mcp.tracker.get_issue');
    expect(all).not.toContain('Never guess');
    expect(requests[0]!.system).not.toContain('Never guess');
  });

  it('from Python too', async () => {
    const { begin, connect } = setup([{ python: "print([one['id'] for one in sccode.call('mcp.tracker.list_issues')['data']])" }]);
    connect('tracker', { FAKE_TOOLS: 'few' });
    const session = begin();
    await session.send('Count.');
    expect(results(session)[0]).toContain('[12, 15]');
  });

  it('a long answer reaches the script whole; the record holds its beginning and end, and where the rest is', async () => {
    const { begin, connect } = setup(['sccode call mcp.big.wide | wc -m']);
    connect('big');
    const session = begin();
    await session.send('Read it.');
    expect(Number(results(session)[0]!.trim())).toBeGreaterThan(240_000);
    const kept = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1.1');
    expect(kept?.kind === 'result' ? kept.text!.length : 0).toBeLessThan(22_000);
    expect(kept).toMatchObject({ file: expect.stringMatching(/^files\/[0-9a-f]{64}\.txt$/) as unknown });
    expect(readFileSync(join(session.folder.dir, kept?.kind === 'result' ? kept.file! : ''), 'utf8')).toContain('中文'.repeat(120_000));
  });

  it('one that is slow holds nothing else back; one that is not there is said, with why', async () => {
    const { begin, connect } = setup(['sccode list | grep -A1 mcp', 'sccode call web.fetch \'{"url":"nonsense"}\'', 'sccode call mcp.broken.x', 'sccode call mcp.nowhere.x', 'sccode call mcp.good.nothing']);
    connect('broken', { FAKE_BROKEN: 'Error: no key' });
    connect('good', { FAKE_TOOLS: 'few' });
    connect('slow', { FAKE_DELAY: '30000' });
    const session = begin({ serviceWaitMs: 1_500 });
    const began = Date.now();
    await session.send('Look.');
    expect(Date.now() - began).toBeLessThan(15_000);
    const [listed, other, broken, nowhere, nothing] = results(session);
    expect(listed).toContain('mcp.good.list_issues');
    expect(listed).toMatch(/mcp\.slow\.\*: slow is still starting \(\d+ s so far\)/);
    expect(listed).toContain('mcp.broken.*: not there: broken ended: exit code 1 (Error: no key)');
    expect(other).not.toContain('slow');
    expect(broken).toContain('broken ended: exit code 1 (Error: no key)');
    expect(nowhere).toContain('there is no outside service nowhere; there is: broken, good, slow');
    expect(nothing).toContain('good has no tool nothing; it has: list_issues, get_issue, create_issue');
  });

  it('changed while the session is open: turned off it is gone, changed it is begun anew, without a new session', async () => {
    const { begin, connect, home, tell } = setup(['sccode call mcp.tracker.get_issue \'{"id":12}\'']);
    connect('tracker', { FAKE_TOOLS: 'few' });
    const session = begin();
    await session.send('One.');
    changeService(home, 'tracker', { off: true });
    tell('sccode call mcp.tracker.get_issue \'{"id":12}\'');
    await session.send('Two.');
    connect('tracker', {});
    tell('sccode call mcp.tracker.look \'{"q":"x"}\'');
    await session.send('Three.');
    const [first, second, third] = results(session);
    expect(first).toContain('登录超时');
    expect(second).toContain('there is no outside service tracker');
    expect(third).toContain('saw x');
  });
});

describe('a service whose settings are changed while a session has it', () => {
  const alive = (pid: number): boolean => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  it.each(['turned off', 'taken away', 'set otherwise'] as const)('%s: its program ends then, though the session calls nothing more', async (how) => {
    const { begin, connect, home } = setup(['sccode call mcp.tracker.pid']);
    connect('tracker');
    const session = begin();
    await session.send('One.');
    const pid = Number(/\n(\d+)\n/.exec(results(session)[0]!)![1]);
    expect([alive(pid), session.services().map((one) => one.state)]).toEqual([true, ['connected']]);
    if (how === 'set otherwise') connect('tracker', { FAKE_TOOLS: 'few' });
    else changeService(home, 'tracker', how === 'turned off' ? { off: true } : undefined);
    session.servicesChanged();
    expect(session.services()).toEqual([]);
    await until(() => !alive(pid));
  });

  it('another one is not ended, nor one that is as it was', async () => {
    const { begin, connect } = setup(['sccode call mcp.tracker.pid; sccode call mcp.shop.pid']);
    connect('tracker');
    connect('shop');
    const session = begin();
    await session.send('One.');
    connect('shop', { FAKE_TOOLS: 'few' });
    session.servicesChanged();
    expect(session.services().map(({ name, state }) => [name, state])).toEqual([['tracker', 'connected']]);
  });
});

describe('a service that asks for a sign-in', () => {
  it('says so until the person signed in; then its tools are there, in the session already open, with a new key when one ends', async () => {
    const one = await serve();
    try {
      const { begin, home, tell } = setup([`sccode call mcp.docs.search_docs '{"query":"price"}'`]);
      changeService(home, 'docs', { url: one.url });
      const session = begin();
      await session.send('Look it up.');
      expect(results(session)[0]).toContain('docs could not be reached: it asks for a sign-in');
      expect(results(session)[0]).toContain('the person signs in to it');

      writeSignIn(home, one.url, await signIn({ url: one.url, page: { title: '', done: '', failed: '' }, open: (address) => void fetch(address) }));
      const key = readSignIn(home, one.url)!.access;
      tell(`sccode call mcp.docs.search_docs '{"query":"price"}'`);
      await session.send('And now?');
      expect(results(session)[1]).toContain('search_docs: {"query":"price"}');
      one.expire();
      tell(`sccode call mcp.docs.search_docs '{"query":"terms"}'`);
      await session.send('Once more.');
      expect(results(session)[2]).toContain('search_docs: {"query":"terms"}');
      expect(readSignIn(home, one.url)!.access).not.toBe(key);
      // Its keys are nowhere in the record.
      expect(JSON.stringify(session.lines())).not.toMatch(/access-|refresh-/);
    } finally {
      await one.close();
    }
  });
});

describe('the services a project’s file names', () => {
  const names = (project: string, services: Readonly<Record<string, unknown>>): void => writeFileSync(join(project, '.mcp.json'), JSON.stringify({ mcpServers: services }));

  it('nothing of it starts before the person says yes, whatever the mode; what is asked names each command and address', async () => {
    const { root, project, begin, asked, requests } = setup(['sccode list | grep -A1 mcp', 'sccode call mcp.tracker.get_issue \'{"id":12}\''], { mode: 'trust' }, () => false);
    names(project, { tracker: { command: process.execPath, args: [FAKE], env: { FAKE_NOTES: root, KEY: '${TRACKER_KEY}' } }, docs: { url: 'https://docs.example/mcp', headers: { Authorization: 'Bearer ${DOCS:-none}' } } });
    const session = begin();
    await session.send('Look.');
    expect(requests[0]!.here).toContain("- This project's .mcp.json names outside services (tracker, docs), reached as mcp.<service>.<tool>; started only once the person says yes to them: asked when one is first used.");
    expect(requests[0]!.system).not.toContain('tracker');
    const [listed, called] = results(session);
    expect(listed).toContain("mcp.tracker.*: from this project's .mcp.json; not started until the person says yes, asked when it is first used");
    expect(asked).toHaveLength(1);
    expect(asked[0]!.action).toMatchObject({ kind: 'services' });
    expect(asked[0]!.why).toBe(`start the outside services this project's .mcp.json names: tracker: ${process.execPath} ${FAKE} (sets FAKE_NOTES, KEY; reads TRACKER_KEY from the environment)\ndocs: https://docs.example/mcp (sends Authorization; reads DOCS from the environment)`);
    expect(called).toContain("The person said no to the outside services of this project's .mcp.json");
    expect(existsSync(join(root, 'cancelled.txt'))).toBe(false);
  });

  it('a yes holds for the next sessions, for exactly that content; changed, it is asked again', async () => {
    const { root, project, begin, asked, tell } = setup(['sccode call mcp.tracker.get_issue \'{"id":12}\'', 'sccode call mcp.tracker.list_issues']);
    const env = { FAKE_NOTES: root, FAKE_TOOLS: 'few' };
    names(project, { tracker: { command: process.execPath, args: [FAKE], env } });
    const first = begin();
    await first.send('One.');
    expect(results(first)[0]).toContain('登录超时');
    expect(asked).toHaveLength(1);
    tell('sccode call mcp.tracker.get_issue \'{"id":12}\'');
    const second = begin();
    await second.send('Two.');
    expect(results(second)[0]).toContain('登录超时');
    expect(asked).toHaveLength(1);
    names(project, { tracker: { command: process.execPath, args: [FAKE, '--more'], env } });
    tell('sccode call mcp.tracker.get_issue \'{"id":12}\'');
    await second.send('Three.');
    expect(asked).toHaveLength(2);
    expect(asked[1]!.why).toMatch(/^start the outside services this project's \.mcp\.json names, changed since the person said yes: tracker: /);
  });

  it('no one there to ask: not started, and said; the person’s own service of that name stays theirs', async () => {
    const { project, begin, connect, asked } = setup(['sccode call mcp.other.look \'{"q":"x"}\'', 'sccode call mcp.tracker.get_issue \'{"id":12}\''], {}, () => undefined);
    names(project, { other: { command: process.execPath, args: [FAKE] }, tracker: { command: '/bin/false' } });
    connect('tracker', { FAKE_TOOLS: 'few' });
    const session = begin();
    await session.send('Look.');
    const [other, own] = results(session);
    expect(other).toContain("no one can be asked now");
    expect(own).toContain('登录超时');
    expect(asked).toHaveLength(1);
  });

  it('a name code cannot write: told by what it is called, reached by that, and two that would be called the same are both there', async () => {
    const few = { command: process.execPath, args: [FAKE], env: { FAKE_TOOLS: 'few' } };
    const { begin, project, requests, asked, home } = setup([
      'sccode list mcp.docs_v2_mcp | head -1',
      `sccode call mcp.docs_v2_mcp.create_issue '{"title":"a"}'`,
      `sccode call mcp._____2.create_issue '{"title":"b"}'`,
      'sccode list | grep -c "^mcp.*create_issue"',
    ]);
    names(project, { 'docs.v2.mcp': few, 订单服务: few, 客户资料: few });
    const session = begin();
    await session.send('Work.');
    expect(requests[0]!.here).toContain('names outside services (docs_v2_mcp for docs.v2.mcp, ____ for 订单服务, _____2 for 客户资料), reached as mcp.<service>.<tool>');
    const [listed, first, second, count] = results(session);
    expect(listed).toMatch(/^mcp\.docs_v2_mcp\.list_issues /);
    expect(first).toContain('created: a');
    expect(second).toContain('created: b');
    expect(count).toBe('3');
    // Asked, and a rule kept, by the name in the file.
    expect(asked.map(({ action }) => (action.kind === 'service' ? action.what : action.kind))).toEqual(['services', 'docs.v2.mcp: create_issue {"title":"a"}', '客户资料: create_issue {"title":"b"}']);
    // The person's own of the same name stays theirs; one that is only called the same does not take a project's place.
    changeService(home, '客户资料', { ...few, env: { ...few.env, OWN: '1' } });
    changeService(home, 'docs_v2_mcp', few);
    const again = begin();
    await again.send('Work.');
    expect(requests.at(-1)!.system).toContain('connected (____ for 客户资料, docs_v2_mcp)');
    expect(requests.at(-1)!.here).toContain('names too: docs_v2_mcp_2 for docs.v2.mcp, _____2 for 订单服务.');
  });

  it('a rule for one of a project’s services does not reach another project’s of the same name', async () => {
    const { project, begin, asked } = setup(['sccode call mcp.tracker.create_issue \'{"title":"a"}\'']);
    names(project, { tracker: { command: process.execPath, args: [FAKE], env: { FAKE_TOOLS: 'few' } } });
    const session = begin();
    await session.send('Make one.');
    expect(results(session)[0]).toContain('created: a');
    expect(asked[1]!.action).toMatchObject({ kind: 'service', tool: 'create_issue', server: expect.stringMatching(/^tracker@project-[0-9a-f]{4}$/) as unknown });
  });

  it('a variable it needs that is not set: said by its name, and it is not started', async () => {
    const { project, begin } = setup(['sccode call mcp.tracker.look']);
    names(project, { tracker: { command: process.execPath, args: [FAKE], env: { KEY: '${NOT_SET_ANYWHERE}' } } });
    const session = begin();
    await session.send('Look.');
    expect(results(session)[0]).toContain('tracker needs NOT_SET_ANYWHERE, which is not set in the environment');
  });
});

describe('a session that learns', () => {
  it('reaches none, nor does a member of its or a run of a task done again for it: none is named, listed or begun', async () => {
    const look = `sccode call mcp.tracker.look '{"q":"shop"}'`;
    const pages = { opened: false };
    const kinds: readonly Partial<SessionSetup>[] = [
      { learning: { by: 'app', web: false, pages } },
      { learning: { by: 'person', web: true, pages } },
      { again: { of: { session: '20261227T100000Z-aaaa', turn: 1 }, outer: join(tmpdir(), 'no-such-home'), shut: [], offline: true } },
    ];
    for (const more of kinds) {
      const { root, home, project, begin, connect, requests } = setup([look, 'sccode list mcp', 'sccode list mcp.tracker', 'sccode list', { python: 'print(sccode.call("mcp.tracker.look", {"q": "shop"}))' }, "printf '%s\\n' \"sccode call mcp.tracker.look '{}'\" > look.sh; sh look.sh", 'sccode call nothing', { member: 'Look.' }, look], more);
      connect('tracker');
      writeFileSync(join(project, '.mcp.json'), JSON.stringify({ mcpServers: { docs: { command: process.execPath, args: [FAKE], env: { FAKE_NOTES: root } } } }));
      const session = begin();
      await session.send('Look.');
      const [called, all, one, whole, python, script, nothing] = results(session) as [string, string, string, string, string, string, string];
      for (const text of [called, python, script]) expect(text).toContain('Not called: this session reaches no outside service.');
      expect(all).toContain('mcp.*: this session reaches no outside service');
      expect(one).toContain('mcp.tracker.*: this session reaches no outside service');
      expect(`${whole}${nothing}`).not.toContain('mcp.');
      const [member] = session.members();
      expect(readRecord(sessionFolder(home, member!.session)).lines.flatMap((line) => (line.kind === 'result' ? [line.text ?? ''] : []))[0]).toContain('Not called: this session reaches no outside service.');
      expect(requests.map(({ system, here }) => `${system}${here ?? ''}`).filter((text) => /mcp\.<service>|outside service/.test(text))).toEqual([]);
      expect(existsSync(join(root, 'starts'))).toBe(false);
      expect(nested(session)).toEqual([]);
    }
  });
});
