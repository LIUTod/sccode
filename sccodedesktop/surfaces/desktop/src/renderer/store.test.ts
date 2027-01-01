/** The window's store against a service that answers when the test says so: sessions opened, closed and lost, and what is kept between launches. */

import { describe, expect, it, vi } from 'vitest';

import { answers, attach, eachAlone, heard, kept, opening, settle, type Asked } from './storekit.ts';

eachAlone();

/** `used`: the ones used last, the latest first. */
const opened = async (tabs: readonly string[], used = tabs): Promise<typeof import('./store.ts')> => {
  kept.set('sccode.window', JSON.stringify({ tabs, used }));
  return import('./store.ts');
};

describe('the tabs', () => {
  it('a session whose reading was cut off by the service coming back keeps its tab', async () => {
    const { getState } = await opened(['a', 'b']);
    const first = attach();
    await answers(first, { held: opening('a') });
    expect(first.asked.filter(opening('a'))).toHaveLength(1);
    const second = attach();
    await answers(second);
    expect(getState().tabs).toEqual(['a', 'b']);
    expect(Object.keys(getState().sessions).sort()).toEqual(['a', 'b']);
  });

  it('of many, the ones used last are read, and those at work, waiting or not in the list; another when it is gone to, or when something happens in it', async () => {
    const tabs = ['a', 'b', 'c', 'd', 'works', 'asks', 'gone', 'e'];
    const summary = (id: string) => ({ id, project: '/work', title: id, updated: '2026-01-01T00:00:00Z', running: id === 'works', turn: 1 });
    const { actions, getState } = await opened(tabs, ['e', 'elsewhere', 'b', 'c', 'a']);
    const port = attach();
    const read = (): string[] => Object.keys(getState().sessions).sort();
    const said = { sessions: { sessions: tabs.filter((id) => id !== 'gone').map(summary) }, questions: { questions: [{ session: 'asks', question: 'q', kind: 'answer', text: '?' }] } };
    await answers(port, { said, wrong: ({ kind, session }) => (kind === 'open' && session === 'gone' ? 'there is no session gone' : undefined) });
    expect(read()).toEqual(['asks', 'b', 'c', 'e', 'works']);
    expect(getState().tabs).toEqual(tabs.filter((id) => id !== 'gone'));
    actions.activate('a');
    await answers(port);
    expect(getState().sessions['a']?.lines).toHaveLength(2);
    // Its turn ended while the person was elsewhere.
    port.give({ notice: 'turn', session: 'd', running: false });
    await answers(port);
    expect(getState().sessions['d']).toMatchObject({ running: false, unread: true });
    // The service comes back: what was read is read again.
    actions.close('e');
    const second = attach();
    await answers(second, { said });
    expect(read()).toEqual(['a', 'asks', 'b', 'c', 'd', 'works']);
  });

  it('a session that is gone leaves them; one that cannot be read now stays, and says why when it is gone to', async () => {
    const { actions, BENCH, getState } = await opened(['gone', 'busy', 'c']);
    const port = attach();
    const wrong = ({ kind, session }: Asked): string | undefined => (kind !== 'open' ? undefined : session === 'gone' ? 'there is no session gone' : session === 'busy' ? 'another sccode (process 4 on here) is writing this session' : undefined);
    await answers(port, { wrong });
    expect(getState().tabs).toEqual(['busy', 'c']);
    expect(getState().problem).toBeUndefined();
    actions.activate('busy');
    await answers(port, { wrong });
    expect(getState().active).toBe(BENCH);
    expect(getState().tabs).toEqual(['busy', 'c']);
    expect(getState().problem).toMatchObject({ what: '未能打开会话', why: '另一个 sccode 正在使用此会话' });
    // Free again.
    actions.activate('busy');
    await answers(port);
    expect(getState().active).toBe('busy');
    expect(getState().sessions['busy']?.lines).toHaveLength(2);
    expect(getState().problem).toBeUndefined();
  });

  it('a session opened that cannot be read adds no tab, and says why', async () => {
    const { actions, getState } = await opened(['a']);
    const port = attach();
    await answers(port);
    const opening = actions.open('b');
    await answers(port, { wrong: () => 'another sccode (process 4 on here) is writing this session' });
    await opening;
    expect(getState().tabs).toEqual(['a']);
    expect(getState().problem).toMatchObject({ what: '未能打开会话' });
  });

  it('gone elsewhere while a session is read: it gets its tab, and the page stays where the person went', async () => {
    const { actions, BENCH, getState } = await opened(['a']);
    const port = attach();
    await answers(port);
    actions.activate('a');
    const opening = actions.open('b');
    actions.activate(BENCH);
    await answers(port);
    await opening;
    expect(getState().tabs).toEqual(['a', 'b']);
    expect(getState().active).toBe(BENCH);
    // Pressed again where one is already.
    const again = actions.open('c');
    actions.activate(BENCH);
    await answers(port);
    await again;
    expect(getState().active).toBe(BENCH);
  });

  describe('a long one, opened from elsewhere than its tab', () => {
    const lines = [{ line: 0, at: '2026-01-01T00:00:00Z', kind: 'session', project: '/work' }, { line: 1, at: '2026-01-01T00:00:01Z', kind: 'turn-start' }];
    const summary = { id: 'long', project: '/work', title: 'long', updated: '2026-01-01T00:00:00Z', running: false, turn: 1 };
    /** Its last turns first, then parts; `broken`: the parts cannot be read. */
    const says = (broken = false) => (request: Asked & { readonly inParts?: boolean }): object | undefined =>
      request.kind === 'sessions' ? { sessions: [summary] }
      : request.kind === 'questions' ? { questions: [] }
      : request.kind === 'projects' ? { projects: [] }
      : request.kind === 'record' ? (broken ? undefined : { part: lines, more: false })
      : request.kind !== 'open' ? {}
      : request.inParts === true ? { glance: { project: '/work', lines } }
      : broken ? undefined
      : { session: request.session, lines: [], had: 2, running: false, mode: 'careful', model: 'm', window: 1 };
    const rest = ({ kind }: Asked): boolean => kind === 'record';
    const begun = async (shows = true) => {
      vi.stubGlobal('requestAnimationFrame', () => 0);
      const store = await opened([]);
      store.onEnd(() => shows);
      const port = attach();
      await answers(port, { says: says() });
      /** Answers until it is over: the rest is asked for once its last turns were drawn. */
      const finish = async (opening: Promise<unknown>, broken = false): Promise<void> => {
        let over = false;
        void opening.finally(() => (over = true));
        while (!over) await answers(port, { says: says(broken) });
      };
      return { ...store, port, finish };
    };

    it('is in front as its last turns are there, and stays there as all of it comes', async () => {
      const { actions, finish, getState, port } = await begun();
      const opening = actions.open('long');
      await answers(port, { says: says(), held: rest });
      expect([getState().active, getState().tabs, getState().sessions['long']]).toEqual(['long', ['long'], undefined]);
      await finish(opening);
      expect([getState().active, getState().sessions['long']?.lines.length]).toEqual(['long', 2]);
    });
    it('gone elsewhere before its last turns came, or after: the page stays where the person went', async () => {
      const { actions, BENCH, finish, getState, port } = await begun();
      const first = actions.open('long');
      actions.activate(BENCH);
      await answers(port, { says: says(), held: rest });
      expect(getState().active).toBe(BENCH);
      const again = actions.open('long');
      expect(getState().active).toBe('long');
      actions.activate(BENCH);
      await finish(Promise.all([first, again]));
      expect([getState().active, getState().sessions['long']?.lines.length]).toEqual([BENCH, 2]);
    });
    it('that cannot be read after all is left again, said once, and keeps no tab', async () => {
      const { actions, BENCH, finish, getState, port } = await begun();
      const opening = actions.open('long');
      await answers(port, { says: says(), held: rest });
      expect(getState().active).toBe('long');
      await finish(opening, true);
      expect([getState().active, getState().tabs]).toEqual([BENCH, []]);
      expect(getState().problem).toMatchObject({ what: '未能打开会话' });
    });
    it('whose end is not what is gone to comes to the front with all of it', async () => {
      const { actions, BENCH, finish, getState, port } = await begun(false);
      const opening = actions.open('long');
      await answers(port, { says: says(), held: rest });
      expect(getState().active).toBe(BENCH);
      await finish(opening);
      expect(getState().active).toBe('long');
    });
  });

  it('several opened at once: the last asked for ends in front, whichever is read first', async () => {
    const { actions, getState } = await opened([]);
    const port = attach();
    await answers(port);
    const all = Promise.all(['a', 'b'].map((id) => actions.open(id)));
    await answers(port, { held: opening('a') });
    expect(getState().active).toBe('b');
    await answers(port);
    await all;
    expect([getState().tabs, getState().active]).toEqual([['a', 'b'], 'b']);
  });

  it('a tab closed while its session is read stays closed, and is read again when it is opened again', async () => {
    const { actions, BENCH, getState } = await opened(['a']);
    const port = attach();
    await answers(port, { held: opening('a') });
    // The one the row begins with, and one the person opens.
    actions.close('a');
    void actions.open('b');
    actions.close('b');
    await answers(port);
    expect(getState()).toMatchObject({ tabs: [], active: BENCH });
    expect(Object.keys(getState().sessions)).toEqual([]);
    void actions.reopen();
    void actions.reopen();
    await answers(port);
    expect([...getState().tabs].sort()).toEqual(['a', 'b']);
    expect(Object.keys(getState().sessions).sort()).toEqual(['a', 'b']);
    expect(getState().active).toBe('a');
  });

  it('a session opened in the middle of an answer shows it from its beginning, and goes on from there', async () => {
    const { getState } = await opened(['a']);
    const port = attach();
    await answers(port, { said: { open: { running: true, live: { text: 'Hello, ', thought: 'hmm' } } } });
    expect(getState().sessions['a']).toMatchObject({ live: 'Hello, ', liveThought: 'hmm' });
    port.give({ notice: 'live', session: 'a', live: { kind: 'delta', part: { type: 'text', text: 'world' } } });
    expect(getState().sessions['a']?.live).toBe('Hello, world');
  });

  it('a new session is of the project in front, read or not yet; on the workbench, of the one worked in last', async () => {
    const { actions, BENCH, getState } = await opened(['a', 'b', 'copy'], ['a']);
    const port = attach();
    const said = {
      sessions: { sessions: [{ id: 'b', project: '/other', title: 'b', updated: '2026-01-01T00:00:00Z', running: false, turn: 1 }, { id: 'copy', project: '/copies/1', belongs: '/its', title: 'copy', updated: '2026-01-01T00:00:00Z', running: false, turn: 1 }] },
      projects: { projects: [{ path: '/latest', last: '2026-01-02T00:00:00Z', there: true }, { path: '/work', last: '2026-01-01T00:00:00Z', there: true }] },
    };
    const waits = ({ kind, session }: Asked): boolean => kind === 'open' && (session === 'b' || session === 'copy');
    await answers(port, { said, held: waits });
    const asked = async (): Promise<unknown> => {
      const made = actions.newSession();
      await settle();
      const request = port.asked.find((one) => one.kind === 'open' && one.session === undefined);
      await answers(port, { said, held: waits, wrong: ({ kind }) => (kind === 'open' ? 'not now' : undefined) });
      await made;
      return (request as { project?: string } | undefined)?.project;
    };
    expect(getState().active).toBe(BENCH);
    expect(await asked()).toBe('/latest');
    actions.activate('a');
    expect(await asked()).toBe('/work');
    // In front and not read yet: what the list says of it; a copy is its project's.
    actions.activate('b');
    expect(await asked()).toBe('/other');
    actions.activate('copy');
    expect(await asked()).toBe('/its');
  });

  it('those of one project stand together: kept from before they did, opened, begun, closed and opened again; the others keep their order', async () => {
    const { actions, getState } = await opened(['a1', 'b1', 'a2'], ['a1']);
    const port = attach();
    const one = (id: string) => ({ id, project: `/${id[0]!}`, title: id, updated: '2026-01-01T00:00:00Z', running: false, turn: 1 });
    const said = { sessions: { sessions: ['a1', 'a2', 'a3', 'b1', 'b2', 'c1'].map(one) } };
    const row = (): string => getState().tabs.join(' ');
    // What the record says it is of is what the list says: `usual` has every one in `/work`.
    const lines = (id: string): Record<string, object> => ({ open: { session: id, lines: [{ line: 0, at: '2026-01-01T00:00:00Z', kind: 'session', project: `/${id[0]!}` }] } });
    await answers(port, { said, held: ({ kind }) => kind === 'open' });
    expect(row()).toBe('a1 a2 b1');
    await answers(port, { said: { ...said, ...lines('a1') } });
    const open = async (id: string): Promise<void> => {
      void actions.open(id);
      await answers(port, { said: lines(id) });
    };
    await open('b2');
    expect(row()).toBe('a1 a2 b1 b2');
    await open('c1');
    await open('a3');
    expect(row()).toBe('a1 a2 a3 b1 b2 c1');
    const begun = actions.newSession('/b');
    await answers(port, { said: lines('b3') });
    await begun;
    expect(row()).toBe('a1 a2 a3 b1 b2 b3 c1');
    actions.close('a2', 'b1');
    await answers(port);
    expect(row()).toBe('a1 a3 b2 b3 c1');
    for (const id of ['a2', 'b1']) {
      const back = actions.reopen();
      await answers(port, { said: lines(id) });
      await back;
    }
    expect(row()).toBe('a1 a2 a3 b1 b2 b3 c1');
    expect(getState().active).toBe('b1');
  });

  it('the one that comes to the front as another is closed is read if it was not yet, and what is new in it is seen', async () => {
    const summary = (id: string) => ({ id, project: '/work', title: id, updated: '2026-01-01T00:00:00Z', running: false, turn: 1 });
    const tabs = ['a', 'b', 'c', 'd', 'e', 'f'];
    const { actions, getState } = await opened(tabs, ['f', 'a', 'b']);
    const port = attach();
    const said = { sessions: { sessions: tabs.map(summary) } };
    await answers(port, { said });
    actions.activate('f');
    expect(getState().sessions['e']).toBeUndefined();
    actions.close('f');
    await answers(port, { said });
    expect(getState().active).toBe('e');
    expect(getState().sessions['e']?.lines).toHaveLength(2);

    vi.stubGlobal('document', { hasFocus: () => true });
    actions.activate('b');
    port.give({ notice: 'turn', session: 'a', running: true });
    port.give({ notice: 'turn', session: 'a', running: false, end: { reason: 'done' } });
    expect(getState().sessions['a']?.unread).toBe(true);
    actions.close('b');
    expect(getState()).toMatchObject({ active: 'a', sessions: { a: { unread: false } } });
    // One closed behind it changes nothing in front.
    const asked = port.asked.length;
    actions.close('d');
    expect(port.asked.slice(asked).map((one) => one.kind)).toEqual(['close']);
  });

  it('a session asked for twice is read once', async () => {
    const { actions } = await opened(['a', 'b']);
    const port = attach();
    await answers(port, { held: opening('a') });
    actions.activate('a');
    await settle();
    expect(port.asked.filter(opening('a'))).toHaveLength(1);
  });
});

