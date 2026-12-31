/** What is given to the agent from the page of skills and MCP servers: how it is begun, how it is followed, and what is known of it once it is over. */

import { describe, expect, it, vi } from 'vitest';

import { answers, attach, eachAlone, type Asked } from './storekit.ts';

eachAlone();

interface Server {
  readonly name: string;
  readonly state: string;
  readonly why?: object;
  readonly project?: true;
}
const broken: Server = { name: 'tracker', state: 'failed', why: { kind: 'no-command', detail: 'uvx' } };
const good: Server = { name: 'tracker', state: 'ready' };
const at = '2026-01-01T00:00:00Z';
const SERVER = { kind: 'server', name: 'tracker' } as const;

/** The window, and a service with one server in it that is broken; what is asked of the service, in order. */
async function opened({ defaults = { mode: 'careful' }, model = true, projects = ['/work'] }: { readonly defaults?: object; readonly model?: boolean; readonly projects?: readonly string[] } = {}) {
  let folder: string | undefined;
  Object.assign(window, { sccode: { platform: 'linux', prefs: {}, about: { person: '/home/me' }, pickFolder: async () => folder, call: async () => undefined, on: () => () => {} } });
  localStorage.setItem('sccode.window', JSON.stringify({ defaults }));
  const [page, store] = [await import('./extending.ts'), await import('./store.ts')];
  // Asked as a turn is over: nothing is notified of while the window is in front.
  vi.stubGlobal('document', { hasFocus: () => true });
  const mending = await import('./mending.ts');
  let port = attach();
  const asked: Asked[] = [];
  const has = {
    servers: [broken] as readonly Server[],
    /** What the list has once a server was tested, and what its test says. */
    tested: [good] as readonly Server[] | undefined,
    test: { ms: 1, tools: [] } as object,
    skills: [] as readonly object[],
    problem: undefined as string | undefined,
    mode: 'careful',
    running: false,
    wrong: (_request: Asked): string | undefined => undefined,
  };
  const head = { line: 0, at, kind: 'session', project: '/work' };
  const lines: object[] = [head];
  const says = (request: Asked): object => {
    asked.push(request);
    switch (request.kind) {
      case 'settings':
        return { settings: { default: 'main', models: model ? { main: {} } : {} } };
      case 'sessions':
        return { sessions: [] };
      case 'questions':
        return { questions: [] };
      case 'projects':
        return { projects: projects.map((path) => ({ path, there: true, sessions: 1 })) };
      case 'open':
        return { session: request.session ?? 'new', lines: request.session === undefined ? [head] : [...lines], running: has.running, mode: has.mode, model: 'main (m)', window: 1000 };
      case 'send':
        has.running = true;
        lines.push({ line: lines.length, at, kind: 'turn-start', n: 1, after: 0, by: 'person' }, { line: lines.length + 1, at, kind: 'said', who: 'person', text: 'Look into it.' });
        return {};
      case 'skills':
        return { skillList: has.skills, gone: [], kept: true, confined: true };
      case 'services':
        return { serviceList: { services: has.servers.map((one) => ({ line: '', keys: [], ...one })), presets: [], confined: true, ...(has.problem === undefined ? {} : { problem: has.problem }) } };
      case 'service-test':
        has.servers = has.tested ?? has.servers;
        return { serviceTested: has.test };
      default:
        return {};
    }
  };
  const goOn = (held?: (request: Asked) => boolean): Promise<void> => answers(port, { says, wrong: (request) => has.wrong(request), ...(held === undefined ? {} : { held }) });
  await goOn();
  page.extending.set({ project: projects[0] });
  await Promise.all([page.refreshServices(), page.refreshSkills(), goOn()]);
  asked.length = 0;
  const kinds = (...of: readonly string[]): readonly string[] => asked.map(({ kind }) => kind).filter((kind) => of.includes(kind));
  /** Lines come into its record, and the window is told of each. */
  const told = (...more: readonly object[]): void => {
    for (const one of more) {
      const line = { line: lines.length, at, ...one };
      lines.push(line);
      port.give({ notice: 'fact', session: 'new', line });
    }
  };
  /** Its turn is over, having said something. */
  const ends = (end: object = { reason: 'done' }, said = 'It is there again.', more: object = {}): void => {
    told({ kind: 'said', who: 'agent', text: said }, { kind: 'turn-end', n: 1, ...end });
    has.running = false;
    port.give({ notice: 'turn', session: 'new', running: false, end, ...more });
  };
  const now = () => Object.values(mending.mendings.get().all)[0];
  const given = async (about: import('./mending.ts').About = SERVER): Promise<boolean> => {
    const giving = mending.handOverTo(about, 'Look into it.', '/work');
    await goOn();
    return giving;
  };
  /** The way to the service falls, and there is another. */
  const again = (): void => void (port = attach());
  return { page, ...mending, ...store, tell: (notice: object) => port.give(notice), asked, has, lines, goOn, kinds, told, ends, now, given, again, picks: (path: string | undefined) => (folder = path) };
}
type Opened = Awaited<ReturnType<typeof opened>>;
/** It was given to the agent, whose turn is over; and it was looked at again. */
async function handled(more: Partial<Opened['has']> = {}, about: import('./mending.ts').About = SERVER): Promise<Opened> {
  const all = await opened();
  await all.given(about);
  Object.assign(all.has, more);
  all.ends();
  await all.goOn();
  return all;
}

