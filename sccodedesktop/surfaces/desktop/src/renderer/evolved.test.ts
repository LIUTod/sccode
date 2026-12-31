/** The tree and the page of learning, drawn: what is asked of the host, what is shown of its answers, and what stays when it has none. */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createElement } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FoundView, LearningView, LimbDetail, LimbView } from '@sccode/session/protocol';

import { openPage, PageElement as Kit, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Asked, type Port } from './storekit.ts';

let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
let place: PageElement;
let root: { render: (what: unknown) => void };
let asked: Asked[] = [];

const at = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString();
const limb = (id: string, more: Partial<LimbView> = {}): LimbView => ({ id, kind: 'skill', name: `技能 ${id}`, state: 'on', at: at(20), changed: at(20), by: 'agent', uses: { count: 3 }, ...more });
/** What the host has; undefined: it knows no such request. */
let grown: { limbs: LimbView[]; found: FoundView[]; began?: string } | undefined;
let learning: LearningView | undefined;
let details: Record<string, LimbDetail>;
/** What it refuses, with why. */
let refuses: Readonly<Record<string, string>> = {};
const says = (request: Asked): object | undefined => {
  const answer = refuses[request.kind] === undefined ? said(request) : {};
  // As it comes over from the service: nothing of it is the host's own any more.
  return answer === undefined ? undefined : structuredClone(answer);
};
const said = (request: Asked): object | undefined => {
  asked.push(request);
  const { kind, limb: of, on, web, cap, watch, yes } = request as Asked & { limb: string; on?: boolean; web?: boolean; cap?: number; watch: string; yes: boolean };
  if (kind === 'notes') return { notes: { person: { path: '/h/notes/person.md', entries: [] }, self: { path: '/h/notes/self.md', entries: [] }, retired: { path: '/h/notes/retired.md', entries: [] }, corrections: { total: 0, repeated: 0 }, week: { sessions: 2, kept: 4, tokens: 12000 }, keep: true } };
  if (kind === 'memory-settings') return { memorySettings: { keep: true, look: true } };
  if (kind === 'growth-steps') return { steps: [], more: false };
  if (kind === 'notes-kept') return { noted: [] };
  if (kind === 'sessions' || kind === 'projects') return { [kind]: [] };
  if (kind === 'open') return { session: request.session, lines: [], running: false, mode: 'ask', model: 'main (m)', window: 1000 };
  if (kind === 'tree') return grown === undefined ? undefined : { tree: grown };
  if (kind === 'limb') return grown === undefined ? undefined : { limb: details[of] ?? { id: of, from: [] } };
  if (kind === 'limb-cut' || kind === 'limb-back') {
    grown!.limbs = grown!.limbs.map((one) => (one.id === of ? { ...one, state: kind === 'limb-cut' ? 'cut' : 'on', changed: at(0) } : one));
    return { tree: grown };
  }
  if (kind === 'learning-set') learning = { ...learning!, ...(on === undefined ? {} : { on }), ...(web === undefined ? {} : { web }), ...(cap === undefined ? {} : { cap }) };
  if (kind === 'watch-drop') learning = { ...learning!, watch: learning!.watch.filter((one) => one.id !== watch) };
  if (kind === 'learn-now') learning = { ...learning!, running: 'S-learn' };
  if (kind === 'learn-stop') learning = (({ running: _, ...rest }) => rest)(learning!);
  if (kind === 'found-answer') {
    const its = grown!.found.find((one) => one.id === (request as unknown as { found: string }).found)!;
    grown = { ...grown!, found: grown!.found.filter((one) => one !== its), limbs: yes ? [...grown!.limbs, limb('taken', { name: 'shot-after-release' })] : grown!.limbs };
    return { tree: grown, ...(yes ? { became: 'taken' } : {}) };
  }
  if (kind.startsWith('learn') || kind === 'watch-drop') return learning === undefined ? undefined : { learning };
  return {};
};
const settle = (): Promise<void> => act(() => answers(port, { says, wrong: ({ kind }) => refuses[kind] }));
const all = (selector: string): PageElement[] => place.querySelectorAll(selector);
const press = async (one: PageElement | null | undefined): Promise<void> => (await act(async () => one!.click()), settle());
const button = (name: string): PageElement | undefined => all('button').find((one) => one.textContent === name);
const names = (): string[] => all('.ev-tip').map((one) => one.querySelector('b')!.textContent);
const tip = (id: string): PageElement => place.querySelector(`[data-limb="${id}"]`)!;
const kinds = (...these: string[]): string[] => asked.map((one) => one.kind).filter((kind) => these.includes(kind));

