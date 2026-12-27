/** What the page of skills and MCP servers does when the service behind the window does not answer as wished. */

import { describe, expect, it } from 'vitest';

import { answers, attach, eachAlone, type Asked } from './storekit.ts';

eachAlone();

const whole = { allow: 'service', tool: 'tracker' } as const;

describe('letting all the tools of a server run, and taking that back', () => {
  /** The rules are known to the window; from now on `rules` is answered with `wrong` when it says so. */
  const over = async (read: object = { rules: [] }) => {
    Object.assign(window, { sccode: { platform: 'linux', prefs: {}, about: { person: '/home/me' }, call: async () => undefined, on: () => () => {} } });
    const [page, { getState }] = [await import('./extending.ts'), await import('./store.ts')];
    const port = attach();
    await answers(port);
    page.extending.set({ rules: [whole] });
    const asked: Asked[] = [];
    const pressed = async (on: boolean, wrong: (request: Asked) => string | undefined): Promise<readonly Asked[]> => {
      const done = page.letWhole('tracker', on);
      await answers(port, { wrong: (request) => (asked.push(request), wrong(request)), said: { rules: read, 'add-rule': { rules: [whole] } } });
      await done;
      return asked.filter(({ kind }) => kind === 'rules' || kind === 'add-rule');
    };
    return { pressed, rules: () => page.extending.get().rules, problem: () => getState().problem };
  };

  it.each([false, true])('the rules cannot be read: said, and what is shown stays as it is (to let: %s)', async (on) => {
    const { pressed, rules, problem } = await over();
    expect(await pressed(on, ({ kind }) => (kind === 'rules' ? 'EACCES: permission denied, open rules.json' : undefined))).toHaveLength(1);
    expect(rules()).toEqual([whole]);
    expect(problem()).toMatchObject({ what: '更改未生效' });
  });

  it.each([false, true])('the file of the rules is broken: said with what is wrong in it, and nothing is written (to let: %s)', async (on) => {
    const { pressed, rules, problem } = await over({ rules: [], path: '/h/rules.json', problem: '/h/rules.json is not valid JSON: x' });
    expect(await pressed(on, () => undefined)).toHaveLength(1);
    expect(rules()).toEqual([whole]);
    expect(problem()).toMatchObject({ what: '更改未生效' });
  });

  it('read, and it is not there any more: shown so, and nothing is said', async () => {
    const { pressed, rules, problem } = await over();
    expect(await pressed(false, () => undefined)).toHaveLength(1);
    expect(rules()).toEqual([]);
    expect(problem()).toBeUndefined();
  });

  it('let: the rule is written', async () => {
    const { pressed, rules } = await over();
    expect((await pressed(true, () => undefined)).map(({ kind }) => kind)).toEqual(['rules', 'add-rule']);
    expect(rules()).toEqual([whole]);
  });
});
