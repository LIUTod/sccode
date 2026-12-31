/** Skills: where they are looked for, which of two with one name is used, and how many of them the model is told. */

import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { keepGrowth, openHome, setSkill } from '@sccode/home/store';

import { DESCRIPTION_CHARACTERS, findSkills, type FoundSkill, NAMES_CHARACTERS, skillsChanged, skillsText, TOLD_CHARACTERS, usable } from './skills.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function setup() {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-skills-')));
  made.push(dir);
  const home = openHome(join(dir, '.sccode'), '');
  const repo = join(dir, 'repo');
  const project = join(repo, 'apps', 'web');
  const user = join(dir, 'person');
  mkdirSync(join(repo, '.git'), { recursive: true });
  mkdirSync(project, { recursive: true });
  mkdirSync(user);
  const skill = (folder: string, name: string, description = `${name}.`, more = ''): string => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n${more}---\nSteps\n`);
    return folder;
  };
  return { dir, home, repo, project, user, skill, find: () => findSkills({ home, folders: [repo, join(repo, 'apps'), project], user }) };
}

describe('where skills are', () => {
  it('the home’s, the project’s from its folder up to the repository’s root, the person’s shared folders; other agents’ folders too', () => {
    const { home, repo, project, user, skill, find } = setup();
    skill(join(home.skills, 'own'), 'own');
    skill(join(repo, '.claude', 'skills', 'root'), 'root');
    skill(join(project, '.agents', 'skills', 'near'), 'near');
    skill(join(user, '.agents', 'skills', 'shared'), 'shared');
    skill(join(user, '.claude', 'skills', 'other'), 'other');
    expect(find().map((one) => [one.name, one.place, one.root])).toEqual([
      ['near', 'project', join(project, '.agents', 'skills')],
      ['root', 'project', join(repo, '.claude', 'skills')],
      ['own', 'home', home.skills],
      ['shared', 'shared', join(user, '.agents', 'skills')],
      ['other', 'shared', join(user, '.claude', 'skills')],
    ]);
    expect(find()[0]).toMatchObject({ description: 'near.', path: join(project, '.agents', 'skills', 'near', 'SKILL.md'), folder: join(project, '.agents', 'skills', 'near') });
    // Without the person's folder given, theirs is not looked at.
    expect(findSkills({ home, folders: [], user: undefined }).map((one) => one.name)).toEqual(['own']);
  });

  it('one name twice: the nearest is used, the project’s before the home’s, the home’s before the shared; one turned off covers nothing', () => {
    const { home, project, user, skill, find } = setup();
    const near = skill(join(project, '.claude', 'skills', 'deploy'), 'deploy', 'The project’s.');
    const own = skill(join(home.skills, 'deploy'), 'deploy', 'The home’s.');
    skill(join(user, '.agents', 'skills', 'deploy'), 'deploy', 'Shared.');
    expect(find().map((one) => [one.description, one.coveredBy])).toEqual([
      ['The project’s.', undefined],
      ['The home’s.', join(near, 'SKILL.md')],
      ['Shared.', join(near, 'SKILL.md')],
    ]);
    expect(usable(find()).map((one) => one.description)).toEqual(['The project’s.']);
    setSkill(home, near, { off: '2026-12-23T01:00:00.000Z' });
    expect(find()[0]).toMatchObject({ off: '2026-12-23T01:00:00.000Z' });
    expect(find()[2]!.coveredBy).toBe(join(own, 'SKILL.md'));
    expect(usable(find()).map((one) => one.description)).toEqual(['The home’s.']);
  });

  it('a skill linked from another folder is found once; folders of skills inside a folder; what is not one is passed over', () => {
    const { user, skill, find } = setup();
    const shared = skill(join(user, '.agents', 'skills', 'one'), 'one');
    mkdirSync(join(user, '.claude', 'skills'), { recursive: true });
    symlinkSync(shared, join(user, '.claude', 'skills', 'one'));
    symlinkSync(join(user, 'gone'), join(user, '.claude', 'skills', 'gone'));
    skill(join(user, '.claude', 'skills', 'collection', 'writing', 'two'), 'two');
    // Inside a skill, its own examples are not skills of their own.
    skill(join(shared, 'examples', 'inner'), 'inner');
    skill(join(user, '.claude', 'skills', 'node_modules', 'dep'), 'dep');
    skill(join(user, '.claude', 'skills', '.hidden', 'secret'), 'secret');
    writeFileSync(join(user, '.claude', 'skills', 'notes.md'), 'notes');
    // A folder that leads back to itself is walked once.
    symlinkSync(join(user, '.claude', 'skills'), join(user, '.claude', 'skills', 'collection', 'loop'));
    expect(find().map((one) => one.name)).toEqual(['one', 'two']);
  });

  it('one that cannot be used is there with why; one without a name takes its folder’s', () => {
    const { home, find } = setup();
    const write = (name: string, text: string): void => {
      mkdirSync(join(home.skills, name));
      writeFileSync(join(home.skills, name, 'SKILL.md'), text);
    };
    write('a', '---\nname: a\n---\n');
    write('b', 'just text');
    write('c', '---\ndescription: Does c.\n---\n');
    write('d', '---\nname: d\ndescription: "open\n---\n');
    expect(find().map((one) => [one.name, one.problem])).toEqual([
      ['a', 'it has no description'],
      ['b', 'it does not begin with a line of three dashes (---)'],
      ['c', undefined],
      ['d', 'the quotation mark that begins "description" is not closed'],
    ]);
    expect(usable(find()).map((one) => one.name)).toEqual(['c']);
    // Put right, it is used: nothing is remembered from before.
    writeFileSync(join(home.skills, 'a', 'SKILL.md'), '---\nname: a\ndescription: Now it says.\n---\n');
    expect(find()[0]).toMatchObject({ name: 'a', description: 'Now it says.' });
  });
});

describe('one held back until the person says yes', () => {
  it('is used by nobody, in a folder of skills too, and by whatever link leads to it; the one beside it is', () => {
    const { home, project, user, skill, find } = setup();
    const notes = skill(join(home.skills, 'office', 'notes'), 'notes');
    skill(join(home.skills, 'office', 'mail'), 'mail');
    const held = { kind: 'held' as const, at: '2026-12-28T10:00:00.000Z', session: 's1', skill: 'office/notes' };
    keepGrowth(home, held);
    expect(find().find((one) => one.name === 'notes')).toMatchObject({ place: 'home', held: true });
    expect(usable(find()).map((one) => one.name)).toEqual(['mail']);
    for (const folder of [home.skills, join(user, '.claude', 'skills'), join(project, '.agents', 'skills')]) {
      mkdirSync(folder, { recursive: true });
      symlinkSync(notes, join(folder, 'again'));
      expect(usable(find()).map((one) => one.name)).toEqual(['mail']);
    }
    keepGrowth(home, { ...held, over: true });
    expect(usable(find()).map((one) => one.name)).toEqual(['notes', 'mail']);
  });
});

describe('one for a single project', () => {
  const said = ({ name, description, elsewhere, coveredBy }: FoundSkill): readonly unknown[] => [name, description, elsewhere ?? false, coveredBy !== undefined];

  it('is used in its project and in folders of it, not in another, and stands before the one for all of that name', () => {
    const { home, repo, project, dir, skill } = setup();
    skill(join(home.skills, 'deploy'), 'deploy', 'For all.');
    const bound = skill(join(home.skills, 'shop-deploy'), 'deploy', 'For the shop.', `project: ${repo}\n`);
    const here = findSkills({ home, folders: [repo, project], user: undefined, project: [project] });
    expect(here.map(said)).toEqual([
      ['deploy', 'For the shop.', false, false],
      ['deploy', 'For all.', false, true],
    ]);
    expect(here[0]).toMatchObject({ project: repo, folder: bound });
    const other = findSkills({ home, folders: [join(dir, 'api')], user: undefined, project: [join(dir, 'api')] });
    expect(other.map(said)).toEqual([
      ['deploy', 'For all.', false, false],
      ['deploy', 'For the shop.', true, false],
    ]);
    expect(usable(other).map((one) => one.description)).toEqual(['For all.']);
    // Looked at from no project, it is there and is not in use.
    expect(usable(findSkills({ home, folders: [], user: undefined })).map((one) => one.description)).toEqual(['For all.']);
  });

  it('its project moved, it goes along; the folder\'s name alone will do, a link to it too', () => {
    const { home, dir, repo, skill } = setup();
    const now = join(dir, 'repo-2');
    skill(join(home.skills, 'one'), 'one', 'One.', `project: ${join(dir, 'gone', 'repo')}\n`);
    skill(join(home.skills, 'two'), 'two', 'Two.', 'project: repo-2\n');
    symlinkSync(repo, join(dir, 'link'));
    skill(join(home.skills, 'three'), 'three', 'Three.', `project: "${join(dir, 'link')}/"\n`);
    const names = (project: readonly string[]): string[] => usable(findSkills({ home, folders: [project[0]!], user: undefined, project })).map((one) => one.name);
    expect(names([now])).toEqual(['two']);
    expect(names([now, join(dir, 'gone', 'repo')])).toEqual(['one', 'two']);
    expect(names([repo])).toEqual(['three']);
  });

  it('a project\'s own skill that names one is used where it lies', () => {
    const { repo, project, skill, find } = setup();
    skill(join(project, '.agents', 'skills', 'near'), 'near', 'Near.', 'project: something-else\n');
    expect(repo).toBeDefined();
    expect(usable(find()).map((one) => one.name)).toEqual(['near']);
  });
});

describe('what the model is told of them', () => {
  it('each by where it is, with what it is for; none: that it can add its own', () => {
    const { home, user, skill, find } = setup();
    expect(skillsText(home.skills, find())).toBe(`You have none yet. A skill is a folder with a SKILL.md (front matter: name, description, and project, its folder, for one of a single project; then how something is done) and any scripts it uses; you can add your own in ${home.skills}.`);
    skill(join(home.skills, 'own'), 'own', 'Does what it does.');
    skill(join(user, '.claude', 'skills', 'folder-name'), 'its-name', 'Shared work.');
    skill(join(user, '.claude', 'skills', 'by-hand'), 'by-hand', 'Only by name.', 'disable-model-invocation: true\n');
    mkdirSync(join(home.skills, 'broken'));
    writeFileSync(join(home.skills, 'broken', 'SKILL.md'), 'no');
    expect(skillsText(home.skills, find())).toBe(
      [
        'A skill is a folder with a SKILL.md that says how something is done, and any scripts it uses. `project: <folder>` in its front matter keeps it to that project.',
        `In ${home.skills} (yours: you can add and change them):`,
        '- own: Does what it does.',
        `In ${join(user, '.claude', 'skills')} (the person's):`,
        '- its-name (folder-name): Shared work.',
        `Only for when the person names them: by-hand (${join(user, '.claude', 'skills', 'by-hand')})`,
        `Not usable: ${join(home.skills, 'broken', 'SKILL.md')} (it does not begin with a line of three dashes (---))`,
      ].join('\n'),
    );
  });

  it('seventeen with long descriptions: every one says what it is for, the short whole, the long cut alike, none by name only', () => {
    const { home, user, skill, find } = setup();
    const long = (n: number): string => `Does the work of number ${String(n)}. ${'Use it when the work has to do with that. '.repeat(24)}`.trim();
    for (let i = 0; i < 17; i += 1) skill(join(user, '.claude', 'skills', `s${String(i).padStart(2, '0')}`), `s${String(i).padStart(2, '0')}`, i % 4 === 3 ? 'Short and whole.' : long(i));
    const text = skillsText(home.skills, find());
    expect(text).not.toContain('by name only');
    expect(text.length).toBeLessThan(TOLD_CHARACTERS + 400);
    const lines = text.split('\n').filter((line) => line.startsWith('- s'));
    expect(lines).toHaveLength(17);
    const cut = lines.filter((line) => line.endsWith('…'));
    expect(lines.filter((line) => line.endsWith(': Short and whole.'))).toHaveLength(4);
    expect(cut).toHaveLength(13);
    expect(Math.max(...cut.map((line) => line.length)) - Math.min(...cut.map((line) => line.length))).toBeLessThan(30);
    expect(Math.min(...cut.map((line) => line.length))).toBeGreaterThan(850);
    // Cut at a word's end, and how to read on is said where they are.
    expect(cut.every((line) => /[\w.]…$/.test(line) && long(Number(line.slice(3, 5))).startsWith(line.slice(7, -1)) && [' ', undefined].includes(long(Number(line.slice(3, 5)))[line.length - 8]))).toBe(true);
    expect(text).toContain("(the person's; where one ends in …, the rest is in its SKILL.md):");
    // One more shortens all of them a little: only the new one is news.
    skill(join(user, '.claude', 'skills', 's17'), 's17', long(17));
    const news = skillsChanged(text, skillsText(home.skills, find()))!;
    expect(news.split('\n').map((line) => line.slice(0, 6))).toEqual([`In ${user}`.slice(0, 6), '- s17:']);
  });

  it('a hundred of them: the home’s own whole, of each of the others a beginning; a thousand: the rest by name with where to look', () => {
    const { home, project, user, skill, find } = setup();
    skill(join(home.skills, 'own'), 'own', 'Its own.');
    skill(join(project, '.agents', 'skills', 'zz-project'), 'zz-project', 'The project’s.');
    for (let i = 0; i < 100; i += 1) skill(join(user, '.claude', 'skills', `shared-${String(i).padStart(3, '0')}`), `shared-${String(i).padStart(3, '0')}`, 'x'.repeat(400));
    const text = skillsText(home.skills, find());
    expect(text).toContain('- own: Its own.');
    expect(text).toContain('- zz-project: The project’s.');
    expect(text).toMatch(/- shared-000: x{100,}…/);
    expect(text).toMatch(/- shared-099: x{100,}…/);
    expect(text.length).toBeLessThan(TOLD_CHARACTERS + 3000);
    for (let i = 0; i < 900; i += 1) skill(join(user, '.claude', 'skills', `more-${String(i).padStart(3, '0')}`), `more-${String(i).padStart(3, '0')}`);
    const long = skillsText(home.skills, find());
    // The names are bounded too, and how many are left out is said.
    expect(long).toMatch(/More there, by name only \(the first lines of each SKILL\.md say what it is for\): .* and \d+ others$/m);
    expect(long.length).toBeLessThan(TOLD_CHARACTERS + NAMES_CHARACTERS + 3000);
  });

  it('changed while a conversation runs: only what is new, where it is, and what is gone', () => {
    const { home, project, user, skill, find } = setup();
    skill(join(home.skills, 'own'), 'own');
    skill(join(user, '.agents', 'skills', 'shared'), 'shared');
    const before = skillsText(home.skills, find());
    expect(skillsChanged(before, before)).toBeUndefined();
    skill(join(home.skills, 'new'), 'new', 'Just written.');
    skill(join(home.skills, 'own'), 'own', 'Said better.');
    skill(join(project, '.agents', 'skills', 'here'), 'here');
    rmSync(join(user, '.agents', 'skills', 'shared'), { recursive: true });
    expect(skillsChanged(before, skillsText(home.skills, find()))).toBe(
      [`In ${home.skills} (yours: you can add and change them):`, '- new: Just written.', '- own: Said better.', `In ${join(project, '.agents', 'skills')} (the project's):`, '- here: here.', 'No longer there: shared'].join('\n'),
    );
  });

  it('one description too long is cut', () => {
    const { home, skill, find } = setup();
    skill(join(home.skills, 'long'), 'long', 'y'.repeat(DESCRIPTION_CHARACTERS + 50));
    expect(skillsText(home.skills, find())).toContain(`- long: ${'y'.repeat(DESCRIPTION_CHARACTERS)}…\n`.trimEnd());
    expect(skillsText(home.skills, find())).not.toContain('y'.repeat(DESCRIPTION_CHARACTERS + 1));
  });
});