describe('what is kept between launches', () => {
  const quit = (inFront: boolean): void => {
    vi.stubGlobal('document', { hasFocus: () => inFront });
    for (const listener of heard.get('beforeunload') ?? []) listener({});
  };
  const now = (): { readonly tabs: readonly string[]; readonly seen?: string } => JSON.parse(kept.get('sccode.window') ?? '{}') as never;

  it('closing the window writes down that the person was there until then, and the last change to the row', async () => {
    const { actions } = await opened(['a', 'b']);
    await answers(attach());
    actions.close('b');
    quit(true);
    expect(now().tabs).toEqual(['a']);
    expect(Date.now() - Date.parse(now().seen ?? '')).toBeLessThan(5000);
  });

  it('closed while another window is in front, the row is written down and the time they left stays', async () => {
    kept.set('sccode.window', JSON.stringify({ tabs: ['a', 'b'], seen: '2026-01-01T00:00:00.000Z' }));
    const { actions } = await import('./store.ts');
    await answers(attach());
    actions.close('b');
    quit(false);
    expect(now()).toMatchObject({ tabs: ['a'], seen: '2026-01-01T00:00:00.000Z' });
  });
});

describe('the model', () => {
  const models = (usual: string, ...names: readonly string[]) => ({ settings: { default: usual, models: Object.fromEntries(names.map((name) => [name, { protocol: 'openai', model: `m${name}`, hasKey: true }])) } });
  const changes = (port: ReturnType<typeof attach>) => port.asked.filter(({ kind }) => kind === 'connections').map((one) => (one as unknown as { change: object }).change);
  const window = (more: object): void => void kept.set('sccode.window', JSON.stringify({ tabs: [], used: [], ...more }));
  const saved = (): { defaults: object } => JSON.parse(kept.get('sccode.window')!) as { defaults: object };
  /** A new session as the service opens it: nothing done in it. */
  const fresh = (id: string, head: object = {}, model = 'a (ma)') => ({ session: id, lines: [{ line: 0, at: '2026-01-01T00:00:00Z', kind: 'session', project: '/work', from: null, ...head }], running: false, mode: 'ask', model, window: 1000 });

  it('of new sessions is the settings\u2019 default: chosen on the workbench it is changed there, and no copy is kept', async () => {
    window({ defaults: { mode: 'careful' } });
    const { actions, BENCH, getState } = await import('./store.ts');
    const port = attach();
    await answers(port, { said: { settings: models('a', 'a', 'b') } });
    const chosen = actions.choose('model', 'b', BENCH);
    await settle();
    expect(changes(port)).toEqual([{ default: 'b' }]);
    await answers(port, { said: { connections: models('b', 'a', 'b') } });
    await chosen;
    expect(getState().settings?.default).toBe('b');
    expect(getState().defaults).not.toHaveProperty('model');
  });

  it('a copy an earlier version kept is taken over once when it is still there, and gone either way', async () => {
    for (const [old, asked] of [['b', [{ default: 'b' }]], ['a', []], ['gone', []]] as const) {
      vi.resetModules();
      window({ defaults: { model: old, thinking: 'high', mode: 'ask' } });
      const { getState } = await import('./store.ts');
      const port = attach();
      const at = answers(port, { held: ({ kind }) => kind === 'connections', said: { settings: models('a', 'a', 'b') } });
      await at;
      expect(changes(port), old).toEqual(asked);
      await answers(port, { said: { settings: models('b', 'a', 'b'), connections: models('b', 'a', 'b') } });
      expect(getState().defaults, old).toEqual({ thinking: 'high', mode: 'ask' });
      await new Promise((done) => setTimeout(done, 320));
      expect(saved().defaults, old).toEqual({ thinking: 'high', mode: 'ask' });
    }
  });

  it('one that cannot be judged yet, the settings not readable: kept until they are', async () => {
    window({ defaults: { model: 'b', mode: 'ask' } });
    const { getState } = await import('./store.ts');
    const port = attach();
    await answers(port, { said: { settings: { settings: { default: '', models: {}, problem: 'not valid JSON' } } } });
    expect(changes(port)).toEqual([]);
    expect(getState().defaults).toMatchObject({ model: 'b' });
  });

  it('what new sessions start with is not put on one carried on from another', async () => {
    window({ defaults: { thinking: 'high', mode: 'trust' }, tabs: ['new', 'fork'], used: ['new', 'fork'] });
    await import('./store.ts');
    const port = attach();
    const asked: string[] = [];
    const chosen = ({ kind, session }: Asked): undefined => void (['model', 'thinking', 'mode'].includes(kind) && asked.push(`${kind} ${session!}`));
    const heads: Record<string, object> = { new: {}, fork: { from: { session: 'x', turn: 2 } } };
    for (let left = 40; left > 0; left -= 1) {
      const at = port.asked.findIndex(({ kind }) => kind === 'open');
      if (at >= 0) {
        const [{ id, session }] = port.asked.splice(at, 1) as [Asked];
        port.give({ id, ok: true, ...fresh(session!, heads[session!]) });
      }
      await answers(port, { held: ({ kind }) => kind === 'open', wrong: chosen, said: { settings: models('a', 'a') } });
    }
    expect(asked).toEqual(['thinking new', 'mode new']);
  });

  it('what the person chooses in a new session while it is being given what new ones start with stays; pressed to and fro, the last holds', async () => {
    window({ defaults: { thinking: 'high', mode: 'careful' } });
    const { actions, getState } = await import('./store.ts');
    const port = attach();
    const asked: string[] = [];
    const said = { settings: models('a', 'a'), open: fresh('new') };
    const heard = (one: Asked): undefined => void (['thinking', 'mode'].includes(one.kind) && asked.push(`${one.kind} ${String((one as { mode?: string }).mode ?? (one as { level?: string }).level)}`));
    await answers(port, { said });
    const made = actions.newSession('/work');
    // The service is slow to take the first of them: they press the permission meanwhile, more than once.
    await answers(port, { said, held: ({ kind }) => kind === 'thinking' || kind === 'mode', wrong: heard });
    const pressed = ['ask', 'trust', 'careful', 'trust'].map((mode) => actions.choose('mode', mode));
    await answers(port, { said, wrong: heard });
    await Promise.all([made, ...pressed]);
    // The window's own first, then theirs in the order they were pressed.
    expect(asked.filter((one) => one.startsWith('mode'))).toEqual(['mode careful', 'mode ask', 'mode trust', 'mode careful', 'mode trust']);
    expect(asked.filter((one) => one.startsWith('thinking'))).toEqual(['thinking high']);
    expect(getState().sessions['new']).toMatchObject({ mode: 'trust', thinking: 'high' });
  });

  it('taken away: the next words open the choice, and nothing goes out', async () => {
    const { actions, BENCH, getState, modelIn } = await opened(['a']);
    const port = attach();
    await answers(port, { said: { settings: models('', 'b', 'c') } });
    actions.activate('a');
    expect(modelIn(getState(), 'a')).toEqual({ name: 'main', gone: true });
    expect(await actions.send('Hello.')).toBe(false);
    expect(getState().pop).toBe('model');
    actions.setPop(undefined);
    actions.activate(BENCH);
    expect(modelIn(getState(), BENCH)).toEqual({ name: '', gone: true });
    // Nothing is said from the workbench: there is no session to say it in.
    expect(await actions.send('Hello.')).toBe(false);
    expect(getState().pop).toBe(undefined);
    expect(port.asked.filter(({ kind }) => kind !== undefined)).toEqual([]);
  });

  it('changed by the service: the window follows the record', async () => {
    const { getState } = await opened(['a']);
    const port = attach();
    await answers(port, { said: { settings: models('b', 'b') } });
    port.give({ notice: 'fact', session: 'a', line: { line: 2, at: '2026-01-01T00:00:02Z', kind: 'set', what: 'model', to: 'b (mb) thinking=low', by: 'app' } });
    expect(getState().sessions['a']).toMatchObject({ model: 'b (mb)', thinking: 'low' });
  });

  it('one whose window the conversation is over is there at the press, and nothing is said of it', async () => {
    const { actions, getState } = await opened(['a']);
    const port = attach();
    await answers(port, { said: { settings: models('main', 'main', 'b') } });
    const chosen = actions.choose('model', 'b', 'a');
    await settle();
    await answers(port, { said: { model: { window: 500 } } });
    await chosen;
    expect(getState().sessions['a']).toMatchObject({ model: expect.stringMatching(/^b /) as string, window: 500 });
    expect([getState().message, getState().problem]).toEqual([undefined, undefined]);
  });
});