describe('something given to the agent', () => {
  it('is done in 自动, which stands before the first word is said', async () => {
    const { handOverTo, goOn, asked, kinds } = await opened();
    const giving = handOverTo(SERVER, 'Look into it.', '/work');
    await goOn(({ kind }) => kind === 'mode');
    expect(kinds('open', 'send')).toEqual(['open']);
    await goOn();
    expect(await giving).toBe(true);
    expect(asked.find(({ kind }) => kind === 'mode')).toMatchObject({ session: 'new', mode: 'ask' });
    expect(kinds('mode', 'send')).toEqual(['mode', 'send']);
  });

  it('is done in it whatever new sessions begin in, thinking as they do', async () => {
    const { given, asked, kinds } = await opened({ defaults: { mode: 'trust', thinking: 'high' } });
    await given();
    expect(asked.filter(({ kind }) => kind === 'mode')).toMatchObject([{ mode: 'ask' }]);
    expect(asked.find(({ kind }) => kind === 'thinking')).toMatchObject({ level: 'high' });
    expect(kinds('mode', 'thinking', 'send')).toEqual(['mode', 'thinking', 'send']);
  });

  it('needs no change where the session has it already', async () => {
    const { given, has, kinds } = await opened();
    has.mode = 'ask';
    await given();
    expect(kinds('mode', 'send')).toEqual(['send']);
  });

  it('is not begun where that cannot be set: nothing is said, and why is', async () => {
    const { given, has, kinds, now, getState } = await opened();
    has.wrong = ({ kind }) => (kind === 'mode' ? 'the disk is full' : undefined);
    expect(await given()).toBe(false);
    expect([kinds('send'), now()]).toEqual([[], undefined]);
    expect(getState().problem?.what).toBe('未能更改权限');
  });

  it('gets no tab, and what is in front stays there; gone to, its session has one as any other', async () => {
    const { given, goOn, getState, actions, kinds, ends } = await opened();
    const front = getState().active;
    await given();
    expect([getState().tabs, getState().active]).toEqual([[], front]);
    // The service has it for as long as something goes on in it.
    expect(kinds('close').length).toBeGreaterThan(0);
    const gone = actions.open('new');
    await goOn();
    await gone;
    expect([getState().tabs, getState().active]).toEqual([['new'], 'new']);
    const before = kinds('close').length;
    ends();
    await goOn();
    expect([kinds('close').length, getState().tabs]).toEqual([before, ['new']]);
  });

  it('is given once, however often it is pressed', async () => {
    const { handOverTo, goOn, kinds } = await opened();
    const giving = [handOverTo(SERVER, 'Look into it.', '/work'), handOverTo(SERVER, 'Look into it.', '/work')];
    await goOn();
    expect(await Promise.all(giving)).toEqual([true, false]);
    expect(await Promise.all([handOverTo(SERVER, 'Look into it.', '/work')])).toEqual([false]);
    expect(kinds('send')).toEqual(['send']);
  });

  it('waits for a model where none is set up: that comes first', async () => {
    const { given, kinds, now, getState } = await opened({ model: false });
    expect(await given()).toBe(false);
    expect([kinds('open', 'send'), now(), getState().pop]).toEqual([[], undefined, 'model']);
  });

  it('asks for a folder where no project was ever worked in, and is left where none is chosen', async () => {
    const { handOverTo, goOn, kinds, now, picks, asked } = await opened({ projects: [] });
    expect(await handOverTo(SERVER, 'Look into it.')).toBe(false);
    expect([kinds('open', 'send'), now()]).toEqual([[], undefined]);
    picks('/chosen');
    const giving = handOverTo(SERVER, 'Look into it.');
    await goOn();
    expect(await giving).toBe(true);
    expect([now()?.project, asked.find(({ kind }) => kind === 'open')]).toMatchObject(['/chosen', { project: '/chosen' }]);
  });
});

