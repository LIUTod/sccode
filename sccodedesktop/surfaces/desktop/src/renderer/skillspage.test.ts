/** The page of skills and MCP servers, drawn: which skill is in front while the list changes, and what is said of a server. */

import { createElement, Fragment } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ServiceTool, ServiceView, SkillView } from '@sccode/session/protocol';

import { openPage, PageElement as Kit, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Asked, type Port } from './storekit.ts';

let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
let place: PageElement;
let root: { render: (what: unknown) => void };
let asked: Asked[] = [];
/** What there is: `skill-set` and `skill-back` change it, as in the home. */
let skills: SkillView[] = [];
const AT = '2026-12-26T09:00:00.000Z';
const says = (request: Asked): object => {
  asked.push(request);
  const { kind, path, on, skill } = request as Asked & { readonly path?: string; readonly on?: boolean; readonly skill?: string };
  if (kind === 'skill-set') skills = skills.map((one) => (one.path !== path ? one : on === true ? (({ off: _off, ...rest }) => rest)(one) : { ...one, off: AT }));
  if (kind === 'skill-back') skills = skills.map((one) => (one.where !== `skills/${skill ?? ''}/` ? one : (({ aside: _aside, harm: _harm, ...rest }) => rest)(one)));
  if (kind === 'skills') return { skillList: skills, gone: [], kept: true, confined: true };
  if (kind === 'skill-open') return { skillOpened: { start: '# x', files: [], versions: [] } };
  if (kind === 'services') return { serviceList: { services: [], presets: [], confined: true } };
  if (kind === 'rules') return { rules: [] };
  return {};
};
const settle = (): Promise<void> => act(() => answers(port, { says }));
const button = (name: string): PageElement | undefined => place.querySelectorAll('button').find((one) => one.textContent.includes(name) || one.getAttribute('aria-label') === name);
const inFront = (): string | null | undefined => place.querySelector('.ext-one')?.getAttribute('data-of');
/** What follows from it is drawn before the next press. */
const press = (one: PageElement): Promise<void> => act(async () => one.click());

beforeAll(async () => {
  page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)), removeEventListener: () => {} });
  Object.assign(Kit.prototype, { checkVisibility: () => true });
  ({ act } = (await import('react')) as never);
  await import('./store.ts');
  port = attach();
  await answers(port);
  const { createRoot } = await import('react-dom/client');
  place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  root = createRoot(place as never) as never;
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(async () => {
  await settle();
  asked = [];
});

const skill = (name: string, more: Partial<SkillView> = {}): SkillView => ({ name, description: name, path: `/h/skills/${name}/SKILL.md`, where: `skills/${name}/`, place: 'home', by: 'agent', ...more }) as SkillView;
const setAside = { aside: AT, harm: { at: AT, id: 'a1', skill: 'broken', why: 'broke', used: { turns: 3, bad: 3 }, against: [1, 2, 3].map((turn) => ({ session: 's', turn, at: AT, why: ['broke'], broke: true })) } } as unknown as Partial<SkillView>;
const open = async (...there: SkillView[]): Promise<void> => {
  skills = there;
  const { extending } = await import('./extending.ts');
  const { Skills, SkillsHead } = await import('./windows/skills.tsx');
  await act(async () => root.render(null));
  extending.set({ part: 'skills', open: undefined, adding: false, skills: undefined, project: undefined });
  await act(async () => root.render(createElement(Fragment, {}, createElement(SkillsHead), createElement(Skills))));
  await settle();
};