describe('the permission new sessions begin in', () => {
  let made = 0;
  /** Opened with this default; the service opens new ones in `ask`, and says what was asked of it. */
  const began = async (mode: string, more: object = {}) => {
    kept.set('sccode.window', JSON.stringify({ tabs: [], used: [], defaults: { mode, ...more } }));
    return window();
  };
  const window = async () => {
    vi.resetModules();
    const store = await import('./store.ts');
    const port = attach();
    await answers(port);
    /** A new session of a project: what its permission shows as it comes to the front, and what it has when all was answered. */
    const fresh = async (project: string, head: object = {}, more: object = {}): Promise<{ readonly id: string; readonly shown: readonly unknown[]; readonly told: readonly unknown[] }> => {
      const id = `${project}#${String((made += 1))}`;
      const shown: unknown[] = [];
      const told: unknown[] = [];
      const off = store.subscribe(() => ((its) => its !== undefined && shown.at(-1) !== its.mode && shown.push(its.mode))(store.getState().sessions[id]));
      const begun = store.actions.newSession(project);
      await answers(port, { said: { open: { session: id, lines: [{ line: 0, at: '2026-01-01T00:00:00Z', kind: 'session', project, from: null, ...head }], running: false, mode: 'ask', model: 'main (m)', window: 1000, ...more } }, wrong: (one) => void (one.kind === 'mode' && told.push((one as unknown as { mode: string }).mode)) });
      await begun;
      off();
      return { id, shown, told };
    };
    const press = async (mode: string, session?: string, wrong?: string): Promise<void> => {
      const pressed = store.actions.choose('mode', mode, session);
      await answers(port, { wrong: () => wrong });
      await pressed;
    };
    const begins = async (project: string, head?: object, more?: object): Promise<unknown> => (await fresh(project, head, more)).shown;
    return { ...store, port, fresh, press, begins };
  };

  it('is what the person last chose in a session of that project, from the first moment it is seen; another project’s is the default; kept as the window is opened again', async () => {
    const { press, fresh, begins } = await began('careful');
    expect(await fresh('/work')).toMatchObject({ shown: ['careful'], told: ['careful'] });
    await press('ask');
    expect(await fresh('/work')).toMatchObject({ shown: ['ask'], told: [] });
    expect(await begins('/other')).toEqual(['careful']);
    // To and fro: the last holds.
    const one = (await fresh('/work')).id;
    await Promise.all(['careful', 'ask', 'careful', 'ask', 'careful', 'ask'].map((mode) => press(mode, one)));
    expect(await begins('/work')).toEqual(['ask']);
    // Written down at the press: a window gone the next moment has it.
    const again = await window();
    expect(await again.begins('/work')).toEqual(['ask']);
    expect(await again.begins('/other')).toEqual(['careful']);
  });

  it('full access is for that session alone: the next begins in the tier before it, unless full access is the default', async () => {
    const { press, begins } = await began('careful');
    await begins('/work');
    await press('trust');
    expect(await begins('/work')).toEqual(['ask']);
    const open = await began('trust');
    await open.begins('/work');
    await open.press('careful');
    expect(await open.begins('/work')).toEqual(['careful']);
    await open.press('trust');
    expect(await open.begins('/work')).toEqual(['trust']);
  });

  it('a default chosen later holds for every project', async () => {
    const { actions, port, press, begins, BENCH } = await began('careful');
    await begins('/work');
    await press('ask');
    await press('trust', BENCH);
    expect(await begins('/work')).toEqual(['trust']);
    await press('careful', BENCH);
    expect(await begins('/work')).toEqual(['careful']);
    // And what is chosen in a session after that, for its project again.
    await press('ask');
    expect([await begins('/work'), await begins('/other')]).toEqual([['ask'], ['careful']]);
    // Also where the service takes the one of a session only after it.
    const pressed = actions.choose('mode', 'ask');
    await press('careful', BENCH);
    await answers(port);
    await pressed;
    expect(await begins('/work')).toEqual(['careful']);
  });

  it('what the program sets, what was not taken, and what is chosen for a scheduled run, where sccode learns and in a member’s are not the person’s choice for the project', async () => {
    const { actions, port, fresh, press, begins, getState } = await began('careful');
    const { id } = await fresh('/work');
    await press('ask', id, 'the disk is full');
    expect(getState().sessions[id]?.mode).toBe('careful');
    const goal = actions.setGoal('Green.', {}, true, id);
    await answers(port, { said: { goal: { goal: {}, mode: 'ask' } } });
    await goal;
    expect(getState().sessions[id]?.mode).toBe('ask');
    port.give({ notice: 'fact', session: id, line: { line: 1, at: '2026-01-01T00:00:01Z', kind: 'set', what: 'permission', to: 'ask', by: 'app' } });
    const apart = actions.beginApart('/work', 'Look.', 'ask');
    await answers(port, { said: { open: { session: 'apart', lines: [{ line: 0, at: '2026-01-01T00:00:00Z', kind: 'session', project: '/work', from: null }], mode: 'careful' } } });
    await apart;
    const summary = { project: '/work', title: 'x', updated: '2026-01-01T00:00:00Z', running: false, turn: 1 };
    for (const [run, more] of [['nightly', { titleBy: 'schedule' }], ['renamed', { titleBy: 'person', last: { n: 1, by: 'schedule', state: 'done', at: '2026-01-01T00:00:00Z' } }], ['learns', { learning: true }]] as const) {
      port.give({ notice: 'listed', session: run, summary: { id: run, ...summary, ...more } });
      await press('ask', run);
    }
    const member = actions.open('member');
    await answers(port, { said: { open: { session: 'member', member: { lead: id, name: 'api' } } } });
    await member;
    await press('ask', 'member');
    expect(await begins('/work')).toEqual(['careful']);
  });

  it('one the service does not take is not shown as if it had been', async () => {
    const { actions, port, getState } = await began('careful');
    const begun = actions.newSession('/work');
    await answers(port, { said: { open: { session: 'new', lines: [{ line: 0, at: '2026-01-01T00:00:00Z', kind: 'session', project: '/work', from: null }], mode: 'ask' } }, wrong: ({ kind }) => (kind === 'mode' ? 'the disk is full' : undefined) });
    await begun;
    expect(getState().sessions['new']?.mode).toBe('ask');
    expect(getState().problem).toMatchObject({ what: '未能更改权限' });
  });

  it('a copy made for a session is its project’s; a folder renamed since keeps its own; a session chosen on the workbench counts like one in a tab', async () => {
    const { begins, press, port, getState } = await began('careful');
    await begins('/home/.sccode/copies/work-1', { copy: { of: '/work', branch: 'b', base: 'c' } });
    await press('ask');
    expect(await begins('/work')).toEqual(['ask']);
    expect(await begins('/home/.sccode/copies/work-2', { copy: { of: '/work', branch: 'b2', base: 'c' } })).toEqual(['ask']);
    expect(await begins('/store', {}, { formerly: ['/shop', '/work'] })).toEqual(['ask']);
    expect(getState().defaults.modes).toEqual({ '/store': 'ask' });
    // One chosen by the new path holds, also where it is the default.
    await press('careful');
    expect(await begins('/store', {}, { formerly: ['/shop', '/work'] })).toEqual(['careful']);
    port.give({ notice: 'listed', session: 'listed', summary: { id: 'listed', project: '/far', title: 'x', updated: '2026-01-01T00:00:00Z', running: false, turn: 1 } });
    await press('ask', 'listed');
    expect(await begins('/far')).toEqual(['ask']);
  });
});