describe('what was given to the agent, while it is at work', () => {
  const call = (id: string, command: string): object => ({ kind: 'call', id, tool: 'shell', args: { command } });

  it('is told of by its latest steps, as what they do, and by how many there are', async () => {
    const { given, told, now } = await opened();
    await given();
    expect(now()).toMatchObject({ is: 'works', session: 'new', work: { count: 0, since: at } });
    told(call('c1', 'ls'), call('c2', 'which uvx'), call('c3', 'env'), call('c4', `sccode call service.test '{"name":"tracker"}'`));
    const { count, steps } = now()!.work;
    expect([count, steps.map(({ tool }) => tool)]).toEqual([4, ['shell', 'shell', 'service.test']]);
  });

  it('is read whole again where a line was missed', async () => {
    const { given, goOn, lines, tell, now, kinds } = await opened();
    await given();
    const before = kinds('open').length;
    lines.push({ line: lines.length, at, ...call('c1', 'ls') }, { line: lines.length + 1, at, ...call('c2', 'env') });
    tell({ notice: 'fact', session: 'new', line: lines.at(-1) });
    await goOn();
    expect([kinds('open').length - before, now()?.work.count]).toEqual([1, 2]);
  });

  it('is read again once the service is back; over by then, the server is tested', async () => {
    const { given, goOn, lines, has, now, again, kinds } = await opened();
    await given();
    lines.push({ line: lines.length, at, kind: 'said', who: 'agent', text: 'Done.' }, { line: lines.length + 1, at, kind: 'turn-end', n: 1, reason: 'done' });
    has.running = false;
    again();
    await goOn();
    expect([kinds('service-test'), now()?.is, now()?.found?.look]).toEqual([['service-test'], 'ended', 'ok']);
  });

  it('is there with what goes on where the session has a tab too', async () => {
    const { given, goOn, actions, told, now } = await opened();
    await given();
    const gone = actions.open('new');
    await goOn();
    await gone;
    told(call('c1', 'ls'));
    expect(now()?.work.count).toBe(1);
  });

  it('is not over while something it left at work begins the next turn', async () => {
    const { given, goOn, ends, tell, kinds, now } = await opened();
    await given();
    ends({ reason: 'done' }, 'It is being installed.', { goesOn: true });
    await goOn();
    expect([kinds('service-test'), now()?.is]).toEqual([[], 'rests']);
    tell({ notice: 'doing', session: 'new', doing: { jobs: 1, awaits: { members: 0, jobs: 1 } } });
    await goOn();
    expect(now()?.is).toBe('rests');
    tell({ notice: 'doing', session: 'new', doing: null });
    await goOn();
    expect([kinds('service-test'), now()?.is]).toEqual([['service-test'], 'ended']);
  });

  it('is gone with its session, once that is deleted', async () => {
    const { given, goOn, tell, now, kinds } = await opened();
    await given();
    tell({ notice: 'listed', session: 'new' });
    await goOn();
    expect([now(), kinds('service-test')]).toEqual([undefined, []]);
  });
});

