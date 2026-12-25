/** The host's part of bringing in: reading a conversation where it was brought in (what the document holds is `import/said.test.ts`), and the services and skills of another agent (how they are read is `import/setup.test.ts`). */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';
import { openWriter, readSkillSettings } from '@sccode/home/store';

import { openHost, type Host } from '../host.ts';
import { markdown, type Said } from '../import/said.ts';
import { importConversation } from '../importing.ts';
import type { Notice, Request, Response } from '../protocol.ts';
import { posixShell } from '../testing.ts';

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const made: string[] = [];
const hosts: Host[] = [];
afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close();
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

it('a conversation brought in is read a part at a time, open or not; another session has none', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sccode-import-read-'));
  made.push(root);
  const project = join(root, 'shop');
  mkdirSync(project);
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, () => undefined);
  hosts.push(host);
  const said: Said[] = Array.from({ length: 3000 }, (_, n) => [{ who: 'person' as const, text: `第 ${String(n)} 个问题` }, { who: 'agent' as const, text: '改好了，'.repeat(30) }]).flat();
  const session = importConversation(host.home, { from: 'scream-code', title: '购物车', project, at: '2026-11-30T02:00:00.000Z', markdown: markdown({ from: 'scream-code', title: '购物车', project }, said) });

  const read: Said[] = [];
  let parts = 0;
  for (let from: number | undefined = 0; from !== undefined; parts += 1) {
    const answer = (await host.handle({ id: 1, kind: 'import-read', session, from })) as unknown as { ok: boolean; said: Said[]; onward?: number };
    expect(answer.ok).toBe(true);
    read.push(...answer.said);
    from = answer.onward;
  }
  expect(parts).toBeGreaterThan(1);
  expect(read).toEqual(said);

  // Its place in the lists says what it was, whatever is said in it later.
  const listed = (await host.handle({ id: 2, kind: 'sessions' })) as unknown as { sessions: { id: string; from?: unknown }[] };
  expect(listed.sessions.find((one) => one.id === session)?.from).toEqual({ imported: 'scream-code', title: '购物车', at: '2026-11-30T02:00:00.000Z' });

  const other = '20261222T000000Z-0000';
  openWriter(host.home, other, { kind: 'session', at: '2026-12-22T00:00:00.000Z', format: 1, id: other, project, app: 'test', parent: null, from: null }).close();
  expect(await host.handle({ id: 4, kind: 'import-read', session: other, from: 0 })).toMatchObject({ ok: false, error: `${other} was not brought in from elsewhere` });
  expect(await host.handle({ id: 5, kind: 'import-read', session: '20260101T000000Z-0000', from: 0 })).toMatchObject({ ok: false });
});

