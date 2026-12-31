/** What the person set about a skill: a file each, so one change is taken back without the next. */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHistory } from './history.ts';
import { openHome } from './home.ts';
import { readSkillSettings, setSkill, skillKey } from './skills.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const opened = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-skill-settings-'));
  made.push(dir);
  return openHome(join(dir, '.sccode'), '');
};

describe('what the person set about a skill', () => {
  it('kept by where the skill is: the home’s by its place in it, any other by its folder; nothing set, no file', () => {
    const home = opened();
    const own = join(home.skills, '部署 工具');
    const theirs = join(home.root, '..', 'person', '.claude', 'skills', 'review');
    expect(skillKey(home, own)).toBe('skills/部署 工具');
    expect(readSkillSettings(home).size).toBe(0);
    setSkill(home, own, { from: { kind: 'git', where: 'https://example.com/skills.git', commit: 'abc' }, at: '2026-12-23T01:00:00.000Z' });
    setSkill(home, own, { off: '2026-12-23T02:00:00.000Z' });
    setSkill(home, theirs, { off: '2026-12-23T03:00:00.000Z' });
    expect(readSkillSettings(home).get('skills/部署 工具')).toEqual({ skill: 'skills/部署 工具', from: { kind: 'git', where: 'https://example.com/skills.git', commit: 'abc' }, at: '2026-12-23T01:00:00.000Z', off: '2026-12-23T02:00:00.000Z' });
    expect(readSkillSettings(home).get(skillKey(home, theirs))?.off).toBe('2026-12-23T03:00:00.000Z');
    setSkill(home, theirs, { off: undefined });
    expect([...readSkillSettings(home).keys()]).toEqual(['skills/部署 工具']);
    expect(readdirSync(join(home.root, 'skill-settings'))).toHaveLength(1);
    setSkill(home, own, undefined);
    expect(readSkillSettings(home).size).toBe(0);
  });

  it('a file that cannot be read says nothing about any skill, and stops nothing', () => {
    const home = opened();
    setSkill(home, join(home.skills, 'a'), { off: '2026-12-23T02:00:00.000Z' });
    writeFileSync(join(home.root, 'skill-settings', 'broken.json'), '{');
    expect([...readSkillSettings(home).keys()]).toEqual(['skills/a']);
  });

  it('in the history: an earlier change is taken back though others came after it', async () => {
    const home = opened();
    const history = openHistory(home);
    const install = async (name: string): Promise<string> => {
      mkdirSync(join(home.skills, name));
      writeFileSync(join(home.skills, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name}.\n---\n`);
      setSkill(home, join(home.skills, name), { from: { kind: 'folder', where: `/from/${name}` }, at: '2026-12-23T01:00:00.000Z' });
      return (await history.keep(`the person installed ${name}`))!;
    };
    const first = await install('a');
    await install('b');
    setSkill(home, join(home.skills, 'b'), { off: '2026-12-23T02:00:00.000Z' });
    await history.keep('the person turned off the skill b');
    expect(await history.revert(first, 'the person')).toHaveProperty('id');
    expect(existsSync(join(home.skills, 'a'))).toBe(false);
    expect([...readSkillSettings(home).keys()]).toEqual(['skills/b']);
  });

  it('its versions, the newest first, with the words each was kept with; what a script keeps beside itself is none', async () => {
    const home = opened();
    const history = openHistory(home);
    const write = (name: string, text: string): void => {
      mkdirSync(join(home.skills, name), { recursive: true });
      writeFileSync(join(home.skills, name, 'SKILL.md'), text);
    };
    expect((await history.versions()).size).toBe(0);
    write('部署 工具', 'one');
    write('tidy', 'one');
    await history.keep('first');
    write('tidy', 'two');
    await history.keep('changed');
    rmSync(join(home.skills, 'tidy'), { recursive: true });
    await history.keep('gone');
    write('tidy', 'three');
    await history.keep('back');
    writeFileSync(join(home.skills, 'tidy', 'seen.json'), '1');
    await history.keep('its own state');
    mkdirSync(join(home.skills, 'tidy', 'examples', 'one'), { recursive: true });
    writeFileSync(join(home.skills, 'tidy', 'examples', 'one', 'SKILL.md'), 'an example');
    writeFileSync(join(home.skills, 'tidy', 'run'), 'echo');
    await history.keep('more in it');
    expect([...(await history.versions())].map(([folder, versions]) => [folder, versions.map(({ message, gone }) => (gone ? `${message} (gone)` : message))]).sort()).toEqual([
      ['skills/tidy', ['more in it', 'back', 'gone (gone)', 'changed', 'first']],
      ['skills/部署 工具', ['first']],
    ]);
    // The seed as it came is a change of its own before it.
    expect((await history.log()).at(-2)!.files).toEqual(['skills/tidy/SKILL.md', 'skills/部署 工具/SKILL.md']);
  });

  it('a version put back: what it says and runs as it was, what its scripts keep as it is now; a removed one whole', async () => {
    const home = opened();
    const history = openHistory(home);
    const file = (path: string): string => join(home.skills, 'costs', path);
    const read = (path: string): string | undefined => (existsSync(file(path)) ? readFileSync(file(path), 'utf8') : undefined);
    mkdirSync(join(home.skills, 'costs'), { recursive: true });
    writeFileSync(file('SKILL.md'), 'one');
    writeFileSync(file('run.sh'), 'echo one', { mode: 0o755 });
    writeFileSync(file('costs.csv'), 'a');
    const first = (await history.keep('first'))!;
    writeFileSync(file('SKILL.md'), 'two');
    writeFileSync(file('more.sh'), 'echo two');
    const second = (await history.keep('second'))!;
    writeFileSync(file('costs.csv'), 'a\nb');

    const brought = await history.bring('skills/costs', first, 'back as it was');
    expect(brought).toHaveProperty('id');
    expect(['SKILL.md', 'run.sh', 'more.sh', 'costs.csv'].map(read)).toEqual(['one', 'echo one', undefined, 'a\nb']);
    expect((await history.versions()).get('skills/costs')).toMatchObject([{ message: 'back as it was', brings: first }, { id: second }, { id: first }]);
    expect(await history.bring('skills/costs', first, 'again')).toEqual({ error: 'that is how it is now' });

    // What was changed by hand and not kept yet is a version too.
    writeFileSync(file('SKILL.md'), 'by hand');
    await history.bring('skills/costs', second, 'the second');
    expect((await history.versions()).get('skills/costs')!.map((one) => one.message).slice(0, 2)).toEqual(['the second', 'changes found before a skill was put back']);

    rmSync(join(home.skills, 'costs'), { recursive: true });
    await history.keep('gone');
    await history.bring('skills/costs', second, 'there again');
    expect(['SKILL.md', 'more.sh', 'costs.csv'].map(read)).toEqual(['two', 'echo two', 'a']);
    expect(await history.bring('skills/costs', 'f'.repeat(40), 'x')).toHaveProperty('error');
    expect(await history.bring('skills/../notes', first, 'x')).toHaveProperty('error');
  });

  it('a version put back with some of what its scripts keep: those files as they were then, the others as they are now; the version named is the one that data came after', async () => {
    const home = opened();
    const history = openHistory(home);
    const file = (path: string): string => join(home.skills, 'costs', path);
    const read = (): (string | undefined)[] => ['SKILL.md', 'costs.csv', 'more.yaml', 'old.json', 'log.txt'].map((path) => (existsSync(file(path)) ? readFileSync(file(path), 'utf8') : undefined));
    mkdirSync(join(home.skills, 'costs'), { recursive: true });
    for (const [path, text] of [['SKILL.md', 'one'], ['costs.csv', 'a'], ['old.json', '1'], ['log.txt', 'x']] as const) writeFileSync(file(path), text);
    const first = (await history.keep('first'))!;
    for (const [path, text] of [['SKILL.md', 'two'], ['costs.csv', 'b'], ['more.yaml', 'new']] as const) writeFileSync(file(path), text);
    rmSync(file('old.json'));
    const second = (await history.keep('second'))!;
    writeFileSync(file('costs.csv'), 'c');
    const third = (await history.keep('its data alone'))!;
    const [costs, more, old, log] = ['costs.csv', 'more.yaml', 'old.json', 'log.txt'].map((path) => `skills/costs/${path}`);
    expect((await history.versions(true)).get('skills/costs')!.map(({ id, data, beside }) => [id, data, beside])).toEqual([
      [third, [costs], true],
      [second, [costs, more, old], undefined],
      [first, [costs, log, old], undefined],
    ]);
    expect((await history.versions()).get('skills/costs')).toEqual([second, first].map((id, at) => ({ id, at: expect.any(String) as unknown, message: at === 0 ? 'second' : 'first' })));
    writeFileSync(file('log.txt'), 'x\ny');

    expect(await history.bring('skills/costs', first, 'as before', [costs!, more!, old!])).toHaveProperty('id');
    expect(read()).toEqual(['one', 'a', undefined, '1', 'x\ny']);
    expect(await history.bring('skills/costs', third, 'with it', [costs!, more!, old!])).toHaveProperty('id');
    expect(read()).toEqual(['two', 'c', 'new', undefined, 'x\ny']);
    expect((await history.versions()).get('skills/costs')).toMatchObject([{ message: 'with it', brings: second }, { message: 'as before', brings: first }, { id: second }, { id: first }]);
    // Nothing but that data is another: a change, and no version.
    expect(await history.bring('skills/costs', second, 'the data of then', [costs!])).toHaveProperty('id');
    expect(read()).toEqual(['two', 'b', 'new', undefined, 'x\ny']);
    expect([(await history.versions()).get('skills/costs')![0]!.message, (await history.versions(true)).get('skills/costs')![0]]).toMatchObject(['with it', { message: 'the data of then', brings: second, data: [costs], beside: true }]);
    expect(await history.bring('skills/costs', second, 'again', [costs!])).toEqual({ error: 'that is how it is now' });
  });

  it.skipIf(process.platform === 'win32')('a file with a name git writes in quotes is of the skill as any other', async () => {
    const home = opened();
    const history = openHistory(home);
    const [says, data] = ['read "me"\tfirst.md', '\\ \x1e\x1f\n"seen".json'];
    mkdirSync(join(home.skills, 'odd'), { recursive: true });
    writeFileSync(join(home.skills, 'odd', 'SKILL.md'), 'one');
    const first = (await history.keep('first'))!;
    writeFileSync(join(home.skills, 'odd', data), '1');
    await history.keep('its data');
    writeFileSync(join(home.skills, 'odd', says), 'x');
    const third = await history.keep('what it says');
    expect((await history.versions(true)).get('skills/odd')).toMatchObject([{ id: third }, { data: [`skills/odd/${data}`], beside: true }, { id: first }]);
    expect((await history.versions()).get('skills/odd')!.map((one) => one.id)).toEqual([third, first]);
    expect(await history.bring('skills/odd', first, 'as it began', [`skills/odd/${data}`])).toHaveProperty('id');
    expect(readdirSync(join(home.skills, 'odd'))).toEqual(['SKILL.md']);
  });

  it('what goes on is one change with the one right before it, until something else comes between', async () => {
    const home = opened();
    const history = openHistory(home);
    const write = (text: string): void => {
      mkdirSync(join(home.skills, 'a'), { recursive: true });
      writeFileSync(join(home.skills, 'a', 'SKILL.md'), text);
    };
    for (const text of ['one', 'two']) {
      write(text);
      await history.keep('a turn', true);
    }
    write('by hand');
    await history.keep('by hand');
    write('three');
    await history.keep('a turn', true);
    expect((await history.versions()).get('skills/a')!.map((one) => one.message)).toEqual(['a turn', 'by hand', 'a turn']);
  });
});