const open = async (part: 'grown' | 'keep' = 'grown'): Promise<void> => {
  const [{ Memory }, { place: where }, { evolve, grove }] = await Promise.all([import('./windows/memory.tsx'), import('./notes.ts'), import('./evolve.ts')]);
  await act(async () => root.render(null));
  evolve.set({ tree: undefined, details: {}, learning: undefined, last: {}, busy: undefined });
  grove.set({ sift: 'all', query: '', open: [], whole: [], at: undefined, on: undefined, wanted: undefined });
  where.set({ part, tidied: false, adding: false });
  await act(async () => root.render(createElement(Memory)));
  await settle();
};

beforeAll(async () => {
  const page = openPage();
  heard.clear();
  Object.assign(document, { oninput: null });
  Object.assign(window, { CompositionEvent: class {}, addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)), removeEventListener: () => {} });
  vi.stubGlobal('getSelection', () => null);
  Object.assign(Kit.prototype, { checkVisibility: () => true });
  ({ act } = (await import('react')) as never);
  await import('./store.ts');
  port = attach();
  await answers(port, { says });
  const { createRoot } = await import('react-dom/client');
  place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  root = createRoot(place as never) as never;
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  asked = [];
  refuses = {};
  grown = { limbs: [limb('tests', { at: at(1) }), limb('rule', { kind: 'rule', name: '先说结论', by: 'person', at: at(2), uses: undefined as never }), limb('old', { state: 'cut', at: at(9) })], found: [], began: '2020-11-02T04:00:00Z' };
  learning = { on: true, web: false, cap: 1_000_000, spent: 120_000, least: 60_000, watch: [{ id: 'w1', words: '发布后手动截图', why: 'repeated', times: 4, sessions: ['a', 'b'] }], runs: [{ at: at(1), session: 'S-night', tokens: 140_000, made: [{ id: 'tests', name: '运行测试' }], dropped: 0, ended: 'finished' }] };
  details = { tests: { id: 'tests', from: [{ words: '测试又没启动数据库', session: 'S1', title: '修复购物车', turn: 2, at: at(3) }], path: '/h/skills/tests/SKILL.md' } };
});