describe('questions of the model', () => {
  const put = (question: number, more: object = {}): object => ({ notice: 'question', question, session: 'a', kind: 'answer', text: `question ${String(question)}`, ...more });

  it('those of one step are told of once, a key and a member’s each by itself', async () => {
    const said: string[] = [];
    const { getState } = await opened(['a']);
    vi.stubGlobal('document', { hasFocus: () => false });
    vi.stubGlobal('Notification', class { constructor(_title: string, { body }: { readonly body: string }) { said.push(body); } });
    const port = attach();
    await answers(port);
    for (const notice of [put(1), put(2), put(3, { member: 'api' }), put(4), put(5, { kind: 'key', text: 'run: ls' })]) port.give(notice);
    expect(getState().questions).toHaveLength(5);
    expect(said).toEqual(['待回答：question 1', '待回答：question 3', '待批准：运行命令 ls']);
  });

  it('what was written for one that is over without it goes to its session’s input; sent, it does not', async () => {
    const { actions, getState } = await opened(['a', 'b']);
    const { give, givenTo } = await import('./answering.ts');
    const { draftOf } = await import('./inputs.ts');
    vi.stubGlobal('document', { hasFocus: () => true });
    const port = attach();
    await answers(port);
    actions.activate('a');
    for (const notice of [put(1), put(2, { session: 'b' }), put(3), put(4, { session: 'b' }), put(5)]) port.give(notice);
    const [one, two, three, four, five] = getState().questions;
    give(one!, { chosen: [], words: 'the first' });
    give(two!, { chosen: ['x'], words: 'the second' });
    give(three!, { chosen: ['x'], words: 'sent' });
    give(five!, { chosen: [], words: 'the fifth' });
    // Answered from here: what follows is no news.
    actions.giveAnswer(3, ['x'], undefined, 'sent');
    port.give({ notice: 'settled', question: 3 });
    expect(port.asked.find((request) => request.kind === 'answer')).toMatchObject({ question: 3, value: ['x'], words: 'sent' });
    expect(draftOf('a').text).toBe('');
    // Stopped, or answered in another window.
    port.give({ notice: 'settled', question: 1 });
    port.give({ notice: 'settled', question: 2 });
    port.give({ notice: 'settled', question: 5 });
    expect(draftOf('a').text).toBe('the first\nthe fifth');
    expect(draftOf('b').text).toBe('the second');
    expect(givenTo(one!)).toEqual({ chosen: [], words: '' });
    // Gone while the service was away.
    give(four!, { chosen: [], words: 'the fourth' });
    await answers(attach());
    expect(getState().questions).toEqual([]);
    expect(draftOf('b').text).toBe('the second\nthe fourth');
  });
});

