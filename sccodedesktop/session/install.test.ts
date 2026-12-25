/** Installing a skill: looked at first, somewhere no hand of the agent reaches; then put in the home and in its history. */

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { openHistory, openHome, readSkillSettings } from '@sccode/home/store';

import { openInstaller, Refused, type InstallerSetup } from './install.ts';
import { zipOf } from './testing.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function setup(more: Partial<InstallerSetup> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-install-'));
  made.push(dir);
  const home = openHome(join(dir, '.sccode'), '');
  const history = openHistory(home);
  const installer = openInstaller({ home, history, now: () => new Date('2026-12-23T01:00:00Z'), ...more });
  const skill = (folder: string, name: string, files: Readonly<Record<string, string>> = {}): string => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: What ${name} does.\n---\n\n# ${name}\n\nSteps.\n`);
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(folder, path, '..'), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    return folder;
  };
  return { dir, home, history, installer, skill };
}
const refusal = async (work: Promise<unknown>): Promise<unknown> => work.then(() => 'not refused', (error: unknown) => (error instanceof Refused ? [error.kind, error.message] : error));

describe('installing a skill', () => {
  it('from a folder: shown before anything is put in place, then put there with where it came from, one change in the history', async () => {
    const { dir, home, history, installer, skill } = setup();
    const from = skill(join(dir, 'changelog-check'), 'changelog-check', { 'collect.py': 'print()\n', 'check.sh': '#!/bin/sh\n', 'notes/more.md': 'more', 'node_modules/x/index.js': 'x', '.git/HEAD': 'x' });
    chmodSync(join(from, 'check.sh'), 0o755);
    symlinkSync('/etc/hosts', join(from, 'outside'));
    const looked = await installer.look({ folder: from });
    expect(looked.from).toEqual({ kind: 'folder', where: from });
    expect(looked.skills).toEqual([
      {
        folder: 'changelog-check',
        name: 'changelog-check',
        description: 'What changelog-check does.',
        files: [
          { path: 'SKILL.md', bytes: expect.any(Number) as number },
          { path: 'check.sh', bytes: 10, script: true },
          { path: 'collect.py', bytes: 8, script: true },
          { path: 'notes/more.md', bytes: 4 },
        ],
        start: '---\nname: changelog-check\ndescription: What changelog-check does.\n---\n\n# changelog-check\n\nSteps.\n',
      },
    ]);
    expect(readdirSync(home.skills)).toEqual([]);
    // What was shown is what is installed, whatever happened to the folder since.
    writeFileSync(join(from, 'collect.py'), 'changed since');
    expect(await installer.install(looked.ticket, ['changelog-check'])).toEqual([join(home.skills, 'changelog-check')]);
    expect(readFileSync(join(home.skills, 'changelog-check', 'collect.py'), 'utf8')).toBe('print()\n');
    if (process.platform !== 'win32') expect(statSync(join(home.skills, 'changelog-check', 'check.sh')).mode & 0o111).not.toBe(0);
    expect(existsSync(join(home.skills, 'changelog-check', 'outside'))).toBe(false);
    expect(readSkillSettings(home).get('skills/changelog-check')).toEqual({ skill: 'skills/changelog-check', from: { kind: 'folder', where: from }, at: '2026-12-23T01:00:00.000Z' });
    const [change] = await history.log(1);
    expect(change!.message).toBe(`the person installed the skill changelog-check (from ${from})`);
    expect('id' in (await history.revert(change!.id, 'the person'))).toBe(true);
    expect(existsSync(join(home.skills, 'changelog-check'))).toBe(false);
    expect(readSkillSettings(home).size).toBe(0);
    // The ticket is used up, and nothing is left behind.
    expect(await refusal(installer.install(looked.ticket, ['changelog-check']))).toEqual(['gone', expect.any(String)]);
    expect(readdirSync(join(home.derived, 'installing'))).toEqual([]);
  });

  it('called otherwise here, for another has its name: only the copy says so, and only in its name', async () => {
    const { dir, home, installer, skill } = setup();
    const heads = {
      'one-line': "---\r\n'name' : \"review\"\r\ndescription: Name: it says.\r\n---\r\nname: body\r\n",
      'lines': '---\ndescription: |\n  x\n  name: not this\nname: >\n  re\n\n  view\nlicense: MIT\n---\nBody.\n',
      'none': '\uFEFF---\ndescription: x\n---\n',
      'same': '---\nname:   as it was  \ndescription: x\n---\n',
    };
    const said: Record<string, string> = {};
    for (const [folder, head] of Object.entries(heads)) {
      const from = skill(join(dir, folder), 'review', { 'SKILL.md': head });
      const name = folder === 'same' ? 'as it was' : `${folder}: "2"`;
      const looked = await installer.look({ folder: from }, name);
      expect(looked.skills).toMatchObject([{ name, description: expect.stringMatching(/\S/) as unknown }]);
      const [placed] = await installer.install(looked.ticket, [looked.skills[0]!.folder]);
      said[folder] = readFileSync(join(placed!, 'SKILL.md'), 'utf8');
      expect(readFileSync(join(from, 'SKILL.md'), 'utf8')).toBe(head);
    }
    expect(said).toEqual({
      'one-line': '---\r\nname: "one-line: \\"2\\""\r\ndescription: Name: it says.\r\n---\r\nname: body\r\n',
      'lines': '---\ndescription: |\n  x\n  name: not this\nname: "lines: \\"2\\""\nlicense: MIT\n---\nBody.\n',
      'none': '\uFEFF---\nname: "none: \\"2\\""\ndescription: x\n---\n',
      'same': heads.same,
    });
    expect(readdirSync(home.skills).sort()).toEqual(['as-it-was', 'lines-2', 'none-2', 'one-line-2']);
  });

  it('one of that name there already: not touched unless told to replace it, and what was there can be had back', async () => {
    const { dir, home, history, installer, skill } = setup();
    skill(join(home.skills, 'review'), 'review', { 'old.md': 'old' });
    const looked = await installer.look({ folder: skill(join(dir, 'new'), 'review') });
    expect(looked.skills[0]).toMatchObject({ folder: 'review', there: true });
    expect(await refusal(installer.install(looked.ticket, ['review']))).toEqual(['there', expect.any(String)]);
    expect(existsSync(join(home.skills, 'review', 'old.md'))).toBe(true);
    await installer.install(looked.ticket, ['review'], true);
    expect(existsSync(join(home.skills, 'review', 'old.md'))).toBe(false);
    await history.revert((await history.log(1))[0]!.id, 'the person');
    expect(existsSync(join(home.skills, 'review', 'old.md'))).toBe(true);
  });

  // On Windows a file that a program has open does not go; here, one in a folder nothing may be taken from.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('installed when what was there cannot be cleared away: that goes when the next one starts', async () => {
    const { dir, home, installer, skill } = setup();
    skill(join(home.skills, 'one'), 'one', { 'shut/old.md': 'old' });
    chmodSync(join(home.skills, 'one', 'shut'), 0o555);
    const several = join(dir, 'several');
    for (const name of ['one', 'two']) skill(join(several, name), name);
    const looked = await installer.look({ folder: several });
    const done = await installer.install(looked.ticket, ['one', 'two'], true).catch((error: unknown) => error);
    const aside = join(home.derived, 'installing');
    for (const left of readdirSync(aside)) if (existsSync(join(aside, left, 'shut'))) chmodSync(join(aside, left, 'shut'), 0o755);
    expect(done).toEqual([join(home.skills, 'one'), join(home.skills, 'two')]);
    expect([...readSkillSettings(home).keys()].sort()).toEqual(['skills/one', 'skills/two']);
    expect(existsSync(join(home.skills, 'one', 'shut'))).toBe(false);
  });

  it('a folder with several: each shown, the ones named installed, a change each', async () => {
    const { dir, home, history, installer, skill } = setup();
    skill(join(dir, 'set', 'skills', 'one'), 'one');
    skill(join(dir, 'set', 'skills', 'two'), '第二个 技能');
    mkdirSync(join(dir, 'set', 'skills', 'bad'));
    writeFileSync(join(dir, 'set', 'skills', 'bad', 'SKILL.md'), 'no front matter');
    const looked = await installer.look({ folder: join(dir, 'set') });
    expect(looked.skills.map((one) => [one.folder, one.name, one.problem])).toEqual([
      ['bad', 'bad', 'it does not begin with a line of three dashes (---)'],
      ['one', 'one', undefined],
      ['第二个-技能', '第二个 技能', undefined],
    ]);
    expect(await refusal(installer.install(looked.ticket, ['bad']))).toEqual(['no-skill', expect.any(String)]);
    await installer.install(looked.ticket, ['one', '第二个-技能']);
    expect(readdirSync(home.skills).sort()).toEqual(['one', '第二个-技能']);
    expect((await history.log(2)).map((change) => change.message.split(' (')[0])).toEqual(['the person installed the skill 第二个 技能', 'the person installed the skill one']);
  });

  it('from an archive, on this computer or at an address', async () => {
    const zip = zipOf([
      { path: 'pack/SKILL.md', data: '---\nname: pack\ndescription: Packs.\n---\n' },
      { path: 'pack/run', data: '#!/usr/bin/env node\n', mode: 0o100755 },
    ]);
    const { dir, home, installer } = setup({ fetch: (async (url: string | URL | Request) => (String(url).endsWith('/pack.skill') ? new Response(new Uint8Array(zip)) : new Response('no', { status: 404 }))) as typeof fetch });
    writeFileSync(join(dir, 'pack.skill'), zip);
    const local = await installer.look({ file: join(dir, 'pack.skill') });
    expect(local).toMatchObject({ from: { kind: 'file', where: join(dir, 'pack.skill') }, skills: [{ folder: 'pack', files: [{ path: 'SKILL.md' }, { path: 'run', script: true }] }] });
    await installer.drop(local.ticket);
    expect(readdirSync(join(home.derived, 'installing'))).toEqual([]);
    const far = await installer.look({ address: 'https://example.com/skills/pack.skill' });
    expect(far.from).toEqual({ kind: 'address', where: 'https://example.com/skills/pack.skill' });
    await installer.install(far.ticket, ['pack']);
    expect(existsSync(join(home.skills, 'pack', 'run'))).toBe(true);
    expect(await refusal(installer.look({ address: 'https://example.com/gone.zip' }))).toEqual(['unreachable', 'https://example.com/gone.zip answered 404']);
    // An archive of a kind that is not read says so, and is not tried as a repository.
    expect(await refusal(installer.look({ address: 'https://example.com/pack.tar.gz' }))).toEqual(['not-archive', expect.any(String)]);
    writeFileSync(join(dir, 'words.zip'), 'only words');
    expect(await refusal(installer.look({ file: join(dir, 'words.zip') }))).toEqual(['not-archive', expect.any(String)]);
  });

  it('from the address of a SKILL.md alone: that file is the skill, called as its folder is when it gives no name', async () => {
    const files: Readonly<Record<string, string>> = { 'https://raw.example/me/skills/main/checks/SKILL.md': '---\ndescription: Checks.\n---\nCheck it.', 'https://site.example/skill.md': '<!doctype html><p>Not found</p>' };
    const { home, installer } = setup({ fetch: (async (url: string | URL | Request) => (files[String(url)] === undefined ? new Response('no', { status: 404 }) : new Response(files[String(url)]))) as typeof fetch });
    const looked = await installer.look({ address: 'https://raw.example/me/skills/main/checks/SKILL.md' });
    expect(looked).toMatchObject({ from: { kind: 'address' }, skills: [{ folder: 'checks', name: 'checks', description: 'Checks.', files: [{ path: 'SKILL.md' }] }] });
    await installer.install(looked.ticket, ['checks']);
    expect(readFileSync(join(home.skills, 'checks', 'SKILL.md'), 'utf8')).toContain('Check it.');
    // A page where the file should be is shown with what is wrong with it.
    expect((await installer.look({ address: 'https://site.example/skill.md' })).skills[0]!.problem).toMatch(/three dashes/);
  });

  it('from a git address: with its commit; a folder in it; nothing asks for a password', async () => {
    const { dir, home, installer, skill } = setup({ addresses: /^(https|file):$/ });
    const repo = join(dir, 'repo');
    skill(join(repo, 'skills', 'a'), 'a');
    skill(join(repo, 'skills', 'b'), 'b');
    const git = (...args: string[]) => spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('commit', '-q', '-m', 'one');
    const commit = git('rev-parse', 'HEAD').stdout.trim();
    const address = pathToFileURL(repo).href;
    const looked = await installer.look({ address });
    expect(looked.from).toEqual({ kind: 'git', where: address, commit });
    expect(looked.skills.map((one) => one.folder)).toEqual(['a', 'b']);
    // An address of one folder on a branch, as a code host's page has it.
    const one = await installer.look({ address: `${address}/tree/main/skills/b` });
    expect(one.skills.map((entry) => entry.folder)).toEqual(['b']);
    expect(one.from).toEqual({ kind: 'git', where: `${address}/tree/main/skills/b`, commit });
    await installer.install(one.ticket, ['b']);
    expect(readSkillSettings(home).get('skills/b')?.from).toEqual({ kind: 'git', where: `${address}/tree/main/skills/b`, commit });
    expect(existsSync(join(home.skills, 'b', '.git'))).toBe(false);
    expect(await refusal(installer.look({ address: pathToFileURL(join(dir, 'nowhere')).href }))).toEqual(['unreachable', expect.any(String)]);
    await installer.close();
    expect(existsSync(join(home.derived, 'installing'))).toBe(false);
  });

  it('refused with why: an address that is not https, one with a password in it, a folder without a skill, one too big, no git', async () => {
    const { dir, installer, skill } = setup();
    expect(await refusal(installer.look({ address: 'http://example.com/x.git' }))).toEqual(['address', expect.any(String)]);
    expect(await refusal(installer.look({ address: 'git@example.com:x/y.git' }))).toEqual(['address', expect.any(String)]);
    expect(await refusal(installer.look({ address: 'https://me:secret@example.com/x.git' }))).toEqual(['address', expect.not.stringContaining('secret') as string]);
    mkdirSync(join(dir, 'empty'));
    expect(await refusal(installer.look({ folder: join(dir, 'empty') }))).toEqual(['no-skill', expect.any(String)]);
    expect(await refusal(installer.look({ folder: join(dir, 'nowhere') }))).toEqual(['no-skill', expect.any(String)]);
    const small = setup({ limit: { files: 2, bytes: 1000 } });
    small.skill(join(small.dir, 'many'), 'many', { a: 'a', b: 'b', c: 'c' });
    expect(await refusal(small.installer.look({ folder: join(small.dir, 'many') }))).toEqual(['too-big', expect.any(String)]);
    const none = setup({ env: { PATH: join(dir, 'empty') } });
    expect(await refusal(none.installer.look({ address: 'https://example.com/x.git' }))).toEqual(['no-git', expect.any(String)]);
    skill(join(dir, 'fine'), 'fine');
    expect((await installer.look({ folder: join(dir, 'fine') })).skills).toHaveLength(1);
  });
});
