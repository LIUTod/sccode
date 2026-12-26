/**
 * The window over the service of a released version, which stays until its work is done while the window is newer: every
 * page is drawn from what that version really answered (`home/format/kept`), and what it does not know is refused.
 */

import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { answersOf, VERSIONS } from '../../../../home/format/kept/open.ts';
import { openPage, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Asked, type Port } from './storekit.ts';

/** Each page, and words of the old answers that stand on it. */
const TOOLS = {
  changes: ['list.md'],
  turns: ['让成员核对清单'],
  members: ['核对 list.md 的三行'],
  jobs: [],
  files: [],
  budget: [],
  browser: [],
  skills: ['发布前的检查'],
  memory: ['发布分支是 release'],
  tasks: ['夜间检查', '整理笔记'],
  usage: ['shop', 'docs'],
  sessions: ['整理目录', '清单'],
  projects: ['shop', 'docs'],
  settings: [],
} as const;
const SETTINGS = { general: [], look: [], models: ['main', 'small'], permissions: ['pnpm test', 'rm -rf dist'], memory: [], data: [], about: [], keys: [], computer: ['Google Chrome'], connect: [] } as const;
const SAID: Readonly<Record<string, readonly string[]>> = {
  整理目录: ['half.txt', '每个文件夹放一份说明', '然后核对一遍'],
  建一个文件夹: ['mkdir drafts'],
  清单: ['第二行改成「贰」', '启动服务'],
};

describe.each(VERSIONS)('the window over the service of %s', (version) => {
  const service = answersOf(version, '/work');
  // It is at work; of what was not asked of it then, what it said the next day.
  const known = [...service.working, ...service.asked];
  const sessions = known.find((one) => one.kind === 'sessions')!.answer['sessions'] as readonly { readonly id: string; readonly title: string }[];
  const main = sessions.find(({ title }) => title === '清单')!.id;
  let page: Page;
  let port: Port;
  let place: PageElement;
  let act: (does: () => Promise<void>) => Promise<void>;

  /** What it answered to this, or to another of the same kind; undefined where it answered none. */
  function says(asked: Asked): object | undefined {
    const same = known.filter((one) => one.kind === asked.kind);
    const given = asked as unknown as Readonly<Record<string, unknown>>;
    const { answer } = same.find((one) => Object.entries(one.with ?? {}).every(([name, value]) => given[name] === value)) ?? same[0] ?? {};
    // A turn at work: the rest of it comes as it is written down.
    return asked.kind === 'open' && answer?.['running'] === true ? { ...answer, lines: linesOf(answer).slice(0, 3) } : answer;
  }
  const linesOf = (answer: Readonly<Record<string, unknown>>) => answer['lines'] as readonly object[];
  const does = (what: () => unknown): Promise<void> =>
    act(async () => {
      what();
      // What moves goes on for ever: a few frames, in which all has been asked and answered.
      for (let frames = 0; frames < 8; frames += 1) {
        await answers(port, { says });
        page.frame();
      }
    });
  const wrong: string[] = [];
  /** What could not be drawn, and which of the words are not there; of a small window, in it. */
  function look(where: string, words: readonly string[], within?: string): void {
    const all = within === undefined ? place.textContent : (place.querySelector(within)?.textContent ?? '');
    wrong.push(...place.querySelectorAll('.failure-said').map((said) => `${where}: ${said.textContent}`), ...words.filter((one) => !all.includes(one)).map((one) => `${where}: 「${one}」 is not there: ${all.slice(0, 200)}`));
  }

  beforeAll(async () => {
    vi.resetModules();
    page = openPage();
    heard.clear();
    Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
    // React says each part that could not be drawn there too.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    ({ act } = await import('react'));
    const [{ createRoot }, { App }] = [await import('react-dom/client'), await import('./app.tsx')];
    port = attach();
    place = document.createElement('div') as unknown as PageElement;
    page.root.appendChild(place);
    await does(() => createRoot(place as never).render(createElement(App)));
  }, 60_000);
  afterAll(() => {
    page.end();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('the first page, each session, every small window and every page of the settings are drawn', async () => {
    const [{ actions, BENCH }, { goTo }] = [await import('./store.ts'), await import('./settings/nav.ts')];
    const pressed = new Set<string>();
    look('the first page', ['整理目录', '清单']);
    for (const { id, title } of sessions) {
      await does(() => actions.open(id));
      const { answer } = known.find((one) => one.kind === 'open' && one.with?.['session'] === id)!;
      if (answer['running'] === true) await does(() => linesOf(answer).slice(3).forEach((line) => port.give({ notice: 'fact', session: id, line })));
      look(title, SAID[title] ?? []);
    }
    await does(() => service.told.forEach((one) => port.give(one)));
    for (const over of [main, BENCH]) {
      await does(() => actions.activate(over));
      for (const [tool, words] of Object.entries(TOOLS)) {
        await does(() => actions.togglePanel(tool as keyof typeof TOOLS));
        look(`${tool} over ${over}`, over === main ? words : [], `.is-${tool}`);
        if (tool === 'settings') {
          for (const [one, itsWords] of Object.entries(SETTINGS)) {
            await does(() => goTo(one as keyof typeof SETTINGS));
            look(`settings, ${one}`, itsWords, '.is-settings');
          }
          continue;
        }
        // Its own parts, and the ways it can be looked at.
        const parts = (): PageElement[] => place.querySelectorAll(`.is-${tool} [role="tab"], .is-${tool} [role="radio"]`);
        for (let at = 0; at < parts().length; at += 1) {
          const name = parts()[at]!.textContent;
          await does(() => parts()[at]!.click());
          pressed.add(`${tool}: ${name}`);
          look(`${tool} at ${name} over ${over}`, []);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(pressed.size).toBeGreaterThan(20);
  }, 60_000);
});