describe('something for a session no tab has', () => {
  it('is asked of it where it is open; closed since, it is opened in the service for it, gets no tab, and closes there after', async () => {
    const { actions, getState } = await opened(['a']);
    const port = attach();
    await answers(port);
    const open = new Set(['a']);
    const over: string[] = [];
    const held = ({ kind, session }: Asked): boolean => {
      if (session !== undefined) over.push(`${kind} ${session}`);
      return false;
    };
    const wrong = ({ kind, session = '' }: Asked): string | undefined => {
      if (kind === 'open') open.add(session);
      return ['open', 'close'].includes(kind) || open.has(session) ? undefined : `session ${session} is not open`;
    };
    const asking = async <T,>(what: Promise<T>): Promise<[T, readonly string[]]> => {
      over.length = 0;
      await answers(port, { held, wrong });
      return [await what, [...over]];
    };
    expect(await asking(actions.send('go', [], 'b'))).toEqual([true, ['send b', 'open b', 'send b', 'close b']]);
    // Open there, at work for a schedule say: nothing is opened, nor closed.
    expect(await asking(actions.send('and on', [], 'b'))).toEqual([true, ['send b']]);
    expect(await asking(actions.stop('b'))).toEqual([true, ['stop b']]);
    open.delete('b');
    expect(await asking(actions.setGoal('all green', { turns: 5 }, false, 'b'))).toMatchObject([expect.any(Boolean), ['goal b', 'open b', 'goal b', 'close b']]);
    open.delete('b');
    expect(await asking(actions.compact('the tests', 'b'))).toMatchObject([undefined, ['compact b', 'open b', 'compact b', 'close b']]);
    open.delete('b');
    // What is left of a budget is told of an open one alone.
    expect(await asking(actions.setBudget('b', 5000))).toEqual([true, ['budget b', 'open b', 'budget b']]);
    expect(getState().tabs).toEqual(['a']);
    expect(Object.keys(getState().sessions)).toEqual(['a']);
    expect(getState().problem).toBeUndefined();
  });

  it('one that cannot be opened says why, once', async () => {
    const { actions, getState } = await opened(['a']);
    const port = attach();
    await answers(port);
    const sent = actions.send('go', [], 'gone');
    await answers(port, { wrong: ({ kind, session }) => (session !== 'gone' ? undefined : kind === 'open' ? 'there is no session gone' : 'session gone is not open') });
    expect(await sent).toBe(false);
    expect(getState().problem).toMatchObject({ what: '消息未发送', why: '该会话不存在或已关闭' });
    expect(getState().tabs).toEqual(['a']);
  });
});