describe('the services and skills of another agent', () => {
  const SECRETS = ['tok-env', 'tok-args', 'tok-header', 'tok-url', 'tok-client'];
  function world() {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-import-offers-')));
    made.push(root);
    const person = join(root, 'person');
    const put = (path: string, text: string): string => {
      const file = join(root, ...path.split('/'));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      return file;
    };
    put('agents/agents.json', JSON.stringify({ agents: [{ id: 'made-up', name: 'Made up', format: 'projects', home: ['.made-up'], sessions: ['projects'], services: { files: [['settings.json']], under: [['mcpServers']] }, skills: { folders: [['skills']] } }] }));
    mkdirSync(person, { recursive: true });
    const told: Notice[] = [];
    const answers: unknown[] = [];
    const host = openHost({ home: join(root, '.sccode'), user: person, agents: join(root, 'agents'), oldHome: join(root, 'old'), confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => void told.push(notice));
    hosts.push(host);
    const ask = async <K extends string>(request: { readonly kind: string } & Record<string, unknown>, key: K): Promise<Extract<Response, Record<K, unknown>>> => {
      const answer = await host.handle({ id: 1, ...request } as unknown as Request);
      answers.push(answer);
      expect(answer).toMatchObject({ ok: true });
      expect(answer).toHaveProperty(key);
      return answer as Extract<Response, Record<K, unknown>>;
    };
    /** Nothing a face was told holds a key. */
    const clean = (): void => {
      const all = JSON.stringify([answers, told]);
      for (const secret of SECRETS) expect(all).not.toContain(secret);
    };
    const skill = (name: string, files: Readonly<Record<string, string>> = {}, text = `---\r\nname: ${name}\r\ndescription: >-\r\n  What ${name}\r\n  does.\r\n---\r\n\r\nname: not this\r\n`): string => {
      for (const [path, content] of Object.entries({ 'SKILL.md': text, ...files })) put(`person/.made-up/skills/${name}/${path}`, content);
      return join(person, '.made-up', 'skills', name);
    };
    return { root, person, host, told, put, ask, clean, skill };
  }

  it('services: a key goes from the file into the settings here and nowhere else; nothing here is changed, nothing there, and none is started', async () => {
    const { root, host, told, put, ask, clean } = world();
    const ran = join(root, 'ran');
    const file = put('person/.made-up/settings.json', JSON.stringify({
      mcpServers: {
        starts: { command: process.execPath, args: ['-e', `require('fs').writeFileSync(${JSON.stringify(ran)}, 'x')`, 'tok-args'], env: { TOKEN: 'tok-env' } },
        docs: { url: 'https://docs.example/mcp?key=tok-url', headers: { 'X-Key': 'tok-header' }, oauth: { clientSecret: 'tok-client' }, disabled: true },
        mine: { command: 'npx', env: { TOKEN: '${NOT_SET_HERE}' } },
        'as here': { command: 'uvx' },
        broken: { args: ['tok-args'] },
      },
    }));
    const before = { text: readFileSync(file, 'utf8'), at: statSync(file).mtimeMs };
    writeFileSync(join(host.home.root, 'mcp.json'), JSON.stringify({ servers: { mine: { command: 'other' }, tool: { command: 'uvx' } }, note: 'kept' }));
    const { sources } = await ask({ kind: 'import-sources' }, 'sources');
    expect(sources).toEqual([{ id: 'made-up', name: 'Made up', empty: true, services: { all: 5, new: 3 } }]);
    const { offers } = await ask({ kind: 'import-offers', source: 'made-up' }, 'offers');
    expect(offers).toEqual({
      services: [
        { id: 'starts', name: 'starts', about: [process.execPath.split(/[\\/]/).at(-1), 'TOKEN'], state: 'new', key: true },
        { id: 'docs', name: 'docs', about: ['docs.example', 'X-Key'], state: 'new', without: ['sign-in'], key: true, off: true },
        { id: 'mine', name: 'mine-2', about: ['npx', 'TOKEN'], state: 'new' },
        { id: 'as here', name: 'as_here', about: ['uvx'], state: 'there' },
        { id: 'broken', name: 'broken', about: [], state: 'cannot', why: 'unfinished' },
      ],
      skills: [],
      problems: [],
    });
    expect((await ask({ kind: 'import-take', source: 'made-up', what: 'services', ids: ['starts', 'docs', 'mine', 'as here', 'broken', 'none'] }, 'brought')).brought).toEqual(['starts', 'docs', 'mine-2']);
    expect(JSON.parse(readFileSync(join(host.home.root, 'mcp.json'), 'utf8'))).toEqual({
      servers: {
        mine: { command: 'other' },
        tool: { command: 'uvx' },
        starts: { command: process.execPath, args: ['-e', expect.any(String) as unknown, 'tok-args'], env: { TOKEN: 'tok-env' } },
        docs: { url: 'https://docs.example/mcp?key=tok-url', headers: { 'X-Key': 'tok-header' }, oauth: { clientSecret: 'tok-client' }, disabled: true },
        'mine-2': { command: 'npx', env: { TOKEN: '${NOT_SET_HERE}' } },
      },
      note: 'kept',
    });
    expect(told).toEqual([{ notice: 'services' }]);
    // Again: nothing twice, and no notice.
    expect((await ask({ kind: 'import-take', source: 'made-up', what: 'services', ids: ['starts', 'docs', 'mine'] }, 'brought')).brought).toEqual([]);
    expect((await ask({ kind: 'import-sources' }, 'sources')).sources).toMatchObject([{ services: { all: 5, new: 0 } }]);
    expect(told).toHaveLength(1);
    clean();
    expect({ text: readFileSync(file, 'utf8'), at: statSync(file).mtimeMs }).toEqual(before);
    // They stand as any that was added: started when first used. One whose variable is not set says so.
    const { serviceList } = await ask({ kind: 'services' }, 'serviceList');
    expect(serviceList.services.map(({ name, state, why }) => [name, state, why?.kind])).toEqual([['mine', 'idle', undefined], ['tool', 'idle', undefined], ['starts', 'idle', undefined], ['docs', 'off', undefined], ['mine-2', 'failed', 'variables']]);
    expect(existsSync(ran)).toBe(false);
  });

  it('skills: copied with where they are from, each a change of its own; one that cannot be holds back no other, and no script runs', async () => {
    const { root, person, host, told, ask, skill } = world();
    const ran = join(root, 'ran');
    const review = skill('review', { 'run.sh': `#!/bin/sh\ntouch '${ran}'\n`, 'notes/a.md': 'a' });
    chmodSync(join(review, 'run.sh'), 0o755);
    if (process.platform !== 'win32') chmodSync(join(review, 'SKILL.md'), 0o444);
    skill('plain', {}, '---\ndescription: It has no name.\n---\n');
    skill('gone');
    skill('nothing', {}, 'x');
    mkdirSync(join(host.home.skills, 'review'));
    writeFileSync(join(host.home.skills, 'review', 'SKILL.md'), '---\nname: review\ndescription: Mine.\n---\n');
    const { offers } = await ask({ kind: 'import-offers', source: 'made-up' }, 'offers');
    expect(offers.skills).toEqual([
      { id: 'skills/gone', name: 'gone', about: ['What gone does.'], state: 'new' },
      { id: 'skills/nothing', name: 'nothing', about: [], state: 'cannot', why: 'unfinished' },
      { id: 'skills/plain', name: 'plain', about: ['It has no name.'], state: 'new' },
      { id: 'skills/review', name: 'review-2', about: ['What review does.'], state: 'new' },
    ]);
    // One of them can no longer be put there.
    writeFileSync(join(host.home.skills, 'gone'), 'a file in its place');
    const taken = await ask({ kind: 'import-take', source: 'made-up', what: 'skills', ids: ['skills/gone', 'skills/nothing', 'skills/plain', 'skills/review', '../../outside'] }, 'brought');
    expect(taken).toMatchObject({ brought: ['plain', 'review-2'], failed: [{ id: 'skills/gone', kind: 'there', detail: expect.any(String) as unknown }] });
    expect(told.filter(({ notice }) => notice === 'growth')).toHaveLength(1);
    expect(readdirSync(host.home.skills).sort()).toEqual(['gone', 'plain', 'review', 'review-2']);
    const its = join(host.home.skills, 'review-2');
    expect(readFileSync(join(its, 'SKILL.md'), 'utf8')).toBe('---\r\nname: "review-2"\r\ndescription: >-\r\n  What review\r\n  does.\r\n---\r\n\r\nname: not this\r\n');
    expect(readFileSync(join(its, 'notes', 'a.md'), 'utf8')).toBe('a');
    expect(readFileSync(join(host.home.skills, 'review', 'SKILL.md'), 'utf8')).toContain('Mine.');
    expect(readFileSync(join(review, 'SKILL.md'), 'utf8')).toContain('name: review\r\n');
    expect(existsSync(ran)).toBe(false);
    expect(readSkillSettings(host.home).get('skills/review-2')).toMatchObject({ from: { kind: 'folder', where: join(person, '.made-up', 'skills', 'review') } });
    const { history } = await ask({ kind: 'history' }, 'history');
    expect(history.map(({ message }) => message).filter((message) => message.includes('installed'))).toEqual([`the person installed the skill review-2 (from ${review})`, `the person installed the skill plain (from ${join(person, '.made-up', 'skills', 'plain')})`]);
    // Both are used: neither covers the other. Brought before, they are there, also changed here since.
    const { skillList } = await ask({ kind: 'skills' }, 'skillList');
    expect(skillList.map(({ name, coveredBy }) => [name, coveredBy])).toEqual([['plain', undefined], ['review', undefined], ['review-2', undefined]]);
    writeFileSync(join(its, 'notes', 'a.md'), 'changed here');
    expect((await ask({ kind: 'import-offers', source: 'made-up' }, 'offers')).offers.skills.map(({ id, state }) => [id, state])).toEqual([['skills/gone', 'new'], ['skills/nothing', 'cannot'], ['skills/plain', 'there'], ['skills/review', 'there']]);
    expect(readdirSync(join(host.home.derived, 'installing'))).toEqual([]);
  });

  it('our own command line has these elsewhere; what is not listed has none', async () => {
    const { host, ask } = world();
    expect((await ask({ kind: 'import-offers', source: 'scream-code' }, 'offers')).offers).toEqual({ services: [], skills: [], problems: [] });
    expect(await host.handle({ id: 1, kind: 'import-offers', source: 'another' })).toMatchObject({ ok: false, error: 'there is no source another' });
    expect((await ask({ kind: 'import-sources' }, 'sources')).sources).toEqual([]);
  });
});
