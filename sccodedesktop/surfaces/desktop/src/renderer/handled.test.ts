/** What is given to the agent on its own page, drawn: what stands there while it is at work, while it asks for something, and once it is over. */

import { createElement, Fragment } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ARMED_MS } from './answering.ts';
import { openPage, PageElement as Kit, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Asked, type Port } from './storekit.ts';

const at = '2026-01-01T00:00:00Z';
const PATH = '/h/skills/minutes/SKILL.md';
type Thing = Readonly<Record<string, unknown>>;
const broken: Thing = { name: 'tracker', line: 'tracker-server', keys: [], state: 'failed', why: { kind: 'no-command', detail: 'tracker-server' }, command: { command: 'tracker-server', args: [] } };
const good: Thing = { ...broken, state: 'ready', why: undefined, tools: [] };
const useless: Thing = { name: 'minutes', description: '', path: PATH, folder: '/h/skills/minutes/', where: 'skills/minutes/', place: 'home', problem: 'it has no description' };

let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
let place: PageElement;
let root: { render: (what: unknown) => void };
let asked: Thing[] = [];
let servers: readonly Thing[] = [];
/** Why the file they are written in cannot be read, where it cannot. */
let unread: string | undefined;
let skills: readonly Thing[] = [];
/** What there is once the server was tested. */
let tested: readonly Thing[] | undefined;
/** The session the agent is in, a new one for each test. */
let session = 's0';
let lines: Thing[] = [];
let running = false;
/** What its session is at once no turn runs, as the service has it. */
let left: Thing | undefined;
let clock = 0;

const says = (request: Asked): object => {
  const its = request as Asked & Thing;
  asked.push(its);
  switch (its.kind) {
    case 'settings':
      return { settings: { default: 'main', models: { main: {} } } };
    case 'sessions':
      return { sessions: [] };
    case 'questions':
      return { questions: [] };
    case 'projects':
      return { projects: [{ path: '/work', there: true, sessions: 1 }] };
    case 'open':
      if (its.session === undefined) [session, lines] = [`s${String(Number(session.slice(1)) + 1)}`, [{ line: 0, at, kind: 'session', project: '/work' }]];
      return { session, lines: [...lines], running, mode: 'careful', model: 'main (m)', window: 1000 };
    case 'send':
      running = true;
      lines.push({ line: 1, at, kind: 'turn-start', n: 1, after: 0, by: 'person' }, { line: 2, at, kind: 'said', who: 'person', text: its['text'] });
      return {};
    case 'skills':
      return { skillList: skills, gone: [], kept: true, confined: true };
    case 'skill-open':
      return { skillOpened: { start: '# x', files: [], versions: [] } };
    case 'services':
      return { serviceList: { services: servers, presets: [], confined: true, ...(unread === undefined ? {} : { problem: unread }) } };
    case 'service-test':
      servers = tested ?? servers;
      return { serviceTested: { ms: 1, tools: [] } };
    case 'rules':
      return { rules: [] };
    case 'doing':
      return { doing: left === undefined ? {} : { [session]: left } };
    default:
      return {};
  }
};
const settle = (held?: (request: Asked) => boolean): Promise<void> => act(() => answers(port, { says, ...(held === undefined ? {} : { held }) }));
/** Lines come into its record. */
const told = (...more: readonly Thing[]): void => {
  for (const one of more) {
    const line = { line: lines.length, at, ...one };
    lines.push(line);
    port.give({ notice: 'fact', session, line });
  }
};
const ends = (said: string, end: Thing = { reason: 'done' }, more: Thing = {}): Promise<void> =>
  act(async () => {
    told({ kind: 'said', who: 'agent', text: said }, { kind: 'turn-end', n: 1, ...end });
    running = false;
    port.give({ notice: 'turn', session, running: false, end, ...more });
  });
/** What it left at work changes, and the window is told. */
const leaves = (now: Thing | undefined): Promise<void> => act(async () => port.give({ notice: 'doing', session, doing: (left = now) ?? null }));
/** What it left at work has ended, and that begins its next turn. */
const wakes = (): Promise<void> =>
  act(async () => {
    left = undefined;
    running = true;
    told({ kind: 'turn-start', n: 2, after: 1, by: 'app' });
    port.give({ notice: 'turn', session, running: true });
    port.give({ notice: 'doing', session, doing: { turn: { n: 2, by: 'app', since: at } } });
  });