describe('what was given to the agent, once it is over', () => {
  it('is tried again, with the page shut too', async () => {
    const { asked, kinds, now } = await handled();
    expect(kinds('service-test')).toEqual(['service-test']);
    expect(asked.find(({ kind }) => kind === 'service-test')).toMatchObject({ name: 'tracker' });
    expect(now()).toMatchObject({ is: 'ended', found: { look: 'ok' }, work: { said: 'It is there again.', last: { state: 'done' } } });
  });

  it('is not said to be done before that has come back; and its session is let go of before', async () => {
    const { given, goOn, ends, asked, now } = await opened();
    await given();
    asked.length = 0;
    ends();
    await goOn(({ kind }) => kind === 'service-test');
    expect(now()).toMatchObject({ is: 'tries' });
    expect(now()?.found).toBeUndefined();
    expect(asked.map(({ kind }) => kind).filter((kind) => kind === 'close' || kind === 'services')).toEqual(['close', 'services']);
    await goOn();
    expect(now()).toMatchObject({ is: 'ended', found: { look: 'ok' } });
  });

  it('nor is it said to be over before it is known what it left at work', async () => {
    const { given, goOn, ends, now } = await opened();
    await given();
    ends();
    await goOn(({ kind }) => kind === 'doing');
    expect(now()?.is).toBe('tries');
    await goOn();
    expect(now()?.is).toBe('ended');
  });

  it('is tested again where the way to the service fell meanwhile', async () => {
    const { given, goOn, ends, again, now } = await opened();
    await given();
    ends();
    await goOn(({ kind }) => kind === 'service-test');
    again();
    await goOn();
    expect(now()).toMatchObject({ is: 'ended', found: { look: 'ok' } });
  });

  it('is broken as before where it is, and the window lists it so', async () => {
    const { now, page } = await handled({ tested: undefined, test: { ms: 1, tools: [], why: broken.why } });
    expect(now()?.found?.look).toBe('bad');
    expect(page.extending.get().services?.services[0]?.state).toBe('failed');
  });

  it('says how the turn ended where it did not come to its own end; the server is tried all the same', async () => {
    const { given, goOn, ends, now, kinds } = await opened();
    await given();
    ends({ reason: 'failed', failure: 'quota', error: 'no money left' });
    await goOn();
    expect(kinds('service-test')).toEqual(['service-test']);
    expect(now()?.work.last).toMatchObject({ state: 'failed', failure: 'quota' });
  });

  it('is left alone where the server was removed, and nothing is said of it any more', async () => {
    const { now, kinds } = await handled({ servers: [] });
    expect([now(), kinds('service-test')]).toEqual([undefined, []]);
  });

  it('is not started where it is turned off', async () => {
    const { now, kinds } = await handled({ servers: [{ name: 'tracker', state: 'off' }] });
    expect([now()?.found?.look, kinds('service-test')]).toEqual(['off', []]);
  });

  it('one of a project waits for the person’s yes to it, and is tried once that is given', async () => {
    const asks: Server = { name: 'tracker', state: 'asks', project: true };
    const all = await handled({ servers: [asks], tested: undefined, wrong: ({ kind }) => (kind === 'service-test' ? 'asks' : undefined) }, { ...SERVER, project: '/work' });
    expect(all.now()?.found?.look).toBe('wait');
    Object.assign(all.has, { servers: [{ ...asks, state: 'idle' }], tested: [{ ...good, project: true }], wrong: () => undefined });
    await Promise.all([all.page.refreshServices(), all.goOn()]);
    await all.goOn();
    expect(all.asked.filter(({ kind }) => kind === 'service-test')).toMatchObject([{ project: '/work' }, { project: '/work' }]);
    expect(all.now()).toMatchObject({ is: 'ended', found: { look: 'ok' } });
  });

  it.each([['ok', { ms: 1, tools: [] }], ['bad', { ms: 1, tools: [], why: broken.why }], ['bad', { ms: 1, tools: [], tried: { tool: 'ping', ok: false } }]] as const)('is by its own test where another session is starting the server just now: %s', async (look, test) => {
    const { now } = await handled({ tested: [{ name: 'tracker', state: 'starting' }], test });
    expect(now()?.found?.look).toBe(look);
  });

  it('is the person’s where they test the server themselves meanwhile', async () => {
    const { now } = await handled({ tested: [{ name: 'tracker', state: 'starting' }], test: { ms: 1, tools: [], why: { kind: 'stopped' } } });
    expect(now()).toBeUndefined();
  });

  it('goes on here as it is gone on with in its session, and is tried again after; not one that was done', async () => {
    const { now, goOn, has, tell, told, kinds } = await handled({ tested: undefined, test: { ms: 1, tools: [], why: broken.why } });
    const goes = async (): Promise<void> => {
      told({ kind: 'turn-start', n: 2, after: 1, by: 'person' }, { kind: 'said', who: 'person', text: 'And now?' });
      has.running = true;
      tell({ notice: 'turn', session: 'new', running: true });
      await goOn();
    };
    await goes();
    expect(now()).toMatchObject({ is: 'works', work: { count: 0, said: '' } });
    told({ kind: 'said', who: 'agent', text: 'Now it is.' }, { kind: 'turn-end', n: 2, reason: 'done' });
    Object.assign(has, { running: false, tested: [good], test: { ms: 1, tools: [] } });
    tell({ notice: 'turn', session: 'new', running: false, end: { reason: 'done' } });
    await goOn();
    expect([kinds('service-test').length, now()?.is, now()?.found?.look, now()?.work.said]).toEqual([2, 'ended', 'ok', 'Now it is.']);
    await goes();
    expect([now()?.is, now()?.work.said]).toEqual(['ended', 'Now it is.']);
  });

  it('holds for as long as the server stands as it did then', async () => {
    const { now, goOn, has, page } = await handled();
    const listed = async (state: string): Promise<string | undefined> => {
      has.servers = [{ ...broken, state }];
      await Promise.all([page.refreshServices(), goOn()]);
      return now()?.is;
    };
    // Being started again says nothing yet.
    expect([await listed('connected'), await listed('starting'), await listed('failed')]).toEqual(['ended', 'ended', undefined]);
  });

  /** A server the agent looked into, whose reading was under its line again as the work was over. */
  async function fallen() {
    const stands = (state: string, trouble?: object): object => ({ notice: 'servers', names: ['web-1'], changed: [{ name: 'web-1', address: 'web-1.example', state, readings: [], services: [], notes: [], projects: [], ...(trouble === undefined ? {} : { trouble }) }] });
    const over = { what: 'memory', since: at };
    const all = await opened();
    all.tell(stands('over', over));
    await all.given({ kind: 'machine', name: 'web-1' });
    all.ends();
    await all.goOn();
    all.tell(stands('over', { ...over, under: at }));
    await all.goOn();
    expect(all.now()).toMatchObject({ is: 'ended', found: { look: 'rest' } });
    return { ...all, stands, over };
  }
  it('a server whose reading stays under its line is well: that is what came of it', async () => {
    const { now, tell, stands } = await fallen();
    tell(stands('ok'));
    expect(now()).toMatchObject({ is: 'ended', found: { look: 'ok' }, work: { said: 'It is there again.' } });
  });
  it('one whose reading goes over its line again is as it was before', async () => {
    const { now, tell, stands, over } = await fallen();
    tell(stands('over', over));
    expect(now()).toBeUndefined();
  });

  it('is gone once it was read', async () => {
    const { now, putAway } = await handled();
    putAway(SERVER);
    expect(now()).toBeUndefined();
  });

  it('a skill is looked at again, and nothing is started for it', async () => {
    const path = '/h/skills/broken/SKILL.md';
    const about = { kind: 'skill', name: path } as const;
    const all = await opened();
    all.has.skills = [{ name: 'broken', path, folder: '/h/skills/broken/', problem: 'no description' }];
    await all.given(about);
    all.ends();
    await all.goOn();
    expect([all.now()?.found?.look, all.kinds('service-test')]).toEqual(['bad', []]);
    all.has.skills = [{ name: 'broken', path, folder: '/h/skills/broken/' }];
    await all.given(about);
    all.ends();
    await all.goOn();
    expect(all.now()?.found?.look).toBe('ok');
  });

  it('the file of the person’s servers is read again', async () => {
    const { now, page, goOn, has } = await handled({ problem: 'mcp.json is not JSON' }, { kind: 'file', name: 'mcp.json' });
    expect(now()?.found?.look).toBe('bad');
    has.problem = undefined;
    await Promise.all([page.refreshServices(), goOn()]);
    expect(now()).toBeUndefined();
  });
});