describe('the tree', () => {
  it('grows once, as the page is entered: over with its last branch, or with the first thing done; then all is there at once', async () => {
    const grows = (): boolean => place.querySelector('.ev-tree')!.getAttribute('data-grows') !== null;
    const usual = Kit.prototype.getAnimations;
    const moving = (finished: Promise<unknown>): void => void Object.assign(Kit.prototype, { getAnimations: () => [{ finished, finish: () => undefined }] });
    try {
      let over = (): void => undefined;
      moving(new Promise<void>((done) => (over = done)));
      await open();
      expect(grows()).toBe(true);
      await act(async () => over());
      await settle();
      expect(grows()).toBe(false);
      moving(new Promise(() => undefined));
      for (const does of [() => all('.ev-sift [role="radio"], .ev-sift button').at(-1), () => tip('tests')]) {
        await open();
        expect(grows()).toBe(true);
        await press(does());
        expect(grows()).toBe(false);
        // Another set of branches is another drawing of the tree, and no other growing.
        await press(all('.ev-sift [role="radio"], .ev-sift button')[0]);
        expect(grows()).toBe(false);
      }
    } finally {
      Object.assign(Kit.prototype, { getAnimations: usual });
    }
    // What moves in it moves only while it grows: a mark that changes later is changed at once.
    const sheet = readFileSync(join(import.meta.dirname, 'styles/evolve.css'), 'utf8');
    const rules = [...sheet.matchAll(/^\s*([^\s@{}/][^{}]*)\{([^{}]*)\}/gm)].filter(([, on, does]) => /\.ev-(?:row|branch)\b/.test(on!) && /\banimation\b/.test(does!));
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.filter(([, on]) => !on!.includes('.ev-tree[data-grows]')).map(([, on]) => on)).toEqual([]);
  });

  it('stands by the days its branches began, with how many are in each state, and the day it began at its root', async () => {
    await open();
    expect(names()).toEqual(['先说结论', '技能 tests', '技能 old']);
    expect(all('[role="radio"]').map((one) => one.textContent)).toEqual(['全部3', '在用2', '验证中0', '已裁剪1']);
    expect(place.querySelector('.ev-root')!.textContent).toBe('2020-11-02 开始使用');
    expect(place.querySelector('.ev-find')).toBeNull();
  });

  it('asks what stands behind a branch only when that is opened, and says where it came from', async () => {
    await open();
    expect(kinds('limb')).toEqual([]);
    await press(tip('tests'));
    expect(kinds('limb')).toEqual(['limb']);
    expect([tip('tests').getAttribute('aria-expanded'), place.querySelector('.ev-from')!.textContent.startsWith('测试又没启动数据库修复购物车 · 第 2 轮')]).toEqual(['true', true]);
    await press(tip('tests'));
    expect(place.querySelector('.ev-detail')).toBeNull();
  });

  it('cuts a branch and puts it back where it stands', async () => {
    await open();
    await press(tip('tests'));
    await press(place.querySelector('[data-act="cut-limb"]'));
    expect([kinds('limb-cut'), tip('tests').getAttribute('data-state'), place.querySelector('.ev-detail') !== null]).toEqual([['limb-cut'], 'cut', true]);
    await press(place.querySelector('[data-act="back-limb"]'));
    expect([kinds('limb-back'), tip('tests').getAttribute('data-state')]).toEqual([['limb-back'], 'on']);
  });

  it('of one state: the one cut there stays until it is closed', async () => {
    await open();
    await press(all('[role="radio"]')[1]);
    await press(tip('tests'));
    await press(place.querySelector('[data-act="cut-limb"]'));
    expect(names()).toContain('技能 tests');
    await press(tip('tests'));
    expect(names()).toEqual(['先说结论']);
  });

  it('many stand on boughs; one asked for from elsewhere is opened on its own', async () => {
    grown!.limbs = [...Array.from({ length: 30 }, (_, n) => limb(`s${String(n)}`, { project: '/w/shop', at: at(20 + n) })), limb('note', { kind: 'note', name: '一条笔记' })];
    details = {};
    await open();
    expect(all('.ev-bough').map((one) => one.textContent)).toEqual(['shop30技能 30', '所有项目1笔记 1']);
    expect(place.querySelector('.ev-find')).not.toBeNull();
    const { grove } = await import('./evolve.ts');
    await act(async () => grove.set({ wanted: 's22' }));
    await settle();
    expect([tip('s22').getAttribute('aria-expanded'), kinds('limb'), grove.get().wanted]).toEqual(['true', ['limb'], undefined]);
    await press(place.querySelector('[data-bough="/w/shop"]'));
    expect(all('[data-limb]')).toEqual([]);
  });

  it('an opened bough shows five rows, then all of them on asking', async () => {
    grown!.limbs = Array.from({ length: 30 }, (_, n) => limb(`s${String(n)}`, { project: '/w/shop', at: at(20 + n) }));
    await open();
    await press(place.querySelector('.ev-bough'));
    expect(all('[data-limb]')).toHaveLength(5);
    await press(button('显示其余 25 条'));
    expect(all('[data-limb]')).toHaveLength(30);
  });

  it('hundreds: only the first part is drawn, the room of the others is kept', async () => {
    grown!.limbs = Array.from({ length: 400 }, (_, n) => limb(`s${String(n)}`, { project: '/w/shop', at: at(20 + n) }));
    await open();
    const { grove } = await import('./evolve.ts');
    await act(async () => grove.set({ query: '技能' }));
    await settle();
    expect(all('[data-limb]')).toHaveLength(40);
    expect(all('div').map((one) => String(one.style['height'] ?? '')).filter((height) => height !== '')).toEqual([`${String(360 * 48)}px`]);
  });

  it('nothing yet: says what will stand there, without a filter over nothing', async () => {
    grown = { limbs: [], found: [] };
    await open();
    expect([place.querySelector('.ev-none')!.textContent.startsWith('暂无条目'), all('[role="radio"]')]).toEqual([true, []]);
  });

  it('a service of an earlier version, which knows no tree: when it can be had, and the record of changes stands open', async () => {
    grown = undefined;
    await open();
    expect([place.querySelector('.ev-tree'), place.querySelector('.ev-unread')!.textContent, place.querySelector('.g-line') !== null]).toEqual([null, '无法读取：sccode 后台更新后可用', true]);
  });

  it('one that could not be read: why, and it can be tried again', async () => {
    refuses = { tree: 'EACCES: permission denied, open' };
    await open();
    expect(place.querySelector('.ev-unread')!.textContent).toBe('无法读取：没有访问权限重试');
    await press(button('重试'));
    expect([place.querySelector('.ev-unread')!.textContent, button('重试')!.getAttribute('disabled')]).toEqual(['无法读取：没有访问权限重试', null]);
    refuses = {};
    await press(button('重试'));
    expect([place.querySelector('.ev-unread'), names()]).toEqual([null, ['先说结论', '技能 tests', '技能 old']]);
  });

  it('every change stands under it, asked for when that is opened', async () => {
    await open();
    expect(kinds('growth-steps')).toEqual([]);
    await press(place.querySelector('.ev-record button'));
    expect([kinds('growth-steps'), place.querySelector('.g-line') !== null]).toEqual([['growth-steps'], true]);
  });

  it('is asked again when the host says something changed, and what is there stays when it cannot say', async () => {
    await open();
    grown!.limbs = [limb('tests')];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => port.give({ notice: 'learning' }));
    vi.advanceTimersByTime(200);
    vi.useRealTimers();
    await settle();
    expect(names()).toEqual(['技能 tests']);
    grown = undefined;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => port.give({ notice: 'learning' }));
    vi.advanceTimersByTime(200);
    vi.useRealTimers();
    await settle();
    expect(names()).toEqual(['技能 tests']);
  });
});

