/** Terminals through the protocol a window speaks, and what a session's agent is told of them. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { openHost, type Host } from '../host.ts';
import type { Notice, Request, Response } from '../protocol.ts';
import { LONG_MS, posixShell } from '../testing.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const shell = (script: string): Answer => said('', [{ tool: 'shell', args: { command: script } }]);
const until = async (check: () => boolean, ms = LONG_MS): Promise<void> => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('it did not come');
    await new Promise((wait) => setTimeout(wait, 10));
  }
};

function setup(answering: (request: ModelRequest) => Answer | Promise<Answer> = () => said('Done.')) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-terminal-requests-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  mkdirSync(join(root, '.sccode'));
  writeFileSync(join(root, '.sccode', 'models.json'), JSON.stringify({ default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } }));
  const notices: Notice[] = [];
  const model: Model = { ask: async (request) => answering(request) };
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: { ...process.env, HOME: root, PS1: '$ ' }, plainShells: true, timeZone: 'UTC' }, (notice) => {
    notices.push(notice);
    // A session's agent asks nobody here: everything is allowed.
    if (notice.notice === 'question') void ask({ kind: 'answer', question: notice.question, value: true }).catch(() => undefined);
  });
  hosts.push(host);
  let id = 0;
  const ask = async <R = Record<string, unknown>>(request: Record<string, unknown>): Promise<R> => {
    const answer = (await host.handle({ id: (id += 1), ...request } as Request)) as Response;
    if (!answer.ok) throw new Error(answer.error);
    return answer as R;
  };
  /** A window on one: what it was told, from its first picture on, saying how much of it is drawn. (That the two screens are the same is `hands/terminal/terminals.test.ts`.) */
  const window = (terminal: string, follow: string) => {
    let at = 0;
    let characters = 0;
    let text = '';
    return {
      begin: () => ask({ kind: 'terminal-follow', terminal, follow }),
      async shows(what: string): Promise<void> {
        const end = Date.now() + LONG_MS;
        for (;;) {
          for (; at < notices.length; at += 1) {
            const one = notices[at]!;
            if (one.notice !== 'terminal-output' || one.follow !== follow) continue;
            const more = 'screen' in one ? one.screen : 'data' in one ? one.data : '';
            text = 'screen' in one ? more : text + more;
            characters += more.length;
            if (more !== '') await ask({ kind: 'terminal-seen', follow, characters });
          }
          if (text.includes(what)) return;
          if (Date.now() > end) throw new Error(`it does not show ${what}: ${JSON.stringify(text)}`);
          await new Promise((wait) => setTimeout(wait, 10));
        }
      },
    };
  };
  const fronts = (): unknown[] => notices.filter((one) => one.notice === 'terminal-front');
  return { root, project, host, notices, ask, window, fronts };
}

interface View { readonly id: string; readonly n: number; readonly name: string; readonly by: string; readonly session?: string; readonly taken: boolean; readonly cwd: string }

