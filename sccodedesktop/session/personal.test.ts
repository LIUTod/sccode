/** The person's own instructions for every agent, read and changed in the window: the file other programs share, and what a session is told of it. */

import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { hashOf, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { SIDE_BYTES } from './fileside.ts';
import { openHost, type Host } from './host.ts';
import type { Notice, Request, Response } from './protocol.ts';
import { posixShell, until } from './testing.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
type Own = Extract<Response, { readonly personal: unknown }>;

function world({ user = true, before }: { readonly user?: boolean; readonly before?: string | Buffer } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-personal-'));
  made.push(root);
  const [person, project] = [join(root, 'person'), join(root, 'project')];
  for (const folder of [person, project]) mkdirSync(folder);
  const path = join(person, '.agents', 'AGENTS.md');
  if (before !== undefined) {
    mkdirSync(join(person, '.agents'));
    writeFileSync(path, before);
  }
  const notices: Notice[] = [];
  const asked: ModelRequest[] = [];
  const answer: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' };
  const model: Model = { ask: async (request) => (asked.push(request), answer) };
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0, ...(user ? { user: person } : {}) }, (notice) => notices.push(notice));
  hosts.push(host);
  let id = 0;
  const ask = async <R extends Response>(request: Record<string, unknown>): Promise<R> => (await host.handle({ id: (id += 1), ...request } as Request)) as R;
  const look = async (): Promise<Own['personal']> => (await ask<Own>({ kind: 'own-instructions' })).personal;
  const save = async (text: string, was?: string): Promise<Own> => ask<Own>({ kind: 'own-instructions', save: { text, ...(was === undefined ? {} : { was }) } });
  const begin = async (): Promise<string> => {
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' } } }, keys: { main: 'k' } });
    return (await ask<Extract<Response, { readonly lines: unknown }>>({ kind: 'open', project })).session;
  };
  /** What the next request of a session has. */
  const request = async (session: string): Promise<string> => {
    const [before, over] = [asked.length, notices.length];
    await ask({ kind: 'send', session, text: 'Hello' });
    await until(() => notices.slice(over).some((notice) => notice.notice === 'turn' && notice.session === session && !notice.running));
    return JSON.stringify(asked[before]);
  };
  /** What a new session of the project is told. */
  const told = async (): Promise<string> => request(await begin());
  return { root, person, project, path, ask, look, save, begin, request, told };
}