describe('the page of learning', () => {
  const switches = (): string[] => all('.mem-upkeep .switch').map((one) => `${one.getAttribute('aria-label')!} ${one.getAttribute('aria-checked')!}`);
  it('has its three switches; what it watches and what came of it lately; and how the notes are looked after', async () => {
    await open('keep');
    expect(switches()).toEqual(['自动记录 Agent 笔记 true', '自行学习 true', '允许上网查找 false']);
    expect(all('.ev-list').map((one) => one.textContent)).toEqual(['发布后手动截图提出 4 次 · 2 个会话移除', expect.stringContaining('新增或修改「运行测试」 · 14 万 token打开会话')]);
    expect(place.querySelector('.ev-learn')!.textContent).toContain('待学习的内容1');
    expect([place.querySelector('[data-section="keep"]')!.parentNode !== null, all('.sections-low').map((one) => one.textContent)]).toEqual([true, ['已开启']]);
    expect(['tidy', 'lookBack'].every((one) => place.querySelector(`[data-act="${one}"]`) !== null)).toBe(true);
    expect(place.querySelector('.day-cap')!.textContent).toContain('今天已用 12 万 token');
  });

  it('switched off: what goes on is said, and the web is off with it', async () => {
    await open('keep');
    await press(place.querySelector('[data-act="learn"] .switch'));
    expect([switches().slice(1), place.querySelector('[data-act="web"] .switch')!.getAttribute('disabled') !== null, all('.ev-off li').length, all('.sections-low').map((one) => one.textContent), button('立即学习')]).toEqual([['自行学习 false', '允许上网查找 false'], true, 4, ['已关闭'], undefined]);
  });

  it('switched off: only what is so is said to stop; notes, instructions and skills still come from conversations', async () => {
    learning = { ...learning!, on: false };
    await open('keep');
    expect(all('.ev-off b').map((one) => one.textContent)).toEqual(['笔记照常记录', '行为准则照常遵守', '学会的技能照常使用', '空闲时不再编写技能']);
    expect(all('.ev-off small').map((one) => one.textContent)[1]).toBe('在对话中提出的新准则仍会写入');
    await open();
    expect(all('.part-foot').map((one) => one.textContent)).toEqual(['自行学习已关闭：在用的条目继续使用；空闲时不再回看会话、编写技能。']);
  });

  it('of the web: what is held to, apart from what the model is only asked for', async () => {
    await open('keep');
    const said = place.querySelector('[data-act="web"] small')!.textContent;
    expect(said.split('。')).toEqual([
      '使用没有登录信息的浏览器；搜索词或网址中有项目或用户文件夹的路径、邮箱地址、可识别的密钥或登录链接时，不会发出',
      '已要求模型优先查阅官方文档、GitHub、开发者社区、博客和论文，搜索时不带项目名和代码',
      '找到的列在工作台的「建议」，采用后才使用',
    ]);
  });

  it('is begun and stopped by the person, and says that it is at work', async () => {
    await open('keep');
    await press(button('立即学习'));
    expect([kinds('learn-now'), place.querySelector('.ev-now')!.textContent, all('.sections-low').map((one) => one.textContent)]).toEqual([['learn-now'], '正在学习打开会话', ['正在学习']]);
    await press(button('停止'));
    expect([kinds('learn-stop'), place.querySelector('.ev-now')]).toEqual([['learn-stop'], null]);
  });

  it('says why it waits, and lets go of what is not to be looked at', async () => {
    learning = { ...learning!, waits: 'battery' };
    await open('keep');
    expect(place.querySelector('.ev-now')!.textContent).toBe('正在使用电池，接通电源后开始。');
    await press(button('移除'));
    expect([kinds('watch-drop'), all('.part-none').map((one) => one.textContent)]).toEqual([['watch-drop'], ['暂无待学习的内容。反复出错的步骤和重复提出的要求会列在此处。']]);
  });

  it('today’s did not come to its end: the way to its session, and no word of the models', async () => {
    const [night] = learning!.runs;
    learning = { ...learning!, waits: 'failed', runs: [{ ...night!, session: 'S-broke', made: [], ended: 'failed' }, night!] };
    await open('keep');
    expect(place.querySelector('.ev-now')!.textContent).toBe('今天的学习未完成，明天自动重试。打开会话');
    await press(place.querySelector('.ev-now button'));
    expect(asked.filter((one) => one.kind === 'open').map((one) => one.session)).toEqual(['S-broke']);
  });

  it('no model it could learn with: the way to the one that new sessions, and so its own, go by', async () => {
    learning = { ...learning!, waits: 'model' };
    await open('keep');
    expect(place.querySelector('.ev-now')!.textContent).toBe('没有可用的模型。更换模型');
    await press(place.querySelector('.ev-now button'));
    const { nav } = await import('./settings/nav.ts');
    expect(nav.get()).toMatchObject({ section: 'models', row: 'defaultModel' });
  });

  it('while one thing is being done its switches wait as its buttons do', async () => {
    await open('keep');
    const shut = (): boolean[] => all('[data-act="learn"] .switch, [data-act="web"] .switch, [data-act="learn-now"], [data-list="watch"] .btn').map((one) => one.getAttribute('disabled') !== null);
    expect(shut()).toEqual([false, false, false, false]);
    await act(async () => button('立即学习')!.click());
    await act(() => answers(port, { says, held: ({ kind }) => kind === 'learn-now' }));
    expect(shut()).toEqual([true, true, true, true]);
    await settle();
    expect(all('[data-act="learn"] .switch, [data-act="web"] .switch').map((one) => one.getAttribute('disabled') !== null)).toEqual([false, false]);
  });

  it('what could not be done is told by what it was, with why in the window’s words', async () => {
    const [{ getState }, { answerFound, backLimb, cutLimb, dropWatch, learnNow, setLearning, stopLearning }] = await Promise.all([import('./store.ts'), import('./evolve.ts')]);
    await open('keep');
    const told = async (kind: string, why: string, does: () => Promise<unknown>): Promise<unknown> => {
      refuses = { [kind]: why };
      const done = does();
      await settle();
      expect([false, undefined]).toContain(await done);
      const { problem } = getState();
      return [problem?.what, problem?.why, problem?.raw];
    };
    const gone = 'that is not there any more';
    expect([
      await told('learn-now', 'what learning may use today is spent', learnNow),
      await told('learn-stop', 'sccode is closing', stopLearning),
      await told('limb-cut', 'it cannot be taken out here', () => cutLimb('tests')),
      await told('limb-back', 'it cannot be put back here', () => backLimb('old')),
      await told('watch-drop', gone, () => dropWatch('w1')),
      await told('found-answer', gone, () => answerFound('f1', true)),
      await told('found-answer', gone, () => answerFound('f1', false)),
      await told('learning-set', 'ENOSPC: no space left on device, write', () => setLearning({ on: false })),
    ]).toEqual([
      ['未能开始学习', '今天剩余的用量不足一次学习所需', []],
      ['未能停止学习', 'sccode 正在退出', []],
      ['未能裁剪', '该条目不能在此处裁剪', []],
      ['未能恢复', '该条目不能在此处恢复', []],
      ['未能移除', '该条目已不存在', []],
      ['未能采用', '该条目已不存在', []],
      ['未能忽略', '该条目已不存在', []],
      ['更改未生效', '磁盘空间不足', ['ENOSPC: no space left on device, write']],
    ]);
  });

  it('a service of an earlier version, which does not learn: when it can be had; the notes are looked after as before', async () => {
    learning = undefined;
    await open('keep');
    expect([switches(), place.querySelector('[data-act="tidy"]') !== null, place.querySelector('.ev-now')!.textContent, place.querySelector('.day-cap')]).toEqual([['自动记录 Agent 笔记 true'], true, '自行学习无法读取：sccode 后台更新后可用', null]);
  });

  it('what could not be read: why, and it can be tried again', async () => {
    refuses = { learning: 'settings.json is not valid JSON' };
    await open('keep');
    expect([place.querySelector('.ev-now')!.textContent, switches().length]).toEqual(['自行学习无法读取：settings.json 不是有效的 JSON重试', 1]);
    refuses = {};
    await press(button('重试'));
    expect([place.querySelector('.ev-now'), switches().length]).toEqual([null, 3]);
  });
});