const asks = (question: Thing): Promise<void> => act(async () => port.give({ notice: 'question', session, ...question }));

const all = (selector: string): readonly PageElement[] => place.querySelectorAll(selector);
const text = (selector: string): string | undefined => place.querySelector(selector)?.textContent;
const named = (one: PageElement): string => one.getAttribute('aria-label') ?? one.textContent;
const buttons = (within: string): readonly string[] => all(`${within} button`).map(named);
const press = async (name: string, within = ''): Promise<void> => {
  const one = all(`${within} button`).find((button) => named(button) === name);
  if (one === undefined) throw new Error(`no button ${name} among ${buttons(within).join(', ')}`);
  await act(async () => one.click());
};
/** The page's status in words. Only the title of it: the clock beside it counts on, and would be read out with it. */
const status = (): string | undefined => text('.ext-hand [role="status"]');

beforeAll(async () => {
  page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)), removeEventListener: () => {} });
  Object.assign(Kit.prototype, { checkVisibility: () => true });
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  ({ act } = (await import('react')) as never);
  await import('./store.ts');
  port = attach();
  await answers(port, { says });
  const { createRoot } = await import('react-dom/client');
  place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  root = createRoot(place as never) as never;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  clock += 10 * ARMED_MS;
  [asked, tested, running, left, unread] = [[], undefined, false, undefined, undefined];
});

/** The window opened on the skills or the servers, those before it forgotten. */
const open = async (part: 'skills' | 'services', more: Thing = {}): Promise<void> => {
  const { extending } = await import('./extending.ts');
  const { mendings } = await import('./mending.ts');
  const { Skills, SkillsHead } = await import('./windows/skills.tsx');
  await act(async () => root.render(null));
  mendings.set({ all: {} });
  extending.set({ part, open: undefined, server: undefined, adding: false, skills: undefined, services: undefined, project: '/work', want: { skills: '', services: '' }, ...more });
  await act(async () => root.render(createElement(Fragment, {}, createElement(SkillsHead), createElement(Skills))));
  await settle();
};

describe('the file the servers are written in, which no tool of the agent’s reads or writes', () => {
  it('the agent is given why it cannot be read, and to say what in it is to be changed, not to change it', async () => {
    [servers, skills, unread] = [[], [], '/h/mcp.json is not valid JSON: Unexpected token } in JSON at position 214'];
    await open('services');
    expect(text('.ext-why p.quiet')).toBe('在本页查明原因，权限为「自动」；Agent 不能修改此文件');
    await press('由 sccode 处理');
    await settle();
    const given = 'sccode 的 mcp.json 无法读取：mcp.json 不是有效的 JSON。此文件只能由用户修改。查明原因，说明需要修改的位置和内容。';
    expect(asked.flatMap((one) => (one['kind'] === 'send' ? [one['text']] : []))).toEqual([given]);
  });
});