describe('the person\'s own instructions for every agent', () => {
  it('are not there: nothing is told of them, and none is made by looking; written, the next session has them', async () => {
    const { path, look, save, told } = world();
    expect(await look()).toEqual({ path, most: 64_000 });
    expect(existsSync(join(path, '..'))).toBe(false);
    expect(await told()).not.toContain('Instructions for agents');
    const { edited, personal } = await save('Answer in Chinese.\nUse short sentences.\n');
    expect(edited).toEqual({ hash: hashOf('Answer in Chinese.\nUse short sentences.\n') });
    expect(personal).toMatchObject({ path, file: { text: 'Answer in Chinese.\nUse short sentences.\n', hash: edited!.hash } });
    expect(readFileSync(path, 'utf8')).toBe('Answer in Chinese.\nUse short sentences.\n');
    const text = await told();
    expect(text).toContain(`# Instructions for agents (${JSON.stringify(path).slice(1, -1)})`);
    expect(text).toContain('Answer in Chinese.\\nUse short sentences.');
  });

  it('changed while a session is under way: it is told so with its next request, once, and that the file holds what it says now', async () => {
    const { path, save, begin, request } = world({ before: 'Answer in Chinese.\n' });
    const session = await begin();
    const news = `# Instructions for agents (${JSON.stringify(path).slice(1, -1)}): changed; the file holds what it says now.`;
    expect(await request(session)).not.toContain(news);
    await save('Answer in English.\n', hashOf('Answer in Chinese.\n'));
    expect((await request(session)).split(news)).toHaveLength(2);
    expect((await request(session)).split(news)).toHaveLength(2);
  });

  it('emptied: the file stays, empty, and nothing is told of it', async () => {
    const { path, look, save, told } = world({ before: 'Answer in Chinese.\n' });
    expect((await save('', (await look()).file!.hash)).edited).toEqual({ hash: hashOf('') });
    expect(readFileSync(path, 'utf8')).toBe('');
    expect(await told()).not.toContain('Instructions for agents');
    // And written again.
    expect((await save('Be brief.', hashOf(''))).edited?.why).toBeUndefined();
    expect(readFileSync(path, 'utf8')).toBe('Be brief.');
  });

  it('keep their line ends, rights and encoding', async () => {
    const { path, look, save } = world({ before: 'one\r\ntwo\r\n' });
    chmodSync(path, 0o600);
    await save('one\ntwo and a half\nthree', (await look()).file!.hash);
    expect(readFileSync(path, 'utf8')).toBe('one\r\ntwo and a half\r\nthree\r\n');
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
    writeFileSync(path, Buffer.from('\ufeff用简体中文\n', 'utf16le'));
    const { file } = await look();
    expect(file).toMatchObject({ text: '用简体中文\n', encoding: 'utf-16le' });
    await save('用繁体中文', file!.hash);
    expect(readFileSync(path)).toEqual(Buffer.from('\ufeff用繁体中文\n', 'utf16le'));
  });

  it('changed by another program meanwhile, or made by it, or taken away: not written over, and what is there is given back', async () => {
    const { path, look, save } = world({ before: 'one\n' });
    const { hash } = (await look()).file!;
    writeFileSync(path, 'theirs\n');
    const refused = await save('mine', hash);
    expect(refused.edited).toMatchObject({ why: 'changed', hash: hashOf('theirs\n') });
    expect(refused.personal.file).toMatchObject({ text: 'theirs\n', hash: hashOf('theirs\n') });
    expect((await save('mine')).edited).toMatchObject({ why: 'changed' });
    expect(readFileSync(path, 'utf8')).toBe('theirs\n');
    rmSync(path);
    expect(await save('mine', hash)).toMatchObject({ edited: { why: 'gone' }, personal: { path } });
    expect(existsSync(path)).toBe(false);
  });

  it('through a link of the person\'s, the file it leads to is written and the link stays; not one to what sccode keeps shut', async () => {
    const { root, person, path, look, save, ask } = world();
    mkdirSync(join(person, '.agents'));
    mkdirSync(join(root, 'own'));
    writeFileSync(join(root, 'own', 'agents.md'), 'one\n');
    symlinkSync(join(root, 'own', 'agents.md'), path);
    expect((await save('two', (await look()).file!.hash)).edited?.why).toBeUndefined();
    expect(readFileSync(join(root, 'own', 'agents.md'), 'utf8')).toBe('two\n');
    expect(lstatSync(path).isSymbolicLink()).toBe(true);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' } } }, keys: { main: 'k-secret' } });
    const keys = join(root, '.sccode', 'keys.json');
    const kept = readFileSync(keys, 'utf8');
    rmSync(path);
    symlinkSync(keys, path);
    const shut = await look();
    expect(shut.problem).toBeDefined();
    expect(JSON.stringify(shut)).not.toContain('k-secret');
    expect((await save('mine', hashOf(kept))).edited).toMatchObject({ why: 'refused' });
    expect(readFileSync(keys, 'utf8')).toBe(kept);
  });

  it('that cannot be read or written say why', async () => {
    const { path, look, save } = world({ before: Buffer.from([0, 1, 2, 3]) });
    // No text: how large it is, and nothing to change it with.
    expect((await look()).file).toEqual({ bytes: 4 });
    expect((await save('mine', hashOf(readFileSync(path)))).edited).toMatchObject({ why: 'refused' });
    // Nor one too long to be shown.
    writeFileSync(path, 'x'.repeat(SIDE_BYTES + 1));
    expect(await look()).toEqual({ path, most: 64_000, file: { bytes: SIDE_BYTES + 1, big: true } });
    expect((await save('mine')).edited).toMatchObject({ why: 'refused' });
    expect(readFileSync(path)).toHaveLength(SIDE_BYTES + 1);
    rmSync(path);
    mkdirSync(path);
    expect((await look()).problem).toBeDefined();
    rmSync(path, { recursive: true });
    if (process.platform === 'win32' || process.getuid?.() === 0) return;
    chmodSync(join(path, '..'), 0o500);
    expect((await save('mine')).edited).toMatchObject({ why: 'refused', said: expect.stringMatching(/EACCES|EPERM/) as string });
    // In a folder that cannot be entered.
    chmodSync(join(path, '..'), 0);
    expect(await look()).toMatchObject({ path, problem: expect.stringMatching(/EACCES|EPERM/) as string });
    expect((await save('mine')).edited).toMatchObject({ why: 'refused', said: expect.stringMatching(/EACCES|EPERM/) as string });
    chmodSync(join(path, '..'), 0o700);
    // Nor the folder made.
    rmSync(join(path, '..'), { recursive: true });
    chmodSync(join(path, '..', '..'), 0o500);
    expect((await save('mine')).edited).toMatchObject({ why: 'refused', said: expect.stringMatching(/EACCES|EPERM/) as string });
    chmodSync(join(path, '..', '..'), 0o700);
  });

  it('longer than is told are kept whole in the file, and the session is told where the rest is', async () => {
    const { path, look, save, told } = world({ before: 'a\n' });
    const long = 'x'.repeat(64_010);
    expect((await save(long, (await look()).file!.hash)).edited?.why).toBeUndefined();
    expect(readFileSync(path, 'utf8')).toBe(`${long}\n`);
    expect(await told()).toContain('10 more characters; the whole file is');
  });

  it('are none where the host was not given the person\'s folder', async () => {
    const { ask } = world({ user: false });
    expect(await ask({ kind: 'own-instructions' })).toEqual({ id: 1, ok: true });
  });
});