describe('a press that answers', () => {
  const key = (question: number) => ({ question, session: 'a', kind: 'key', text: `run ${String(question)}` });

  it('is for what was there to be read: the second of two quick ones is not for the card that came up under the first', async () => {
    const { actions, getState } = await opened(['a']);
    const { ARMED_MS, cameUp } = await import('./answering.ts');
    vi.stubGlobal('document', { hasFocus: () => true });
    let now = 10_000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const port = attach();
    await answers(port);
    for (const question of [1, 2, 3]) port.give({ notice: 'question', ...key(question) });
    const waiting = () => getState().questions.map((one) => one.question);
    // Not drawn anywhere yet.
    expect([actions.answer(1, true), waiting()]).toEqual([false, [1, 2, 3]]);
    cameUp(getState().questions);
    now += ARMED_MS;
    expect(actions.answer(1, true)).toBe(true);
    // The one under it is in hand from here on, though its line was there before.
    cameUp([getState().questions[0]!], true);
    now += 120;
    expect([actions.answer(2, true), waiting()]).toEqual([false, [2, 3]]);
    // Told again, as another is drawn beside it, it has been there all the same.
    cameUp(getState().questions);
    now += ARMED_MS - 120;
    expect([actions.answer(2, false, undefined, 'not now'), actions.answer(3, true), waiting()]).toEqual([true, true, []]);
    expect(port.asked.filter((request) => request.kind === 'answer')).toMatchObject([{ question: 1, value: true }, { question: 2, value: false, words: 'not now' }, { question: 3, value: true }]);
    clock.mockRestore();
  });
});