describe.each(['skills', 'services'] as const)('what is asked for in the input (%s)', (part) => {
  const typed = async (words = '整理会议纪要') => {
    const all = await opened();
    all.page.extending.set({ part, want: { skills: '', services: '', [part]: words } });
    return all;
  };

  it('goes the same way: no tab, nothing comes to the front, and the words are gone from the input', async () => {
    const { page, beginWant, goOn, asked, kinds, getState } = await typed();
    const front = getState().active;
    const begun = beginWant(part);
    await goOn();
    await begun;
    expect(asked.find(({ kind }) => kind === 'send')).toMatchObject({ text: expect.stringContaining('整理会议纪要') as string });
    expect(kinds('mode', 'send')).toEqual(['mode', 'send']);
    expect([getState().tabs, getState().active]).toEqual([[], front]);
    expect(page.extending.get().want[part]).toBe('');
  });

  it('stays in the input where it did not get there', async () => {
    const { page, beginWant, goOn, has, getState } = await typed();
    has.wrong = ({ kind }) => (kind === 'send' ? 'the disk is full' : undefined);
    const begun = beginWant(part);
    await goOn();
    await begun;
    expect(page.extending.get().want[part]).toBe('整理会议纪要');
    expect(getState().problem?.what).toBe('消息未发送');
  });

  it('leaves what is typed there meanwhile', async () => {
    const { page, beginWant, goOn } = await typed();
    const begun = beginWant(part);
    page.extending.set((now) => ({ want: { ...now.want, [part]: '整理会议纪要，另一个' } }));
    await goOn();
    await begun;
    expect(page.extending.get().want[part]).toBe('整理会议纪要，另一个');
  });

  it('is begun once, however often it is pressed', async () => {
    const { beginWant, goOn, kinds } = await typed();
    const begun = [beginWant(part), beginWant(part)];
    await goOn();
    await Promise.all(begun);
    expect(kinds('send')).toEqual(['send']);
  });
});

