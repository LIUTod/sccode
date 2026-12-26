/** The folders a session works in beside its project: which can be, and what the lock then lets be done in them. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { check } from '@sccode/home/format';
import { openHome, readRecord } from '@sccode/home/store';
import { holderOf } from '@sccode/home/within';
import { real, type Asking, type Confinement, type Places } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { cannotAdd, together, type Ground } from './folders.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { posixShell } from './testing.ts';

// Everything here is in a temporary folder, where a write is never asked about: these sessions have none.
vi.mock(import('@sccode/hands'), async (load) => {
  const hands = await load();
  return { ...hands, placesFor: (where) => ({ ...hands.placesFor(where), scratch: [] }) };
});

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function world() {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-folders-')));
  made.push(root);
  const at = (...path: string[]): string => {
    const folder = join(root, ...path);
    mkdirSync(folder, { recursive: true });
    return folder;
  };
  return { root, at, project: at('person', 'web'), api: at('person', 'api') };
}

describe('which folders can be added', () => {
  const setup = () => {
    const { root, at, project, api } = world();
    const ground: Ground = { project, home: at('person', '.sccode'), person: join(root, 'person'), folders: [] };
    return { root, at, project, api, ground };
  };

  it('one beside the project can; the project, what holds it and what is in it cannot, nor one that is there', () => {
    const { root, at, project, api, ground } = setup();
    expect(cannotAdd(api, ground)).toBeUndefined();
    expect(cannotAdd(project, ground)).toBe('inside');
    expect(cannotAdd(at('person', 'web', 'src'), ground)).toBe('inside');
    expect(cannotAdd(at('work', 'shop'), { ...ground, project: at('work', 'shop', 'web') })).toBe('around');
    expect(cannotAdd(api, { ...ground, folders: [api] })).toBe('there');
    expect(cannotAdd(at('person', 'api', 'src'), { ...ground, folders: [api] })).toBe('there');
    // A repository inside another: what was done in it is only kept when it is looked at by itself.
    at('person', 'api', 'vendor', '.git');
    expect(cannotAdd(join(api, 'vendor'), { ...ground, folders: [api] })).toBeUndefined();
    expect(cannotAdd(join(root, 'nowhere'), ground)).toBe('missing');
    expect(cannotAdd('relative/path', ground)).toBe('missing');
    writeFileSync(join(root, 'a file'), '');
    expect(cannotAdd(join(root, 'a file'), ground)).toBe('missing');
  });

  it('nor the sccode home, the person\'s own folder, or a drive', () => {
    const { root, at, ground } = setup();
    expect(cannotAdd(ground.home, ground)).toBe('home');
    expect(cannotAdd(at('person', '.sccode', 'copies', 'x'), ground)).toBe('home');
    expect(cannotAdd(join(root, 'person'), ground)).toBe('person');
    expect(cannotAdd(root, ground)).toBe('person');
    expect(cannotAdd(at('elsewhere'), { ...ground, home: at('elsewhere', 'home') })).toBe('home');
    expect(cannotAdd(parse(root).root, ground)).toBe('root');
    expect(cannotAdd(homedir(), { ...ground, person: homedir() })).toBe('person');
  });

  it('nor the project a copy was made of, when the session works in the copy', () => {
    const { at, project, ground } = setup();
    const copy = { ...ground, project: at('person', '.sccode', 'copies', 'x', 'web'), of: project };
    expect(cannotAdd(project, copy)).toBe('inside');
  });

  it.skipIf(process.platform === 'win32')('a link is what it leads to', () => {
    const { root, project, api, ground } = setup();
    symlinkSync(project, join(root, 'link'));
    expect(cannotAdd(join(root, 'link'), ground)).toBe('inside');
    symlinkSync(api, join(root, 'other'));
    expect(cannotAdd(join(root, 'other'), { ...ground, folders: [api] })).toBe('there');
  });

  it.skipIf(process.platform === 'linux')('its case is not another folder', () => {
    const { api, ground } = setup();
    expect(cannotAdd(join(dirname(api), 'API'), { ...ground, folders: [api] })).toBe('there');
  });

  it('one that holds others takes their place, but for the repositories among them', () => {
    const { at, api } = setup();
    const docs = at('person', 'docs');
    const guide = at('person', 'docs', 'guide');
    const site = at('person', 'docs', 'site');
    at('person', 'docs', 'site', '.git');
    expect(together([api, guide, site], docs)).toEqual([api, site, docs]);
  });

  it('a path belongs to the deepest of them that holds it', () => {
    const { at, project, api } = setup();
    const inner = at('person', 'api', 'vendor');
    const all = [project, api, inner];
    expect(holderOf(join(project, 'a.ts'), all)).toBe(project);
    expect(holderOf(join(api, 'a.ts'), all)).toBe(api);
    expect(holderOf(join(inner, 'a.ts'), all)).toBe(inner);
    expect(holderOf(`${api}-old`, all)).toBeUndefined();
  });
});

const calls = (...all: { tool: string; args: unknown }[]): Answer => ({ said: [], calls: all, cost: {}, finish: 'calls' });
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };

describe('a session with folders beside its project', () => {
  /** The table each command was shut in with, as the system would be given it. */
  const tables: Places[] = [];
  const shutIn: Confinement = { kind: 'seatbelt', working: true, wrap: (argv, places) => (tables.push(places), [...argv]) };
  const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

  function setup(answers: (Answer | (() => Answer | Promise<Answer>))[], more: Partial<SessionSetup> = {}) {
    const { root, at, project, api } = world();
    const home = openHome(join(root, 'person', '.sccode'), APP_SEED);
    const asked: Asking[] = [];
    const seen: string[] = [];
    const model: Model = {
      async ask() {
        const next = answers.shift();
        if (next === undefined) throw new Error('the script ran out');
        return typeof next === 'function' ? next() : next;
      },
    };
    const start = (its: Partial<SessionSetup> = {}): Session => {
      const session = openSession({
        home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC',
        ask: async (question) => (asked.push(question), false),
        before: async (folder) => void seen.push(folder),
        ...more, ...its,
      });
      open.push(session);
      return session;
    };
    return { root, at, home, project, api, asked, seen, start, session: start() };
  }
  const write = (path: string): Answer => calls({ tool: 'write', args: { path, content: 'x\n' } });
  const gates = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'gate' ? [`${String(line.allow)} ${line.rule ?? line.by}`] : []));

  it('added: written in from the next step on, with no question; taken away: asked again', async () => {
    const script: (Answer | (() => Answer | Promise<Answer>))[] = [];
    const { api, session, asked } = setup(script);
    const a = join(api, 'a.txt');
    script.push(write(a), async () => (expect(await session.addFolder(api)).toBeUndefined(), write(a)), () => (expect(session.removeFolder(api)).toBe(true), write(a)), done);
    expect(session.folders()).toEqual([]);
    await session.send('go');
    expect(gates(session)).toEqual(['false person', 'true writable', 'false person']);
    expect(asked.map((one) => one.why)).toEqual([`write outside the project: ${a}`, `write outside the project: ${a}`]);
    expect(readFileSync(a, 'utf8')).toBe('x\n');
    // Said by the person.
    expect(session.lines().flatMap((line) => (line.kind === 'set' ? [[line.what, line.to, line.by]] : []))).toEqual([['folders', [api], 'person'], ['folders', [], 'person']]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('commands are shut in to them as well, and what is known of their repositories is the person\'s before anything runs there', async () => {
    const { api, project, session, seen } = setup([calls({ tool: 'shell', args: { command: 'true' } }), done], { confinement: shutIn });
    await session.addFolder(api);
    expect(seen).toEqual([api]);
    tables.length = 0;
    await session.send('go');
    expect(tables.at(-1)!.writable.slice(0, 2)).toEqual([project, api]);
    expect([...seen].sort()).toEqual([api, api, project].sort());
  });

  it('refused with why, and nothing is kept of it; one that is not there any more, or has a link in its place, is not written in', async () => {
    const script: Answer[] = [];
    const { root, api, project, session, at } = setup(script);
    expect(await session.addFolder(project)).toBe('inside');
    expect(session.lines().some((line) => line.kind === 'set')).toBe(false);
    await session.addFolder(api);
    renameSync(api, `${api}-moved`);
    expect(session.folders()).toEqual([{ path: api, gone: true }]);
    if (process.platform !== 'win32') {
      const secret = at('elsewhere');
      symlinkSync(secret, api);
      expect(session.folders()).toEqual([{ path: api, gone: true }]);
      script.push(write(join(api, 'a.txt')), done);
      await session.send('go');
      expect(gates(session)).toEqual(['false person']);
      expect(existsSync(join(root, 'elsewhere', 'a.txt'))).toBe(false);
      rmSync(api);
    }
    renameSync(`${api}-moved`, api);
    expect(session.folders()).toEqual([{ path: api }]);
    // Of one that is gone, what was said of it can still be taken back.
    rmSync(api, { recursive: true });
    expect(session.removeFolder(api)).toBe(true);
    expect(session.removeFolder(api)).toBe(false);
    expect(session.folders()).toEqual([]);
  });

  it('taken away while it is still looked at: the last of both holds, and added once more after that it is there', async () => {
    const { api, session } = setup([]);
    const added = session.addFolder(api);
    expect(session.removeFolder(api)).toBe(true);
    expect(await added).toBeUndefined();
    expect(session.folders()).toEqual([]);
    const first = session.addFolder(api);
    session.removeFolder(api);
    await Promise.all([first, session.addFolder(api)]);
    expect(session.folders()).toEqual([{ path: api }]);
  });

  it('opened again it has them; a new one begins with those it is given that can still be, and says so', async () => {
    const { root, home, api, project, session, start } = setup([]);
    await session.addFolder(api);
    await session.close();
    expect(start({ id: session.id }).folders()).toEqual([{ path: api }]);
    const next = start({ folders: [api, join(root, 'gone'), project] });
    expect(next.folders()).toEqual([{ path: api }]);
    expect(readRecord(next.folder).lines.slice(1)).toMatchObject([{ kind: 'set', what: 'folders', to: [api], by: 'app' }]);
    expect(start({ folders: [] }).lines()).toHaveLength(1);
    expect(home.root).toBe(join(root, 'person', '.sccode'));
  });

  it('a fork has those its turn had', async () => {
    const { api, at, session, start } = setup([done, done]);
    await session.addFolder(api);
    await session.send('one');
    await session.send('two');
    await session.addFolder(at('person', 'docs'));
    expect(start({ from: { session: session.id, turn: 1 }, folders: [] }).folders()).toEqual([{ path: api }]);
  });

  it('deleting what an undo does not bring back is asked about in them too, by their name', async () => {
    const { api, at, session, asked } = setup([calls({ tool: 'shell', args: { command: 'rm -rf data' } }), calls({ tool: 'shell', args: { command: 'rm -rf ../api/data' } }), calls({ tool: 'shell', args: { command: 'rm -rf ../api' } }), done]);
    at('person', 'api', 'data');
    at('person', 'web', 'data');
    at('person', 'api', '.git');
    await session.addFolder(api);
    await session.send('go');
    expect(asked.map((one) => one.dangers?.map((danger) => [danger.kind, ...danger.what]))).toEqual([[['delete', 'data/']], [['delete', 'api/data/']], [['history', 'api/.git/'], ['delete', 'api/']]]);
  });

  it('a member works with the same folders, as they are now', async () => {
    let round = 0;
    const { api, project, start, asked } = setup([]);
    const lead = start({
      model: {
        async ask(request) {
          const first = request.messages[0];
          if (first?.role === 'user' && first.who === 'lead') return request.messages.some((one) => one.role === 'tool') ? done : write(join(api, 'm.txt'));
          round += 1;
          return round === 1 ? calls({ tool: 'member', args: { task: 'Write it.' } }) : round === 2 ? (lead.removeFolder(api), calls({ tool: 'member', args: { task: 'Again.' } })) : done;
        },
      },
    });
    await lead.addFolder(api);
    await lead.send('go');
    expect(readFileSync(join(api, 'm.txt'), 'utf8')).toBe('x\n');
    expect(asked.map((one) => one.why)).toEqual([`write outside the project: ${join(api, 'm.txt')}`]);
    expect(project).not.toBe(api);
  });

  it('the agent is told of them: at the start of the conversation, in the middle before its next question, and each once', async () => {
    const requests: Request[] = [];
    const { api, at, session, start, project } = setup([], {
      model: {
        async ask(request) {
          requests.push(request);
          if (requests.length === 2) await session.addFolder(docs);
          return requests.length === 2 ? calls({ tool: 'shell', args: { command: 'true' } }) : done;
        },
      },
    });
    const docs = at('person', 'docs');
    writeFileSync(join(api, 'AGENTS.md'), 'Api: run make.');
    writeFileSync(join(docs, 'guide.md'), '');
    /** What the program itself said in the conversation. */
    const words = (n: number): string => requests[n]!.messages.flatMap((one) => (one.role === 'user' && one.who === 'app' ? one.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])) : [])).join('\n');
    await session.send('one');
    expect(requests[0]!.here).not.toContain('Beside the project');
    await session.addFolder(api);
    await session.send('two');
    expect(words(1)).toContain(`- Beside the project: ${api} (not a git repository). This session works in it as in the project.`);
    expect(words(1)).toContain(`- In ${api} as work there began: AGENTS.md.`);
    expect(words(1)).toContain(`# Instructions for agents (${join(api, 'AGENTS.md')}): new; the file holds what it says now.`);
    expect(words(1)).not.toContain(docs);
    // Added while the turn ran: before its next question, and the first is not said again.
    expect(words(2).slice(words(1).length)).toContain(`- In ${docs} as work there began: guide.md.`);
    expect(words(2).slice(words(1).length)).not.toContain(api);
    session.removeFolder(api);
    await session.send('three');
    expect(words(3).slice(words(2).length)).toContain(`No longer so:\n- Beside the project: ${api} (not a git repository)`);
    // What stands at the head of each request is as it was.
    expect(new Set(requests.map((request) => `${request.system}\0${request.here}`)).size).toBe(1);
    // One that begins with them.
    requests.length = 0;
    await start({ folders: [api] }).send('go');
    const { here, system } = requests[0]!;
    expect(here).toContain(`# Instructions for agents (${join(api, 'AGENTS.md')})\n\nApi: run make.`);
    expect(here).toContain(`- The project: ${project} (not a git repository).\n- Beside the project: ${api} (not a git repository).`);
    expect(system).not.toContain(api);
    expect(words(0)).toBe('');
  });

  it('a member may be given one of them as its own', async () => {
    const { api, start } = setup([]);
    let round = 0;
    const lead = start({
      model: {
        async ask(request) {
          const first = request.messages[0];
          if (first?.role === 'user' && first.who === 'lead') return request.messages.some((one) => one.role === 'tool') ? done : write('m.txt');
          round += 1;
          return round === 1 ? calls({ tool: 'member', args: { task: 'Write it.', folder: api } }) : done;
        },
      },
    });
    await lead.addFolder(api);
    await lead.send('go');
    expect(readFileSync(join(api, 'm.txt'), 'utf8')).toBe('x\n');
    expect(lead.members().map((one) => one.folder)).toEqual([api]);
  });
});