describe('the skill in front, none having been chosen', () => {
  it('is the one the program took out of use; back in use, it is still in front', async () => {
    await open(skill('alpha'), skill('broken', setAside));
    expect(inFront()).toBe('broken');
    await press(button('恢复使用')!);
    await settle();
    expect(inFront()).toBe('broken');
  });

  it('its switch pressed twice: it stays in front, and no other one is switched', async () => {
    await open(skill('alpha'), skill('broken', setAside));
    const turn = (): PageElement => place.querySelector('.ext-one')!.querySelectorAll('button').find((one) => (one.getAttribute('aria-label') ?? '').startsWith('启用'))!;
    await press(turn());
    expect(inFront()).toBe('broken');
    await press(turn());
    await settle();
    expect(asked.filter((one) => one.kind === 'skill-set').map((one) => (one as unknown as { path: string }).path)).not.toContain('/h/skills/alpha/SKILL.md');
    expect(skills.find((one) => one.name === 'alpha')?.off).toBeUndefined();
  });

  it('stays in front when another comes before it in the list; opened again, the first one is', async () => {
    await open(skill('alpha'), skill('broken'));
    expect(inFront()).toBe('alpha');
    skills = [skill('alpha'), skill('broken', setAside)];
    await act(async () => port.give({ notice: 'turn', session: 's', running: false }));
    await settle();
    expect([asked.filter((one) => one.kind === 'skills').length, inFront()]).toEqual([2, 'alpha']);
    await open(...skills);
    expect(inFront()).toBe('broken');
  });
});

it('a skill gone to from elsewhere is shown, though a new one was being added when the window was last shut', async () => {
  await open(skill('alpha'), skill('beta'));
  await press(button('添加技能')!);
  const { Skills, SkillsHead } = await import('./windows/skills.tsx');
  const { showSkill } = await import('./panels.tsx');
  await act(async () => root.render(null));
  await act(async () => showSkill('/h/skills/beta/SKILL.md'));
  await act(async () => root.render(createElement(Fragment, {}, createElement(SkillsHead), createElement(Skills))));
  await settle();
  expect(inFront()).toBe('beta');
});

describe('the tools of a server', () => {
  const tool = (name: string, may: ServiceTool['may']): ServiceTool => ({ name, description: name, may });
  const groups = async (...tools: ServiceTool[]): Promise<readonly (readonly [string | null, string])[]> => {
    const { Tools } = await import('./windows/services.tsx');
    await act(async () => root.render(createElement(Tools, { tools })));
    return place.querySelectorAll('section').map((one) => [one.getAttribute('data-may'), one.querySelector('h4')!.textContent] as const);
  };
  it('one a rule lets run stands apart from those that are asked about', async () => {
    expect(await groups(tool('make', 'asks'), tool('comment', 'allowed'), tool('look', 'free'), tool('drop', 'never'))).toEqual([['free', '只读，自动允许1'], ['asks', '需要批准1'], ['allowed', '已允许1'], ['never', '已禁止（规则）1']]);
    expect(await groups(tool('make', 'allowed'), tool('comment', 'allowed'))).toEqual([['allowed', '已允许2']]);
  });
});

it('the address of a server is shown without the key that is in it, on pointing at it too', async () => {
  const { chainOf } = await import('./servicechain.ts');
  const { Chain } = await import('./windows/chain.tsx');
  const key = ['sk', 'live', '0123456789abcdefABCDEF0123'].join('-');
  const service = { name: 'search', line: 'https://mcp.example.com/mcp?api_key=•••', address: { url: `https://mcp.example.com/mcp?api_key=${key}` }, keys: [], state: 'ready', tools: [] } as unknown as ServiceView;
  await act(async () => root.render(createElement(Chain, { name: 'search', links: chainOf(service, undefined, true), calls: false })));
  const all = (one: PageElement): string => [...one.attributes.values(), one.textContent, ...one.children.map(all)].join('\n');
  expect(all(place)).toContain('api_key=•••');
  expect(all(place)).not.toContain(key);
});

it('the service behind the window went and is back: the lists are asked for again, while the window is open', async () => {
  const { extending, watch } = await import('./extending.ts');
  await act(async () => root.render(null));
  const shut = watch(undefined);
  await settle();
  extending.set({ services: { services: [{ name: 'tracker', line: 'x', keys: [], state: 'starting' } as unknown as ServiceView], presets: [], confined: true } });
  port = attach();
  await settle();
  expect(extending.get().services?.services).toEqual([]);
  shut();
  asked = [];
  port = attach();
  await settle();
  expect(asked.map((one) => one.kind)).not.toContain('services');
});