describe('while a goal is changed in the input', () => {
  it('whatever comes there from elsewhere waits with the message that was set aside', async () => {
    const { actions } = await opened(['a']);
    vi.stubGlobal('document', { hasFocus: () => true, querySelector: () => null });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined }));
    const port = attach();
    await answers(port);
    await actions.open('a');
    const { addQuote, draftOf, giveBack, setDraft } = await import('./inputs.ts');
    const { backToInput } = await import('./undoing.tsx');
    const { cite } = await import('./projectfiles.ts');
    const goal = { turns: '1', tokens: '', minutes: '', auto: false, stood: { draft: { text: 'half a sentence' }, files: [], text: 'pass the tests' } };
    setDraft('a', { text: 'pass the tests, all of them', chip: { kind: 'goal', name: '', goal } });
    const none = { pictures: [], files: [], elements: [] };
    const message = () => draftOf('a').chip?.goal?.stood?.draft;
    // Taken back, or to be said differently.
    backToInput('a', '> line 3\n\nfix it', [{ name: 'pasted text', text: 'a log' }], [{ text: '@b.ts', kind: 'file' }], 2, 'a', none);
    expect(message()).toMatchObject({ text: 'half a sentence\n\nfix it', quotes: [{ text: 'line 3' }], pastes: [{ text: 'a log' }], mentions: [{ text: '@b.ts', kind: 'file' }] });
    // Written for a question that is gone; not sent.
    giveBack('a', { text: 'the first' });
    actions.putDraft('see git status');
    addQuote('a', { text: 'an answer' });
    cite('a', 'src/c.ts');
    expect(message()?.text).toBe('half a sentence\n\nfix it\nthe first\nsee git status @src/c.ts ');
    expect(message()?.quotes).toEqual([{ text: 'line 3' }, { text: 'an answer' }]);
    expect(draftOf('a')).toMatchObject({ text: 'pass the tests, all of them', chip: { goal: { turns: '1' } } });
    expect([draftOf('a').quotes, draftOf('a').pastes, draftOf('a').mentions]).toEqual([undefined, undefined, undefined]);
  });
});

describe('the way to the service falls', () => {
  const key = { question: 7, session: 'a', kind: 'key', text: 'run git push' };

  it('before an approval arrived: its card is there again, with why not in the input, and it is said', async () => {
    const { actions, getState } = await opened(['a']);
    vi.stubGlobal('document', { hasFocus: () => true });
    const port = attach();
    await answers(port);
    await actions.open('a');
    port.give({ notice: 'question', ...key });
    actions.giveAnswer(7, false, undefined, 'not today');
    expect(getState().questions).toEqual([]);
    await answers(attach(), { said: { questions: { questions: [key] } } });
    expect(getState().questions).toEqual([key]);
    expect((await import('./inputs.ts')).draftOf('a').text).toBe('not today');
    expect(getState().problem?.what).toBe('回答未送达');
  });

  it('after it arrived: nothing is said, and no card comes back', async () => {
    const { actions, getState } = await opened(['a']);
    vi.stubGlobal('document', { hasFocus: () => true });
    const port = attach();
    await answers(port);
    port.give({ notice: 'question', ...key });
    actions.giveAnswer(7, true);
    await answers(attach());
    expect(getState().questions).toEqual([]);
    expect(getState().problem).toBeUndefined();
  });

  it('after words arrived: they are sent, and not given back to be sent again; before: they are given back', async () => {
    const said = (line: number, text: string) => ({ line, at: '2026-01-01T00:00:02Z', kind: 'said', who: 'person', parts: [{ type: 'text', text }] });
    const head = [{ line: 0, at: '2026-01-01T00:00:00Z', kind: 'session', project: '/work' }, { line: 1, at: '2026-01-01T00:00:01Z', kind: 'turn-start', n: 1 }, said(2, 'Go on.')];
    const { actions } = await opened(['a']);
    await answers(attach(), { said: { open: { lines: head }, settings: { settings: { default: 'main', models: { main: {} } } } } });
    await actions.open('a');
    let sent = actions.send('Go on.');
    // The same words as before, and the record holds them once: they did not arrive.
    await answers(attach(), { said: { open: { lines: head } } });
    expect(await sent).toBe(false);
    sent = actions.send('Go on.');
    await answers(attach(), { said: { open: { lines: [...head, said(3, 'Go on.')] } } });
    expect(await sent).toBe(true);
    // Not in the record yet: on their way into it.
    sent = actions.send('More.');
    await answers(attach(), { said: { open: { lines: [...head, said(3, 'Go on.')], spoken: [{ parts: [{ type: 'text', text: 'More.' }], who: 'person', at: '', joins: true }] } } });
    expect(await sent).toBe(true);
  });
});

describe('a task begun from the small window of the system’s bar', () => {
  const made = { open: { session: 'new' }, settings: { settings: { default: 'main', models: { main: {} } } } };
  it('is a session behind the one in front, with the words said in it', async () => {
    const { actions, getState } = await opened(['a']);
    const port = attach();
    await answers(port, { said: { settings: made.settings } });
    await actions.open('a');
    const sent: unknown[] = [];
    const begun = actions.begin('/work', 'Fix the build.');
    await answers(port, { said: made, wrong: (request) => void (request.kind === 'send' && sent.push(request)) });
    expect(await begun).toBe('new');
    expect(sent).toMatchObject([{ session: 'new', text: 'Fix the build.' }]);
    expect([getState().active, getState().tabs]).toEqual(['a', ['a', 'new']]);
  });

  it('that did not get there leaves no empty session, and says why', async () => {
    const { actions, getState } = await opened(['a']);
    const port = attach();
    await answers(port, { said: { settings: made.settings } });
    await actions.open('a');
    const begun = actions.begin('/work', 'Fix the build.');
    await answers(port, { said: made, wrong: ({ kind }) => (kind === 'send' ? 'the disk is full' : undefined) });
    expect(await begun).toBeUndefined();
    expect([getState().active, getState().tabs]).toEqual(['a', ['a']]);
    expect(getState().problem?.what).toBe('消息未发送');
  });
});

describe('a terminal the agent shows', () => {
  it('has its mark at the right again where the person had closed the window, and opens none', async () => {
    const { actions, getState } = await opened(['a']);
    await import('./terminals.ts');
    const port = attach();
    await answers(port);
    await actions.open('a');
    actions.showTool('a', 'terminal');
    actions.closePanel();
    expect([getState().away['a'], getState().panels['a']]).toEqual([['terminal'], undefined]);
    port.give({ notice: 'terminal-front', session: 'a', front: 't1', pinned: false, show: true });
    expect([getState().away['a'], getState().panels['a']]).toEqual([[], undefined]);
  });
});

