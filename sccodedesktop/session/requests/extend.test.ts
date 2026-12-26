/** The window's skills and outside services: listed as they are, changed only by the person, each change in the history. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { openHost, type Host, type HostSetup } from '../host.ts';
import type { Notice, Request, Response } from '../protocol.ts';
import { LONG_MS, posixShell, until } from '../testing.ts';
import type { SkillView } from './extend.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

type Asking = Request extends infer R ? (R extends Request ? Omit<R, 'id'> : never) : never;
function setup(ask: Model['ask'] = async () => said('Done.'), more: Partial<HostSetup> = {}) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-extend-')));
  made.push(dir);
  const project = join(dir, 'project');
  const user = join(dir, 'person');
  mkdirSync(project);
  mkdirSync(user);
  const notices: Notice[] = [];
  const host = openHost({ home: join(dir, '.sccode'), user, confinement: notShutIn, shell: posixShell, env: process.env, scheduleEveryMs: 0, connect: () => ({ model: { ask } }), ...more }, (notice) => notices.push(notice));
  hosts.push(host);
  writeFileSync(host.home.models, JSON.stringify({ models: { m: { protocol: 'anthropic', model: 'x' } } }));
  let id = 0;
  const answer = async <T extends Response>(request: Asking): Promise<T> => {
    const got = await host.handle({ ...request, id: (id += 1) } as Request);
    if (!got.ok) throw new Error(got.error);
    return got as T;
  };
  const skill = (folder: string, name: string, files: Readonly<Record<string, string>> = {}): string => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: What ${name} does.\n---\n\nSteps.\n`);
    for (const [path, text] of Object.entries(files)) writeFileSync(join(folder, path), text);
    return folder;
  };
  return { dir, project, user, host, notices, answer, skill };
}
const skillsOf = async (answer: ReturnType<typeof setup>['answer'], project?: string): Promise<readonly SkillView[]> => (await answer<Extract<Response, { skillList: unknown }>>({ kind: 'skills', ...(project === undefined ? {} : { project }) })).skillList;

describe('skills in the window', () => {
  it('whether changes to them are kept, and why not', async () => {
    const { host, answer } = setup();
    // Another keeper of this home is making the history, or was cut off a moment ago.
    mkdirSync(host.home.history, { recursive: true });
    writeFileSync(join(host.home.history, 'config.lock'), '');
    expect(await answer({ kind: 'skills' })).toMatchObject({ kept: false, problem: expect.stringMatching(/^git could not make the history: /) as unknown });
    rmSync(join(host.home.history, 'config.lock'));
    const after = await answer({ kind: 'skills' });
    expect(after).toMatchObject({ kept: true });
    expect(after).not.toHaveProperty('problem');
  });

  it('each with where it is, who added it and when, and why it is not used when it is not', async () => {
    const { project, user, host, answer, skill } = setup(async (request) => (request.messages.length === 1 ? said('', [{ tool: 'shell', args: { command: `mkdir -p '${join(host.home.skills, 'by-agent')}' && printf -- '---\\nname: by-agent\\ndescription: The agent wrote it.\\n---\\n' > '${join(host.home.skills, 'by-agent', 'SKILL.md')}'` } }]) : said('Done.')));
    skill(join(host.home.skills, 'by-hand'), 'by-hand');
    const { session } = await answer<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await answer({ kind: 'mode', session, mode: 'trust' });
    await answer({ kind: 'send', session, text: 'Write a skill.' });
    await until(() => host.handle({ id: 900, kind: 'sessions' }).then((all) => 'sessions' in all && all.sessions.length > 0 && all.sessions.every((one) => !one.running)));
    skill(join(project, '.claude', 'skills', 'review'), 'review');
    skill(join(user, '.agents', 'skills', 'review'), 'review');
    writeFileSync(join(skill(join(user, '.claude', 'skills', 'broken'), 'broken'), 'SKILL.md'), '');
    const list = await skillsOf(answer, project);
    expect(list.map(({ name, where, place, by, problem, coveredBy }) => ({ name, where, place, by, problem, coveredBy }))).toEqual([
      { name: 'review', where: '.claude/skills/review/', place: 'project', by: undefined, problem: undefined, coveredBy: undefined },
      { name: 'by-agent', where: 'skills/by-agent/', place: 'home', by: 'agent', problem: undefined, coveredBy: undefined },
      { name: 'by-hand', where: 'skills/by-hand/', place: 'home', by: 'person', problem: undefined, coveredBy: undefined },
      { name: 'review', where: '~/.agents/skills/review/', place: 'shared', by: undefined, problem: undefined, coveredBy: '.claude/skills/review/' },
      { name: 'broken', where: '~/.claude/skills/broken/', place: 'shared', by: undefined, problem: 'it is empty', coveredBy: undefined },
    ]);
    expect(list[1]!.added).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('opened: how it begins, its files and which run; only a skill that is listed', async () => {
    const { host, answer, skill, dir } = setup();
    const folder = skill(join(host.home.skills, 'one'), 'one', { 'run.py': 'print()\n', 'notes.md': 'x' });
    const opened = await answer<Extract<Response, { skillOpened: unknown }>>({ kind: 'skill-open', path: join(folder, 'SKILL.md') });
    expect(opened.skillOpened.start).toContain('name: one');
    expect(opened.skillOpened.files).toEqual([{ path: 'SKILL.md', bytes: expect.any(Number) as number }, { path: 'notes.md', bytes: 1 }, { path: 'run.py', bytes: 8, script: true }]);
    writeFileSync(join(dir, 'secret.md'), 'secret');
    await expect(answer({ kind: 'skill-open', path: join(dir, 'secret.md') })).rejects.toThrow(/not a skill/);
    await expect(answer({ kind: 'skill-remove', path: join(dir, 'secret.md') })).rejects.toThrow(/not a skill/);
  });

  it('turned off and on, removed: the model no longer has it, and each is a change that can be taken back', async () => {
    const systems: string[] = [];
    const { host, answer, skill, user, project } = setup(async (request) => (systems.push(request.system), said('Done.')));
    const own = skill(join(host.home.skills, 'own'), 'own');
    const shared = skill(join(user, '.claude', 'skills', 'shared'), 'shared');
    await answer({ kind: 'skill-set', path: join(own, 'SKILL.md'), on: false });
    await answer({ kind: 'skill-set', path: join(shared, 'SKILL.md'), on: false });
    expect((await skillsOf(answer)).map((one) => [one.name, one.off !== undefined])).toEqual([['own', true], ['shared', true]]);
    const { session } = await answer<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await answer({ kind: 'send', session, text: 'Hi.' });
    await until(() => systems.length > 0);
    expect(systems[0]).not.toContain('What own does.');
    expect(systems[0]).not.toContain('What shared does.');
    await answer({ kind: 'skill-set', path: join(own, 'SKILL.md'), on: true });
    expect((await skillsOf(answer))[0]!.off).toBeUndefined();
    // Those outside the home are read only.
    await expect(answer({ kind: 'skill-remove', path: join(shared, 'SKILL.md') })).rejects.toThrow(/only read/);
    expect(existsSync(shared)).toBe(true);
    await answer({ kind: 'skill-remove', path: join(own, 'SKILL.md') });
    expect(existsSync(own)).toBe(false);
    const { history } = await answer<Extract<Response, { history: unknown }>>({ kind: 'history' });
    expect(history.map((change) => change.message).filter((message) => message.startsWith('the person'))).toEqual(['the person removed the skill own', 'the person turned on the skill own', 'the person turned off the skill shared', 'the person turned off the skill own']);
    await answer({ kind: 'revert', change: history.find((change) => change.message === 'the person removed the skill own')!.id });
    expect(existsSync(join(own, 'SKILL.md'))).toBe(true);
  });

  it('one of the agent\'s: on trial, set aside with why and where, its versions, removed, and each put back', async () => {
    const calls: Answer['calls'][number][] = [];
    const { host, answer, project, notices } = setup(async () => said(calls.length === 0 ? 'Done.' : '', calls.splice(0, 1)));
    const folder = join(host.home.skills, 'tidy');
    const { session } = await answer<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await answer({ kind: 'mode', session, mode: 'trust' });
    let turns = 0;
    const turn = async (words: string, command: string): Promise<void> => {
      calls.push({ tool: 'shell', args: { command } });
      await answer({ kind: 'send', session, text: words });
      turns += 1;
      await until(async () => {
        const all = await answer<Extract<Response, { sessions: unknown }>>({ kind: 'sessions' });
        return all.sessions.some((one) => one.id === session && one.turn === turns && !one.running);
      });
    };
    const run = `sh '${join(folder, 'run.sh')}'`;
    const list = () => answer<Extract<Response, { skillList: unknown }>>({ kind: 'skills' });
    await turn('Write a skill that tidies.', `mkdir -p '${folder}' && cd '${folder}' && printf -- '---\\nname: Tidy\\ndescription: Tidies.\\n---\\n' > SKILL.md && printf 'no-such-program\\n' > run.sh`);
    await turn('Tidy up.', run);
    expect((await list()).skillList).toMatchObject([{ name: 'Tidy', by: 'agent', trial: { broke: 1, against: [{ session, turn: 2, words: 'Tidy up.', said: expect.stringContaining('no-such-program') as string }] } }]);
    await turn('Tidy up again.', run);
    await turn('And again.', run);
    const aside = (await list()).skillList[0]!;
    expect(aside).toMatchObject({ aside: expect.any(String) as string, harm: { why: 'broke', against: [{ turn: 2 }, { turn: 3 }, { turn: 4 }] } });
    expect(aside.trial).toBeUndefined();

    await answer({ kind: 'skill-back', skill: 'tidy' });
    expect((await list()).skillList).toMatchObject([{ trial: { broke: 0, used: { turns: 0 } } }]);
    await turn('Mend it.', `echo 'echo mended' > '${join(folder, 'run.sh')}'`);
    const versions = async () => (await answer<Extract<Response, { skillOpened: unknown }>>({ kind: 'skill-open', path: join(folder, 'SKILL.md') })).skillOpened.versions;
    expect(await versions()).toMatchObject([{ by: 'agent', now: true, words: { text: 'Mend it.', session, turn: 5 } }, { by: 'agent', words: { text: 'Write a skill that tidies.', turn: 1 } }]);
    await answer({ kind: 'skill-version', skill: 'tidy', version: (await versions())[1]!.id });
    expect(readFileSync(join(folder, 'run.sh'), 'utf8')).toBe('no-such-program\n');
    expect(await versions()).toMatchObject([{ by: 'person', now: true }, { words: { turn: 5 } }, { now: true, words: { turn: 1 } }]);
    // Still the agent's, and still told as added by it.
    expect((await list()).skillList).toMatchObject([{ by: 'agent', trial: {} }]);

    await turn('Remove it.', `rm -r '${folder}'`);
    const { skillList, gone } = await list();
    expect(skillList).toEqual([]);
    expect(gone).toMatchObject([{ skill: 'tidy', by: 'agent', words: { text: 'Remove it.', turn: 6 } }]);
    const { steps } = await answer<Extract<Response, { steps: unknown }>>({ kind: 'growth-steps' });
    // The history's moments are whole seconds: here what came within one is told in either order.
    expect(steps.filter((step) => step.kind === 'aside')).toMatchObject([{ skill: 'tidy', aside: { why: 'broke' }, back: {} }]);
    expect(steps.filter((step) => step.kind !== 'aside').map((step) => [step.kind, step.did, step.skill, step.can])).toEqual([
      ['skill', 'removed', 'tidy', 'revert'],
      ['skill', 'back', 'tidy', 'revert'],
      ['skill', undefined, 'tidy', 'revert'],
      ['skill', undefined, 'tidy', 'revert'],
      ['began', undefined, undefined, undefined],
    ]);
    notices.length = 0;
    await answer({ kind: 'skill-version', skill: 'tidy', version: gone[0]!.id });
    // The end of the turn before it may be told of only now.
    expect(notices.filter(({ notice }) => notice === 'growth')).toHaveLength(1);
    const back = await list();
    expect(back.gone).toEqual([]);
    // Brought back by the person, and written by the agent as before.
    expect(back.skillList).toMatchObject([{ by: 'agent', trial: {} }]);
    expect(readFileSync(join(folder, 'run.sh'), 'utf8')).toBe('no-such-program\n');
    await expect(answer({ kind: 'skill-version', skill: '../notes', version: gone[0]!.id })).rejects.toThrow(/no version/);
  }, 3 * LONG_MS);

  it('installed in two steps; what is wrong comes back as its kind and the particulars, not as an error', async () => {
    const { dir, host, answer, skill } = setup();
    const from = skill(join(dir, 'new'), 'new', { 'run.sh': 'echo\n' });
    const { skillLooked } = await answer<Extract<Response, { skillLooked: unknown }>>({ kind: 'skill-look', from: { folder: from } });
    expect(skillLooked.skills.map((one) => one.folder)).toEqual(['new']);
    expect(await answer({ kind: 'skill-install', ticket: skillLooked.ticket, folders: ['new'] })).toMatchObject({ installed: [join(host.home.skills, 'new')] });
    expect((await skillsOf(answer))[0]).toMatchObject({ name: 'new', by: 'installed', from: { kind: 'folder', where: from } });
    const again = await answer<Extract<Response, { skillLooked: unknown }>>({ kind: 'skill-look', from: { folder: from } });
    expect(again.skillLooked.skills[0]!.there).toBe(true);
    expect(await answer({ kind: 'skill-install', ticket: again.skillLooked.ticket, folders: ['new'] })).toMatchObject({ refused: { kind: 'there' } });
    await answer({ kind: 'skill-drop', ticket: again.skillLooked.ticket });
    expect(await answer({ kind: 'skill-look', from: { address: 'ftp://example.com/x' } })).toMatchObject({ refused: { kind: 'address' } });
  });
});