describe('a server the agent looks into, on its page', () => {
  beforeEach(async () => {
    [servers, skills] = [[broken], []];
    await open('services');
  });

  it('is there with its trouble, and with what is asked about before it is done', () => {
    expect(buttons('.ext-why')).toEqual(['由 sccode 处理', '重试']);
    expect(text('.ext-why p.quiet')).toBe('在本页处理，权限为「自动」；修改服务设置前请求批准');
  });

  it('shows what is done there, what is asked with its answers, and that it is tested before it is done', async () => {
    await press('由 sccode 处理');
    await settle();
    expect([status(), buttons('.ext-why')]).toEqual(['sccode 正在处理', ['打开会话']]);
    expect(text('.ext-list .ext-row')).toContain('sccode 正在处理');
    await act(async () => told({ kind: 'call', id: 'c1', tool: 'shell', args: { command: 'which tracker-server' } }));
    expect(all('.ext-hand .lately li').length).toBe(1);

    await asks({ question: 7, kind: 'key', text: 'change the outside service tracker' });
    expect([status(), buttons('.ext-hand')]).toEqual(['sccode 等待批准', ['打开会话', '批准', '拒绝']]);
    expect(text('.ext-list .ext-row')).toContain('sccode 等待批准或回答');
    clock += ARMED_MS;
    await press('批准', '.ext-hand');
    expect(asked.concat(port.asked as unknown as Thing[]).find(({ kind }) => kind === 'answer')).toMatchObject({ question: 7, value: true });
    await settle();
    expect(status()).toBe('sccode 正在处理');

    tested = [good];
    await ends('命令已安装。');
    await settle(({ kind }) => kind === 'service-test');
    expect([status(), text('.ext-head p')]).toEqual(['正在重新测试', '正在重新测试']);
    expect(place.textContent).not.toContain('已处理');
    await settle();
    expect([status(), text('.ext-hand .ext-said')]).toEqual(['sccode 已处理', '命令已安装。']);
    await press('关闭', '.ext-hand');
    expect(place.querySelector('.ext-hand')).toBeNull();
  });

  it('a question in words has its own way to the session, and no other beside it', async () => {
    await press('由 sccode 处理');
    await settle();
    const question = { question: '使用哪个版本？', options: ['1.0', '2.0'] };
    await act(async () => told({ kind: 'call', id: 'c1', tool: 'ask', args: question }));
    await asks({ question: 8, kind: 'answer', text: question.question, options: question.options });
    expect([status(), buttons('.ext-hand')]).toEqual(['sccode 等待回答', ['1.0', '2.0', '其他回答']]);
    // It stands there once: not among the steps too.
    expect(text('.ext-hand')?.split(question.question).length).toBe(2);
    expect(place.querySelector('.ext-hand .lately')).toBeNull();
  });

  it('what was done before a question stays above it', async () => {
    await press('由 sccode 处理');
    await settle();
    await act(async () => told({ kind: 'call', id: 'c1', tool: 'shell', args: { command: 'which tracker-server' } }, { kind: 'gate', call: 'c1', allow: true, by: 'rule' }, { kind: 'result', call: 'c1', ok: true, text: '' }, { kind: 'call', id: 'c2', tool: 'ask', args: { question: '使用哪个版本？' } }));
    await asks({ question: 9, kind: 'answer', text: '使用哪个版本？', options: ['1.0', '2.0'] });
    expect(all('.ext-hand .lately li').map((one) => one.getAttribute('data-state'))).toEqual(['done']);
  });

  it('is broken as before where it still is, with what the agent said, and can be given to it again', async () => {
    await press('由 sccode 处理');
    await settle();
    await ends('没有找到安装来源。');
    await settle();
    expect(place.querySelector('.ext-hand')).toBeNull();
    expect(text('.ext-why .ext-said')).toBe('sccode 处理后仍不可用：没有找到安装来源。');
    expect(buttons('.ext-why')).toEqual(['由 sccode 处理', '重试', '打开会话']);
  });

  // One that went there by its time may be a server, which never ends: the turn's end does not say that it goes on.
  it('left a command in the background whose end begins its next turn: that is said, not that it was in vain, and it is not given again meanwhile', async () => {
    const [behind, one] = ['后台还有 1 条命令，结束后自动继续', { jobs: 1, awaits: { members: 0, jobs: 1 } }];
    await press('由 sccode 处理');
    await settle();
    left = one;
    await ends('正在安装。');
    await settle();
    expect([status(), buttons('.ext-why'), text('.ext-head p')]).toEqual([behind, ['打开会话', '关闭'], behind]);
    expect(text('.ext-list .ext-row')).toContain(behind);
    expect(place.textContent).not.toMatch(/仍不可用|处理已结束/);

    await wakes();
    await settle();
    expect([status(), buttons('.ext-why')]).toEqual(['sccode 正在处理', ['打开会话']]);
    tested = [good];
    await ends('命令已安装。');
    await settle();
    expect(status()).toBe('sccode 已处理');
  });

  it('is as it stands once that command was stopped by the person; and put away, it can be given again', async () => {
    const one = { jobs: 1, awaits: { members: 0, jobs: 1 } };
    for (const over of [() => leaves(undefined), () => press('关闭', '.ext-hand')]) {
      await press('由 sccode 处理');
      await settle();
      left = one;
      await ends('正在安装。');
      await settle();
      expect(buttons('.ext-why')).not.toContain('由 sccode 处理');
      await over();
      expect(place.querySelector('.ext-hand')).toBeNull();
      expect(buttons('.ext-why')).toContain('由 sccode 处理');
      expect(text('.ext-head p')).not.toContain('后台');
      [left, running] = [undefined, false];
    }
  });

  it('done, with a server of its own left running, it is said to be done', async () => {
    await press('由 sccode 处理');
    await settle();
    [tested, left] = [[good], { jobs: 1, awaits: { members: 0, jobs: 1 } }];
    await ends('命令已安装。');
    await settle();
    expect([status(), text('.ext-hand .ext-said')]).toEqual(['sccode 已处理', '命令已安装。']);
  });

  it('waits for a member it left at work, and says so; stopped by the person, nothing goes on, and the server is tested', async () => {
    await press('由 sccode 处理');
    await settle();
    left = { members: { working: 1, all: 1 }, jobs: 1, awaits: { members: 1, jobs: 1 } };
    await ends('成员在查。', { reason: 'done' }, { goesOn: true });
    await leaves(left);
    await settle();
    expect([status(), buttons('.ext-why'), asked.some(({ kind }) => kind === 'service-test')]).toEqual(['后台还有 1 个成员、1 条命令，结束后自动继续', ['打开会话'], false]);
    // What is still at work there begins nothing any more.
    await leaves({ jobs: 1 });
    await settle();
    expect(asked.some(({ kind }) => kind === 'service-test')).toBe(true);
    expect(text('.ext-why .ext-said')).toBe('sccode 处理后仍不可用：成员在查。');
  });

  it('is as it stands when the window is shut meanwhile, and opened again', async () => {
    await press('由 sccode 处理');
    await settle();
    await act(async () => root.render(null));
    tested = [good];
    await ends('命令已安装。');
    await settle();
    const { Skills } = await import('./windows/skills.tsx');
    await act(async () => root.render(createElement(Skills)));
    await settle();
    expect(status()).toBe('sccode 已处理');
  });
});