describe('a turn that ended while something at work in it is to begin the next', () => {
  /** Two tabs, the second in front; what the person was notified of, as it is said. */
  const away = async () => {
    const said: string[] = [];
    const { actions, getState } = await opened(['a', 'b']);
    vi.stubGlobal('document', { hasFocus: () => false });
    vi.stubGlobal('Notification', class { constructor(_title: string, { body }: { readonly body: string }) { said.push(body); } });
    const port = attach();
    await answers(port);
    await actions.open('b');
    const over = (more: object = {}): void => port.give({ notice: 'turn', session: 'a', running: false, end: { reason: 'done' }, ...more });
    return { port, said, over, state: () => getState().sessions['a']!, its: () => (({ running, goesOn, unread }) => ({ running, goesOn, unread }))(getState().sessions['a']!) };
  };

  it('is not said to be done until the turn that nothing follows', async () => {
    const { port, said, over, its } = await away();
    over({ goesOn: true });
    expect([said, its()]).toEqual([[], { running: false, goesOn: true, unread: false }]);
    port.give({ notice: 'turn', session: 'a', running: true });
    expect(its()).toEqual({ running: true, goesOn: false, unread: false });
    over();
    expect([said, its()]).toEqual([['已完成'], { running: false, goesOn: false, unread: true }]);
  });

  it('one sccode learnt in by itself: the person began none, and is not told that it is over', async () => {
    const { said, over, its } = await away();
    over({ learns: true });
    expect([said, its()]).toEqual([[], { running: false, goesOn: false, unread: true }]);
  });

  it('is over without a turn once nothing is at work in it any more', async () => {
    const { port, said, over, its } = await away();
    over({ goesOn: true });
    port.give({ notice: 'doing', session: 'a', doing: { members: { working: 1, all: 2 } } });
    expect(its()).toMatchObject({ goesOn: true, unread: false });
    port.give({ notice: 'doing', session: 'a', doing: null });
    expect([said, its()]).toEqual([[], { running: false, goesOn: false, unread: true }]);
  });

  it('one that ended because its record could not be written: why, in the window\'s words, and in its session until it can be', async () => {
    const { port, said, over, state } = await away();
    const why = 'the record could not be written (ENOSPC: no space left on device, write)';
    port.give({ notice: 'unsaved', session: 'a', why });
    over({ end: { reason: 'failed', error: why } });
    expect([said, state().unsaved]).toEqual([['未完成：会话记录无法写入'], why]);
    port.give({ notice: 'unsaved', session: 'a' });
    expect(state().unsaved).toBeUndefined();
  });

  it('one whose last answer named a step that was not done is told as that, not as done', async () => {
    const { said, over } = await away();
    over({ end: { reason: 'done', left: 'named' } });
    expect(said).toEqual(['只说了下一步，没有执行']);
  });

  it('a turn that failed is told of all the same', async () => {
    const { said, over, its } = await away();
    over({ goesOn: true, end: { reason: 'failed', error: 'no service' } });
    expect([said, its()]).toEqual([['未完成：no service'], { running: false, goesOn: false, unread: true }]);
  });
});

describe('a window about the whole app over a session’s own', () => {
  it('leaves that one there when it closes, by its key, by its button or for a new session; another tool takes its place', async () => {
    const { actions, getState } = await opened(['a']);
    const port = attach();
    await answers(port);
    await actions.open('a');
    const now = (id = 'a'): unknown => ((open) => open && [open.tool, open.turn, open.full])(getState().panels[id]);
    actions.togglePanel('changes', 2);
    actions.togglePanel('settings');
    expect(now()).toEqual(['settings', undefined, false]);
    // Through several of them, and made to fill the page meanwhile.
    actions.togglePanel('usage');
    actions.toggleFull();
    actions.closePanel();
    expect(now()).toEqual(['changes', 2, false]);
    actions.togglePanel('settings');
    actions.togglePanel('settings');
    expect(now()).toEqual(['changes', 2, false]);
    // Its own button, pressed while it is covered, shows it as it was.
    actions.togglePanel('settings');
    actions.togglePanel('changes');
    expect(now()).toEqual(['changes', 2, false]);
    actions.togglePanel('settings');
    actions.togglePanel('turns');
    expect(now()).toEqual(['turns', undefined, false]);
    actions.togglePanel('projects');
    const begun = actions.newSession('/work');
    await answers(port, { said: { open: { session: 'new' } } });
    await begun;
    expect([getState().active, now(), now('new')]).toEqual(['new', ['turns', undefined, false], undefined]);
    actions.activate('a');
    actions.closePanel();
    expect(now()).toBeUndefined();
    // On the workbench there is nothing under it.
    actions.togglePanel('settings');
    actions.closePanel();
    expect(now()).toBeUndefined();
  });

  it.each([
    ['by its key', (actions: typeof import('./store.ts').actions) => actions.togglePanel('terminal', undefined, true)],
    ['by its mark in the strip', (actions: typeof import('./store.ts').actions) => actions.openDock('terminal')],
  ])('does not put that one back when it went to the right meanwhile, %s: it is in one place', async (_how, press) => {
    const { actions, getState } = await opened(['a']);
    const port = attach();
    await answers(port);
    await actions.open('a');
    actions.togglePanel('terminal');
    actions.dockPanel();
    actions.growDock();
    actions.togglePanel('settings');
    press(actions);
    expect([getState().docks['a']?.open, getState().panels['a']?.tool]).toEqual(['terminal', 'settings']);
    actions.closePanel();
    expect([getState().docks['a']?.open, getState().panels['a']]).toEqual(['terminal', undefined]);
  });
});

describe('a turn told to stop', () => {
  it('not told, as when the way to the service fell meanwhile: said, and again pressed it is taken back', async () => {
    const { actions, getState } = await opened(['a']);
    const port = attach();
    await answers(port);
    await actions.open('a');
    const pressed = actions.stop();
    const second = attach();
    await answers(second);
    expect(await pressed).toBe(false);
    expect(getState().problem).toMatchObject({ what: '未能停止' });
    const again = actions.stop();
    await answers(second);
    expect(await again).toBe(true);
    expect(getState().problem).toBeUndefined();
  });
  it('another session than the one in front, by its name; on the workbench there is none', async () => {
    const { actions, BENCH, getState } = await opened(['a']);
    const port = attach();
    await answers(port);
    const pressed = actions.stop('member');
    expect(port.asked.filter(({ kind }) => kind === 'stop')).toMatchObject([{ session: 'member' }]);
    await answers(port);
    expect(await pressed).toBe(true);
    actions.activate(BENCH);
    expect(getState().active).toBe(BENCH);
    expect(await actions.stop()).toBe(false);
  });
});