describe('a person’s terminal', () => {
  it('opens in the project folder, numbered; what is typed is run, and a second window sees the same screen', async () => {
    const { project, ask, window, notices } = setup();
    expect(await ask({ kind: 'terminals', project, session: 's' })).toMatchObject({ project: real(project), terminals: [], pinned: false });
    const { terminal } = await ask<{ terminal: View }>({ kind: 'terminal-open', project, session: 's', cols: 60, rows: 10 });
    expect(terminal).toMatchObject({ n: 1, by: 'person', taken: false, cwd: real(project) });
    expect(await ask({ kind: 'terminals', project, session: 's' })).toMatchObject({ terminals: [{ id: terminal.id, n: 1 }], front: terminal.id });
    const one = window(terminal.id, 'f1');
    await one.begin();
    await one.shows('$');
    await ask({ kind: 'terminal-write', terminal: terminal.id, data: 'echo out-$((40+2)); pwd\r' });
    await one.shows('out-42');
    await one.shows('project');
    const two = window(terminal.id, 'f2');
    await two.begin();
    await two.shows('out-42');
    await until(() => notices.some((notice) => notice.notice === 'terminals' && notice.project === real(project)));
  });

  it('is there after its session was closed, and gone when it is closed', async () => {
    const { project, ask, window, notices } = setup();
    const { session } = await ask<{ session: string }>({ kind: 'open', project });
    const { terminal } = await ask<{ terminal: View }>({ kind: 'terminal-open', project, session });
    const one = window(terminal.id, 'f1');
    await one.begin();
    await ask({ kind: 'terminal-write', terminal: terminal.id, data: 'echo kept-$((1+1))\r' });
    await one.shows('kept-2');
    await ask({ kind: 'close', session });
    const again = window(terminal.id, 'f2');
    await again.begin();
    await again.shows('kept-2');
    await ask({ kind: 'terminal-close', terminal: terminal.id });
    expect(await ask({ kind: 'terminals', project, session })).toMatchObject({ terminals: [] });
    // Changes are gathered for a moment, so the last word may come after the answer.
    await until(() => {
      const last = notices.findLast((notice) => notice.notice === 'terminals');
      return last?.notice === 'terminals' && last.project === real(project) && last.terminals.length === 0;
    });
    await expect(ask({ kind: 'terminal-write', terminal: terminal.id, data: 'x' })).rejects.toThrow('that terminal is closed');
  });

  it('in another folder when one is named; a folder that is gone is said, nothing opened', async () => {
    const { ask, project, root } = setup();
    const { session } = await ask<{ session: string }>({ kind: 'open', project });
    mkdirSync(join(project, 'web'));
    const { terminal } = await ask<{ terminal: { id: string; project: string; cwd: string } }>({ kind: 'terminal-open', project, session, cwd: join(project, 'web') });
    expect(terminal).toMatchObject({ project: real(project), cwd: real(join(project, 'web')) });
    await expect(ask({ kind: 'terminal-open', project, session, cwd: join(root, 'gone') })).rejects.toThrow(`there is no folder ${real(join(root, 'gone'))}`);
    expect((await ask<{ terminals: unknown[] }>({ kind: 'terminals', project, session })).terminals).toHaveLength(1);
  });

  it('a project folder that is gone, a shell that is not there: said, nothing opened', async () => {
    const { project, ask } = setup();
    await expect(ask({ kind: 'terminal-open', project, session: 's', shell: '/nowhere/sh' })).rejects.toThrow('/nowhere/sh is not a shell of this computer');
    rmSync(project, { recursive: true });
    await expect(ask({ kind: 'terminal-open', project, session: 's' })).rejects.toThrow('the project folder is not there');
    expect(await ask({ kind: 'terminals', project, session: 's' })).toMatchObject({ terminals: [] });
  });

  it('several: the last opened is in front, another when it is chosen, the one before it when it closes', async () => {
    const { project, ask, fronts } = setup();
    const opened: View[] = [];
    for (let k = 0; k < 3; k += 1) opened.push((await ask<{ terminal: View }>({ kind: 'terminal-open', project, session: 's' })).terminal);
    expect(opened.map((one) => one.n)).toEqual([1, 2, 3]);
    // Without a project: every one there is (what is asked about before the app quits).
    expect((await ask<{ terminals: View[] }>({ kind: 'terminals' })).terminals.map((one) => one.id)).toEqual(opened.map((one) => one.id));
    expect(fronts().at(-1)).toMatchObject({ session: 's', front: opened[2]!.id });
    await ask({ kind: 'terminal-front', session: 's', pick: opened[1]!.id });
    expect(fronts().at(-1)).toMatchObject({ front: opened[1]!.id, pinned: false });
    await ask({ kind: 'terminal-front', session: 's', pinned: true });
    expect(fronts().at(-1)).toMatchObject({ front: opened[1]!.id, pinned: true });
    await ask({ kind: 'terminal-close', terminal: opened[1]!.id });
    expect(fronts().at(-1)).toMatchObject({ front: opened[0]!.id, pinned: false });
    await ask({ kind: 'terminal-rename', terminal: opened[2]!.id, name: 'dev server' });
    expect(await ask({ kind: 'terminals', project, session: 's' })).toMatchObject({ terminals: [{ n: 1 }, { n: 3, name: 'dev server' }] });
  });

  it('a window that went away without a word leaves no following behind for ever', async () => {
    const { project, ask, notices } = setup();
    const { terminal } = await ask<{ terminal: View }>({ kind: 'terminal-open', project, session: 's' });
    for (let k = 0; k < 70; k += 1) await ask({ kind: 'terminal-follow', terminal: terminal.id, follow: `f${String(k)}` });
    await until(() => notices.some((notice) => notice.notice === 'terminal-output' && notice.follow === 'f69'));
    await new Promise((wait) => setTimeout(wait, 100));
    notices.length = 0;
    await ask({ kind: 'terminal-write', terminal: terminal.id, data: 'echo here\r' });
    await until(() => notices.some((notice) => notice.notice === 'terminal-output' && notice.follow === 'f69'));
    await new Promise((wait) => setTimeout(wait, 100));
    expect(new Set(notices.flatMap((notice) => (notice.notice === 'terminal-output' ? [notice.follow] : []))).size).toBeLessThanOrEqual(64);
  });
});