describe('a skill the agent looks into, on its page', () => {
  it('shows it there; mended, it says so, though nothing is wrong any more', async () => {
    [servers, skills] = [[], [useless]];
    await open('skills');
    expect(text('.ext-why p.quiet')).toBe('在本页处理，权限为「自动」；对此技能的修改直接保存');
    await press('由 sccode 修复');
    await settle();
    expect([status(), buttons('.ext-why')]).toEqual(['sccode 正在处理', ['打开会话']]);
    skills = [{ ...useless, description: '整理会议纪要', problem: undefined }];
    await ends('已补上说明。');
    await settle();
    expect([status(), text('.ext-hand .ext-said')]).toEqual(['sccode 已处理', '已补上说明。']);
  });
});

describe('what is asked for in an input, under it', () => {
  it('a skill: in the person’s words, and once it is there the way to it', async () => {
    [servers, skills] = [[], []];
    await open('skills', { want: { skills: '整理会议纪要', services: '' } });
    expect(place.textContent).toContain('在本页编写，权限为「自动」；新技能直接保存');
    const { beginWant } = await import('./mending.ts');
    await act(async () => void beginWant('skills'));
    await settle();
    expect([status(), text('.ext-hand .ext-asked')]).toEqual(['sccode 正在处理', '整理会议纪要']);
    skills = [{ ...useless, description: '整理会议纪要', problem: undefined }];
    await act(async () => told({ kind: 'call', id: 'c1', tool: 'write', args: { path: PATH, content: '# Minutes' } }));
    await ends('技能已写好。');
    await settle();
    // It stays where it was asked for, though there is something to list now.
    expect(status()).toBe('sccode 已处理');
    expect(all('.ext-hand .ext-row').map((one) => one.getAttribute('data-added'))).toEqual(['minutes']);
    await act(async () => place.querySelector('.ext-hand .ext-row')!.click());
    expect(text('.ext-one .ext-title h3')).toBe('minutes');
  });
});