describe('what came of what was asked for', () => {
  const skill = (name: string, more: object = {}): object => ({ name, path: `/h/skills/${name}/SKILL.md`, folder: `/h/skills/${name}/`, ...more });
  const asks = async (part: 'skills' | 'services', did: readonly object[], more: (has: Opened['has']) => void, before: (page: Opened['page']) => void = () => {}): Promise<Opened> => {
    const all = await opened();
    before(all.page);
    all.page.extending.set({ part, want: { skills: '', services: '', [part]: 'minutes' } });
    const begun = all.beginWant(part);
    await all.goOn();
    await begun;
    all.told(...did);
    more(all.has);
    all.ends();
    await all.goOn();
    return all;
  };
  const wrote = { kind: 'call', id: 'c1', tool: 'write', args: { path: '/h/skills/minutes/SKILL.md', content: '# Minutes' } };
  const added = { kind: 'call', id: 'c1', tool: 'service.add', args: { name: 'notes', command: 'notes-server' } };

  it('is the skill it wrote, and not another put there meanwhile', async () => {
    const { now } = await asks('skills', [wrote], (has) => (has.skills = [skill('minutes'), skill('theirs')]));
    expect(now()?.found).toEqual({ look: 'ok', added: ['/h/skills/minutes/SKILL.md'] });
  });

  it('is nothing that could be used where the skill cannot', async () => {
    const { now } = await asks('skills', [wrote], (has) => (has.skills = [skill('minutes', { problem: 'no description' })]));
    expect(now()?.found).toEqual({ look: 'rest', added: ['/h/skills/minutes/SKILL.md'] });
  });

  it('is nothing where nothing was written', async () => {
    const { now } = await asks('skills', [], () => {});
    expect(now()?.found).toEqual({ look: 'rest', added: [] });
  });

  it('is not said to be there by it where it is not known what there was before', async () => {
    const { now } = await asks('skills', [wrote], (has) => (has.skills = [skill('minutes')]), (page) => page.extending.set({ skills: undefined }));
    expect(now()?.found).toEqual({ look: 'rest', added: [] });
  });

  it('is the server it connected, tested; and not another added meanwhile', async () => {
    const notes: Server = { name: 'notes', state: 'idle' };
    const theirs: Server = { name: 'theirs', state: 'idle' };
    const { now, asked } = await asks('services', [added], (has) => Object.assign(has, { servers: [broken, notes, theirs], tested: [broken, { ...notes, state: 'ready' }, theirs] }));
    expect(asked.filter(({ kind }) => kind === 'service-test')).toMatchObject([{ name: 'notes' }]);
    expect(now()?.found).toEqual({ look: 'ok', added: ['own/notes'] });
  });

  it('is not done where the server it connected does not work', async () => {
    const notes: Server = { name: 'notes', state: 'failed', why: { kind: 'ended' } };
    const { now } = await asks('services', [added], (has) => Object.assign(has, { servers: [broken, notes], tested: undefined, test: { ms: 1, tools: [], why: { kind: 'ended' } } }));
    expect(now()?.found).toEqual({ look: 'rest', added: ['own/notes'] });
  });
});
