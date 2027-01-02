/**
 * The members in the conversation (`crewtree.tsx`): a line grows to one as it is given its task, a light goes to it then
 * and with each step it begins, and back once it waits for the person or has ended, as that went; each once, and nothing for
 * what had happened before it was looked at. The lights themselves are `stagelines.ts`.
 */

import type { MemberView } from '@sccode/session/protocol';
import type { CallView } from '@sccode/session/transcript';
import { createElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { openPage, PageElement, type Page } from './pagekit.ts';
import { answers, attach, heard, type Port } from './storekit.ts';

/** The lights that were asked for: to or from whom, why they come back, and in how many ms. */
const { lit } = vi.hoisted(() => ({ lit: [] as string[] }));
vi.mock('./stagelines.ts', async (original) => ({
  ...(await original<object>()),
  stageLines: () => ({
    draw: () => undefined,
    close: () => undefined,
    light: (node: string, back = '', after = 0) => void lit.push(`${node} ${back}${back !== '' && after === 0 ? '' : ` ${String(Math.round(after))}`}`.replace('  ', ' ')),
  }),
}));
const lights = (): readonly string[] => lit.splice(0);
/** What came into sight: of whom, which part of it, in how many ms. */
let moves: string[] = [];
const moved = (): readonly string[] => moves.splice(0);

let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
/** `live`: the turn that gave the tasks is under way; `came`: the row they are in came while the conversation was in view. */
let draw: (calls: readonly CallView[], how?: { readonly live?: boolean; readonly came?: boolean }) => Promise<void>;
let leave: () => Promise<void>;

const now = (): string => new Date().toISOString();
const later = (ms: number): Promise<void> => act(async () => void vi.advanceTimersByTime(ms));
const call = (name: string, more: Partial<CallView> = {}): CallView => ({ id: name, tool: 'member', args: { name, task: `Look at ${name}.` }, nested: [], began: now(), ...more });
const member = (name: string, more: Partial<MemberView> = {}): MemberView => ({ session: `s-${name}`, name, call: name, task: `Look at ${name}.`, working: true, began: now(), steps: 0, tokens: 0, cached: 0, edited: [], lately: [], ...more });
const over = (one: MemberView, more: Partial<MemberView> = {}): MemberView => ({ ...one, working: false, ended: 'done', over: now(), ...more });
/** What the member came back with. */
const back = (name: string): Partial<CallView> => ({ result: { ok: true, ms: 1000, text: `Member ${name}: done, 2 steps.\n\nAll of it.`, session: `s-${name}` } });
const step = (id: string): MemberView['lately'][number] => ({ id, tool: 'read', args: { path: '/work/a.ts' }, nested: [], began: now() });
const told = (members: readonly MemberView[]): Promise<void> => act(async () => port.give({ notice: 'members', session: 'a', members, beside: 0 }));
const all = (selector: string): PageElement[] => page.root.querySelectorAll(selector);
const states = (): readonly string[] => all('.limb').map(({ dataset }) => `${dataset['member']!} ${dataset['state']!}`);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'], now: Date.UTC(2026, 0, 2) });
  page = openPage();
  PageElement.prototype.animate = function (_, { delay = 0 }) {
    const limb = this.closest('.limb');
    if (limb !== null) moves.push(`${limb.dataset['member']!} ${(this.getAttribute('class') ?? this.tagName).split(' ')[0]!} ${String(Math.round(delay))}`);
  };
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
  ({ act } = await import('react'));
  const { createRoot } = await import('react-dom/client');
  const { CrewTree } = await import('./crewtree.tsx');
  const { Came } = await import('./came.ts');
  port = attach();
  await answers(port);
  let root: ReturnType<typeof createRoot> | undefined;
  leave = async () => {
    await act(async () => root?.unmount());
    root = undefined;
  };
  draw = async (calls, { live = true, came = true } = {}) => {
    root ??= createRoot(page.root as never);
    await act(async () => root!.render(createElement(Came, { value: came }, createElement(CrewTree, { session: 'a', project: '/work', name: calls[0]!.id, calls, live }))));
  };
}, 60_000);
beforeEach(() => told([]));
afterEach(async () => {
  await leave();
  await later(2000);
  [lights(), moved()];
});
afterAll(() => {
  page.end();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('members given their tasks while the conversation is looked at', () => {
  it('a line grows to each, one after another, its row comes with it, and a light goes to it', async () => {
    await draw([call('Ada'), call('Bo'), call('Cy')]);
    // What comes down to the next (`limb-down`) is all but there as its corner (`limb-own`) begins: one line, not two pieces of it.
    expect(moved().filter((one) => / limb-(own|down) /.test(one))).toEqual(['Ada limb-own 0', 'Ada limb-down 30', 'Bo limb-own 110', 'Bo limb-down 140', 'Cy limb-own 220']);
    expect(lights()).toEqual(['Ada 0', 'Bo 140', 'Cy 280']);
    await told([member('Ada'), member('Bo'), member('Cy')]);
    await later(3000);
    expect([moved(), lights()]).toEqual([[], []]);
  });

  it('nor sooner after one another where they are told of one by one', async () => {
    await draw([call('Ada')]);
    await later(10);
    await draw([call('Ada'), call('Bo')]);
    expect(moved()).toEqual(['Ada limb-own 0', 'Ada branch-row 140', 'Ada branch-line 140', 'Ada limb-steps 140', 'Ada limb-down 20', 'Bo limb-own 100', 'Bo branch-row 240', 'Bo branch-line 240', 'Bo limb-steps 240']);
    expect(lights()).toEqual(['Ada 0', 'Bo 130']);
  });

  it('the first of them stays where it is as a second comes, and as all have ended', async () => {
    await draw([call('Ada')]);
    const [ada] = all('.limb');
    await later(1000);
    [moved(), lights()];
    await draw([call('Ada'), call('Bo')]);
    expect(all('.limb')[0]).toBe(ada);
    expect(moved()).toEqual(['Ada limb-down 0', 'Bo limb-own 80', 'Bo branch-row 220', 'Bo branch-line 220', 'Bo limb-steps 220']);
    await told([over(member('Ada')), over(member('Bo'))]);
    expect([all('.limb')[0], states()]).toEqual([ada, ['Ada done', 'Bo done']]);
  });

  it('the more there are, the closer they follow: of very many none waits longer than a moment', async () => {
    await draw(Array.from({ length: 15 }, (_, n) => call(`m${String(n)}`)));
    const inMs = (told: readonly string[]): readonly number[] => told.map((one) => Number(one.split(' ').at(-1)));
    const [grew, went] = [inMs(moved().filter((one) => one.includes('limb-own'))), inMs(lights())];
    expect([grew.length, grew.slice(0, 5), grew.at(-1)]).toEqual([15, [0, 110, 220, 275, 303], 330]);
    expect([went.length, went.slice(0, 5), went.at(-1)]).toEqual([15, [0, 140, 280, 350, 385], 420]);
  });

  it('of more than the conversation has room for, those that can be seen at its end come at once, not after the others', async () => {
    const size = (name: string, of: (one: PageElement) => number): void => void Object.defineProperty(PageElement.prototype, name, { configurable: true, get: function (this: PageElement) { return of(this); }, set: () => undefined });
    const nth = (one: PageElement): number => (one.parentNode?.childNodes ?? []).indexOf(one);
    // Fifteen of 40 each, and room for six of them.
    size('offsetHeight', () => 600);
    size('offsetTop', (one) => nth(one) * 40);
    page.root.setAttribute('class', 'chat');
    page.root['clientHeight'] = 240;
    await draw(Array.from({ length: 15 }, (_, n) => call(`m${String(n)}`)));
    expect(moved().filter((one) => one.includes('limb-own'))).toEqual(['m9 limb-own 80', 'm10 limb-own 110', 'm11 limb-own 220', 'm12 limb-own 275', 'm13 limb-own 303', 'm14 limb-own 316']);
    for (const name of ['offsetHeight', 'offsetTop']) delete PageElement.prototype[name];
    page.root.removeAttribute('class');
  });

  it('one that is not waited for: its call is answered before it is told of, which is no end of it', async () => {
    await draw([call('Ada')]);
    await draw([call('Ada', { result: { ok: true, text: 'Member Ada is working on it; you are told when it ends.', session: 's-Ada' } })]);
    expect(states()).toEqual(['Ada given']);
    await told([member('Ada')]);
    expect([lights(), states()]).toEqual([['Ada 0'], ['Ada running']]);
    await later(1000);
    await told([over(member('Ada'))]);
    expect([lights(), states()]).toEqual([['Ada done'], ['Ada done']]);
  });

  it('a second task to one that has ended is a line of its own', async () => {
    const [first, then] = [call('Ada', back('Ada')), { ...call('again'), args: { to: 'Ada', task: 'Look again.' } }];
    await draw([call('Ada')]);
    await told([over(member('Ada'))]);
    await draw([first]);
    await later(1000);
    [moved(), lights()];
    await told([member('Ada', { call: 'Ada', task: 'Look again.', latest: { who: 'lead', text: 'Look again.', joins: false } })]);
    await draw([first, then]);
    expect([moved().filter((one) => / limb-(own|down) /.test(one)), states()]).toEqual([['Ada limb-down 0', 'Ada limb-own 80'], ['Ada done', 'Ada running']]);
    expect(lights()).toEqual(['again 0']);
  });

  it('where less movement is asked for they are there, and nothing moves', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await draw([call('Ada'), call('Bo')]);
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    expect([moved(), states()]).toEqual([[], ['Ada running', 'Bo running']]);
  });
});

describe('members at work', () => {
  it('a light for each step, once; back as one has ended, also the last of them; none at rest', async () => {
    const [ada, bo] = [member('Ada'), member('Bo')];
    await draw([call('Ada'), call('Bo')]);
    await told([ada, bo]);
    lights();
    await told([{ ...ada, steps: 1, lately: [step('1')] }, bo]);
    expect(lights()).toEqual(['Ada 0']);
    await told([{ ...ada, steps: 1, tokens: 900, lately: [step('1')] }, { ...bo, tokens: 40 }]);
    await later(5000);
    expect(lights()).toEqual([]);
    await told([over(ada), bo]);
    expect(lights()).toEqual(['Ada done']);
    await later(1000);
    await told([over(ada), over(bo, { ended: 'failed' })]);
    expect(lights()).toEqual(['Bo failed']);
    await later(5000);
    expect([lights(), states()]).toEqual([[], ['Ada done', 'Bo failed']]);
  });

  it('several that end at once: a light back from each, one after another, as each of them ended', async () => {
    const [ada, bo, cy] = [member('Ada'), member('Bo'), member('Cy')];
    await draw([call('Ada'), call('Bo'), call('Cy')]);
    await told([ada, bo, cy]);
    await later(1000);
    lights();
    await told([over(ada), over(bo, { ended: 'failed' }), over(cy, { ended: 'stopped' })]);
    expect(lights()).toEqual(['Ada done', 'Bo failed 140', 'Cy stopped 280']);
  });

  it('waiting for the person: a light back once, and none as it goes on with the same step; none where it waited before it was looked at', async () => {
    const [ada, bo] = [member('Ada', { lately: [step('1')] }), member('Bo')];
    const asks = (question: number, kind: 'key' | 'answer'): Promise<void> => act(async () => port.give({ notice: 'question', question, session: 'a', member: 'Ada', kind, text: 'run: npm publish', at: now() }));
    const answered = (question: number): Promise<void> => act(async () => port.give({ notice: 'settled', session: 'a', question }));
    await told([ada, bo]);
    await draw([call('Ada'), call('Bo')], { came: false });
    lights();
    await asks(1, 'key');
    expect([lights(), states()]).toEqual([['Ada waiting'], ['Ada waiting', 'Bo running']]);
    await told([{ ...ada, tokens: 9 }, bo]);
    await answered(1);
    expect([lights(), states()]).toEqual([[], ['Ada running', 'Bo running']]);
    await later(1000);
    await asks(2, 'answer');
    expect(lights()).toEqual(['Ada waiting']);
    await leave();
    await draw([call('Ada'), call('Bo')], { came: false });
    await answered(2);
    expect(lights()).toEqual([]);
  });

  it('those at work before they are looked at stand there; from then on a light for what they do', async () => {
    const [ada, bo] = [member('Ada', { lately: [step('1')] }), member('Bo')];
    await told([ada, bo]);
    await draw([call('Ada'), call('Bo')], { came: false });
    expect([moved(), lights(), states()]).toEqual([[], [], ['Ada running', 'Bo running']]);
    await told([{ ...ada, lately: [step('1'), step('2')] }, bo]);
    expect(lights()).toEqual(['Ada 0']);
    await draw([call('Ada'), call('Bo'), call('Cy')], { came: false });
    expect([moved().filter((one) => /^Cy limb-(own|down) /.test(one)), lights()]).toEqual([['Cy limb-own 80'], ['Cy 0']]);
  });

  it('a step comes in under those before it; the first takes the place of the words over it, and none does again as they are opened', async () => {
    const [ada, rows] = [member('Ada'), (): readonly string[] => all('.lately li').map((one) => `${one.dataset['state'] ?? 'none yet'}${one.dataset['new'] === undefined ? '' : ', comes in'}`)];
    await draw([call('Ada')]);
    await told([ada]);
    expect(rows()).toEqual(['none yet']);
    await told([{ ...ada, lately: [step('1')] }]);
    expect(rows()).toEqual(['running']);
    await told([{ ...ada, lately: [step('1'), step('2')] }]);
    expect(rows()).toEqual(['running', 'running, comes in']);
    await leave();
    await draw([call('Ada')], { came: false });
    expect(rows()).toEqual(['running', 'running']);
  });

  it('as one ends its steps fold away as they were, and what came of it opens in their place', async () => {
    const ada = member('Ada', { steps: 1, lately: [step('1')] });
    const under = (): readonly string[] => [...all('.limb-steps').map((one) => `${one.dataset['over'] === undefined ? '' : 'over'}: ${one.textContent}`), ...all('.branch-said').map((one) => one.textContent)];
    await told([ada]);
    await draw([call('Ada')], { came: false });
    const [steps] = under();
    expect([steps, under()]).toEqual([expect.stringMatching(/^: .+a\.ts$/), [steps]]);
    await told([over(ada, { last: 'All of it.' })]);
    expect(under()).toEqual([`over${steps!}`, 'All of it.']);
    await later(240);
    expect(under()).toEqual(['over: ', 'All of it.']);
    // One that had ended before has none that fold away.
    await leave();
    await draw([call('Ada')], { came: false });
    expect(under()).toEqual(['All of it.']);
  });

  it('nothing of it is shown again as they are folded and opened, nor for one that came while they were folded', async () => {
    await draw([call('Ada'), call('Bo')]);
    await later(1000);
    [moved(), lights()];
    const press = async (): Promise<void> => {
      await act(async () => all('.crew-head')[0]!.click());
      await later(500);
    };
    await press();
    await draw([call('Ada'), call('Bo'), call('Cy')]);
    expect(all('.limb')).toHaveLength(0);
    await press();
    expect([states(), moved(), lights()]).toEqual([['Ada running', 'Bo running', 'Cy running'], [], []]);
  });

  it('how one ended is said in the same words, with the same dot, here, on the workbench and in the window of members', async () => {
    const [{ standing }, { dotOf, standsOf, wordOf }] = [await import('./members.tsx'), await import('./crewview.ts')];
    for (const ended of ['done', 'cut', 'stopped', 'budget', 'failed', 'lost'] as const) {
      const its = over(member('Ada'), { ended });
      const { word, dot } = standing(its, undefined);
      expect([ended, word, dot]).toEqual([ended, wordOf(standsOf(its, false)), dotOf(standsOf(its, false))]);
    }
  });

  it('they close as they open, the first time too', async () => {
    await draw([call('Ada'), call('Bo')]);
    const folds = (): readonly (string | null)[] => all('.step-fold').filter((one) => one.parentNode === all('.crew')[0]).map((one) => one.getAttribute('class'));
    expect(folds()).toEqual(['step-fold']);
    await act(async () => all('.crew-head')[0]!.click());
    expect(folds()).toEqual(['step-fold closes']);
    await later(500);
    await act(async () => all('.crew-head')[0]!.click());
    expect(folds()).toEqual(['step-fold opens']);
  });

  it('nor where the turn they were given their tasks in is over', async () => {
    await told([member('Ada')]);
    await draw([call('Ada', { result: { ok: true, text: 'Member Ada is working on it; you are told when it ends.', session: 's-Ada' } })], { live: false });
    expect([moved(), lights(), states()]).toEqual([[], [], ['Ada running']]);
  });
});