describe('a way found, on the workbench', () => {
  const found: FoundView = { id: 'f1', name: '发布后自动截图', why: '在项目副本中试过', at: at(1), project: '/w/shop', from: [{ title: '页面截图', url: 'https://example.com/shots' }], session: 'S-out' };
  const draw = async (): Promise<void> => {
    const [{ GrowthOffers }, { evolve }] = await Promise.all([import('./offers.tsx'), import('./evolve.ts')]);
    await act(async () => root.render(null));
    evolve.set({ tree: undefined, busy: undefined });
    await act(async () => root.render(createElement(GrowthOffers)));
    await settle();
  };
  it('stands among the suggestions with its source; taken, it says so and leads to its branch', async () => {
    grown!.found = [found];
    await draw();
    expect([all('h3').map((one) => one.textContent), place.querySelector('.ev-pages button')!.textContent, all('.ev-sum dt').map((one) => one.textContent)]).toEqual([['建议'], '页面截图', ['来源']]);
    await press(button('采用'));
    expect([kinds('found-answer'), all('.g-offer').map((one) => one.textContent)]).toEqual([['found-answer'], ['已采用：发布后自动截图查看']]);
    // The skill it became has a name of its own.
    const { grove } = await import('./evolve.ts');
    grove.set({ wanted: undefined });
    await press(button('查看'));
    expect(grove.get().wanted).toBe('taken');
  });

  it('is nothing where nothing was found, or the service knows of none', async () => {
    await draw();
    expect(all('h3')).toEqual([]);
    grown = undefined;
    await draw();
    expect(all('h3')).toEqual([]);
  });
});