describe('the agent’s terminals beside them', () => {
  const texts = (request: ModelRequest): string => JSON.stringify(request.messages);

  it('opened from code, whose it is said, in front when shown; the person types and has it; given back; told to the model as facts', async () => {
    const steps: Answer[] = [
      shell(`sccode call terminal.open '{"name":"agent one"}'`),
      shell(`sccode call terminal.show '{"terminal":1}'; echo shown`),
      said('Opened.'),
      shell(`sccode call terminal.type '{"terminal":1,"text":"echo no"}'`),
      said('It is yours.'),
      said('Mine again.'),
      said('Closed.'),
    ];
    const requests: ModelRequest[] = [];
    const { project, ask, notices, fronts } = setup((request) => {
      requests.push(request);
      return steps.shift() ?? said('Nothing.');
    });
    const { session } = await ask<{ session: string }>({ kind: 'open', project });
    const turn = async (text: string): Promise<void> => {
      const from = notices.length;
      await ask({ kind: 'send', session, text });
      await until(() => notices.slice(from).some((notice) => (notice.notice === 'turn' && !notice.running)), 20000);
    };
    await turn('Open one.');
    const { terminals, front } = await ask<{ terminals: View[]; front?: string }>({ kind: 'terminals', project, session });
    expect(terminals).toMatchObject([{ n: 1, name: 'agent one', by: 'agent', session, taken: false }]);
    const { id } = terminals[0]!;
    expect(front).toBe(id);
    expect(fronts()).toContainEqual(expect.objectContaining({ session, front: id, show: true }));

    await ask({ kind: 'terminal-write', terminal: id, data: '#' });
    expect((await ask<{ terminals: View[] }>({ kind: 'terminals', project, session })).terminals[0]).toMatchObject({ taken: true });
    await turn('Type in it.');
    expect(texts(requests.at(-2)!)).toContain('The person has taken the keyboard of terminal 1 (agent one): it takes nothing from you until they give it back; it can be read.');
    // What it tried is refused, with the reason.
    expect(texts(requests.at(-1)!)).toMatch(/person/);

    await ask({ kind: 'terminal-give-back', terminal: id });
    await turn('And now?');
    expect(texts(requests.at(-1)!)).toContain('The person has given terminal 1 (agent one) back: it takes your input again.');
    await ask({ kind: 'terminal-close', terminal: id });
    await turn('And now?');
    expect(texts(requests.at(-1)!)).toContain('The person closed terminal 1 (agent one).');
    // Each said once.
    expect(texts(requests.at(-1)!).split('it takes nothing from you until they give it back; it can be read').length).toBe(2);
  }, 60000);

  it('end with their session; the person’s do not', async () => {
    const steps: Answer[] = [shell(`sccode call terminal.open '{}'`), said('Opened.')];
    const { project, ask, notices } = setup(() => steps.shift() ?? said('Nothing.'));
    const { session } = await ask<{ session: string }>({ kind: 'open', project });
    const mine = (await ask<{ terminal: View }>({ kind: 'terminal-open', project, session })).terminal;
    await ask({ kind: 'send', session, text: 'Open one.' });
    await until(() => notices.some((notice) => (notice.notice === 'turn' && !notice.running)), 20000);
    expect((await ask<{ terminals: View[] }>({ kind: 'terminals', project, session })).terminals.map((one) => one.by)).toEqual(['person', 'agent']);
    await ask({ kind: 'close', session });
    expect((await ask<{ terminals: View[] }>({ kind: 'terminals', project, session })).terminals.map((one) => one.id)).toEqual([mine.id]);
  }, 60000);
});
