/** What grew here as one tree: which branches there are, how each stands by the facts, cut and put back by the ways there were. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { addSchedule, growthFile, keepGrowth, readGrowth, readSchedules, removeSchedule } from '@sccode/home/store';
import type { Model } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { judgeSkills } from './aside.ts';
import { madeUp } from './madeup.ts';
import { openNotebook } from './notebook.ts';
import { RETIRED } from './notes.ts';
import type { Redone } from './proof.ts';
import { projectNotesFile } from './prompt.ts';
import type { LimbDetail, LimbView } from './requests/learning.ts';
import { openSkillBook } from './skillbook.ts';
import { tidyNotes } from './tidy.ts';
import { branchesOf, limbsIn, treeView, type Branch, type TreeSetup } from './tree.ts';
import { beginTrial, changeLine, rowsIn, seedNow, takeBackTrial } from './trial.ts';

vi.setConfig({ testTimeout: atLeast(60_000) });

const made: string[] = [];
const dates = { author: process.env['GIT_AUTHOR_DATE'], committer: process.env['GIT_COMMITTER_DATE'] };
afterEach(() => {
  // The made-up life dates what git keeps by these.
  for (const [name, value] of [['GIT_AUTHOR_DATE', dates.author], ['GIT_COMMITTER_DATE', dates.committer]] as const) if (value === undefined) delete process.env[name]; else process.env[name] = value;
});
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const at = (day: number, hour = 2): Date => new Date(Date.UTC(2026, 11, day, hour));
const skillText = (name: string, more = '', steps = 'Steps.'): string => `---\nname: ${name}\ndescription: What ${name} does.\n${more}---\n\n${steps}\n`;

function setup() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-tree-')));
  made.push(root);
  const [shop, api] = [join(root, 'shop'), join(root, 'api')];
  mkdirSync(shop);
  mkdirSync(api);
  const life = madeUp(join(root, '.sccode'), shop, at(1));
  const { home, history } = life;
  let clock = at(28);
  const now = (): Date => clock;
  /** What a redo gave, by the skill's folder and its text then. */
  const redone = new Map<string, Redone>();
  const textOf = (folder: string): string => readFileSync(join(folder, 'SKILL.md'), 'utf8');
  const proof: NonNullable<TreeSetup['proof']> = (_home, folder) => redone.get(textOf(folder));
  const tree: TreeSetup = { home, history, book: openSkillBook({ home, history, confined: true }), now, zone: 'UTC', titleOf: (id) => `About ${id}`, proof };
  const all = (): Promise<Branch[]> => branchesOf(tree);
  const limbs = async (): Promise<LimbView[]> => (await all()).map((one) => one.view);
  const one = async (name: string | RegExp): Promise<Branch> => {
    const found = (await all()).filter(({ view }) => (typeof name === 'string' ? view.name === name || view.id === name : name.test(view.name)));
    expect(found.map((each) => each.view.name)).toHaveLength(1);
    return found[0]!;
  };
  const detail = async (name: string | RegExp): Promise<Omit<LimbDetail, 'id'>> => (await one(name)).more();
  return { root, shop, api, life, home, history, now, to: (when: Date) => (life.to(when), void (clock = when)), redone, textOf, proof, tree, all, limbs, one, detail, notebook: openNotebook(home, history, now) };
}

describe('which branches there are', () => {
  it('notes, lines of the instructions, skills written here, a schedule that came of an offer; each with whose it is, for which project, and where it came from', async () => {
    const { life, home, history, shop, api, limbs, detail, now, tree, all } = setup();
    life.session('s1', at(2), ['deploy the shop, always from the main branch', 'show me the files first']);
    await life.note(at(2, 3), 'person.md', 'decision', 'Deploys from main only', 'always from the main branch', 's1#1');
    await life.note(at(2, 3), relative(home.notes, projectNotesFile(home, shop)), 'fact', 'The shop is built with pnpm', 'deploy the shop', 's1#1');
    writeFileSync(join(home.notes, 'self.md'), 'Written by hand.\n');
    await life.skill(at(3), 'release', { 'SKILL.md': skillText('release', `project: ${shop}\n`) }, 's1#2');
    mkdirSync(join(home.skills, 'mine'));
    writeFileSync(join(home.skills, 'mine', 'SKILL.md'), skillText('mine'));
    await history.keep('changes found before the person changed a skill');
    mkdirSync(join(home.skills, 'pdf'));
    writeFileSync(join(home.skills, 'pdf', 'SKILL.md'), skillText('pdf'));
    await history.keep('the person installed the skill pdf (from https://example.com/pdf)');
    life.to(at(4));
    expect(await beginTrial({ home, history, now: () => at(4) }, `${seedNow(home)}- Names the files before a change.\n`, { by: 'agent', began: 'asked', why: 'They asked.', from: { session: 's1', turn: 2 } })).toBeUndefined();
    const every = { kind: 'day', at: '09:00' } as const;
    keepGrowth(home, { kind: 'offer', at: at(5).toISOString(), id: 'h-1', project: api, task: 'Summarise the log', every, timeZone: 'UTC', budget: 200_000, seen: [{ session: 's1', turn: 1, at: at(2).toISOString() }] });
    expect((await limbs()).some((one) => one.kind === 'schedule')).toBe(false);
    const schedule = addSchedule(home, { project: api, task: 'Summarise the log', every, budget: 200_000 }, at(6));
    keepGrowth(home, { kind: 'answer', at: at(6).toISOString(), offer: 'h-1', yes: true, schedule: schedule.id });
    // One the person set up themselves is no branch.
    addSchedule(home, { project: api, task: 'Their own', every, budget: 200_000 }, at(6));

    expect((await limbs()).map(({ kind, name, state, by, project }) => [kind, name, state, by, project])).toEqual([
      ['rule', 'Names the files before a change.', 'trying', 'agent', undefined],
      ['note', 'Deploys from main only', 'on', 'agent', undefined],
      ['note', 'Written by hand.', 'on', 'person', undefined],
      ['note', 'The shop is built with pnpm', 'on', 'agent', shop],
      ['skill', 'mine', 'on', 'person', undefined],
      ['skill', 'release', 'trying', 'agent', shop],
      ['schedule', 'Summarise the log', 'on', 'app', api],
    ]);
    expect(await detail('Deploys from main only')).toEqual({ from: [{ words: 'always from the main branch', session: 's1', turn: 1, title: 'About s1', at: '2026-12-02T02:01:00.000Z' }], path: join(home.notes, 'person.md') });
    expect((await detail('Names the files before a change.')).from).toMatchObject([{ words: 'show me the files first', session: 's1', turn: 2 }]);
    expect(await detail('release')).toMatchObject({ from: [{ words: 'show me the files first', session: 's1', turn: 2 }], path: join(home.skills, 'release', 'SKILL.md') });
    expect((await detail('Summarise the log')).from).toMatchObject([{ session: 's1', turn: 1 }]);
    const view = treeView(home, await all());
    expect(view).toMatchObject({ found: [], began: '2026-12-02T02:01:00.000Z' });
    expect(now()).toBeDefined();
    // Under an answer: what the last turn made.
    expect(limbsIn(tree.home, await all(), 's1')).toMatchObject({ turn: 2, used: [], made: [{ name: 'Names the files before a change.' }, { name: 'release' }] });
  });
});

describe('how a skill stands is read from facts', () => {
  it('no proof: trying; better in a redo of exactly this version: on; another version: trying again', async () => {
    const { life, home, one, detail, redone, textOf } = setup();
    life.session('s1', at(2), ['one', 'two']);
    await life.skill(at(3), 'release', { 'SKILL.md': skillText('release') }, 's1#1');
    expect((await one('release')).view).toMatchObject({ state: 'trying', uses: { count: 0 } });
    expect((await detail('release')).proof).toBeUndefined();
    const better: Redone = { at: at(3, 5).toISOString(), tasks: [], came: 'better' };
    redone.set(textOf(join(home.skills, 'release')), better);
    expect((await one('release')).view.state).toBe('on');
    expect((await detail('release')).proof).toEqual({ how: 'redone', ...better });
    await life.skill(at(4), 'release', { 'SKILL.md': skillText('release', '', 'Other steps.') }, 's1#2');
    expect((await one('release')).view.state).toBe('trying');
    redone.set(textOf(join(home.skills, 'release')), { ...better, came: 'same' });
    expect((await one('release')).view.state).toBe('trying');
  });

  it('used often enough in the person\'s turns and nothing went wrong: on, proved by the work', async () => {
    const { life, one, detail } = setup();
    life.session('s1', at(2), ['write it'], { skill: 'release', write: [1] });
    await life.skill(at(2, 3), 'release', { 'SKILL.md': skillText('release') }, 's1#1');
    life.session('s2', at(4), ['a', 'b', 'c', 'd'], { skill: 'release', use: [1, 2, 3, 4] });
    expect((await one('release')).view).toMatchObject({ state: 'trying', uses: { count: 4 } });
    expect((await detail('release')).proof).toEqual({ how: 'work', turns: 4, bad: 0 });
    life.session('s3', at(5), ['a', 'b', 'c', 'd'], { skill: 'release', use: [1, 2, 3, 4] });
    expect((await one('release')).view).toMatchObject({ state: 'on', uses: { count: 8, last: '2026-12-05T02:13:00.000Z' } });
  });

  it('worse in the redo: taken out of use by the program, with why; back by the person, it stays', async () => {
    const { life, home, history, one, detail, redone, textOf, proof, now } = setup();
    life.session('s1', at(2), ['one']);
    await life.skill(at(3), 'release', { 'SKILL.md': skillText('release') }, 's1#1');
    redone.set(textOf(join(home.skills, 'release')), { at: at(3, 5).toISOString(), tasks: [], came: 'worse' });
    expect(await judgeSkills(home, history, now, proof)).toEqual(['release']);
    expect((await one('release')).view.state).toBe('cut');
    expect((await detail('release')).cut).toEqual({ by: 'ruler', at: at(28).toISOString(), code: 'redone' });
    await (await one('release')).back!();
    expect((await one('release')).view.state).toBe('trying');
    expect(await judgeSkills(home, history, now, proof)).toEqual([]);
  });

  it('the drafting of instructions paused: how the work with it went is shown all the same, and one a redo found worse is out of use', async () => {
    const { life, home, history, now, one, redone, proof } = setup();
    life.session('w', at(2), ['write a skill for the release']);
    await life.skill(at(2, 3), 'release', { 'SKILL.md': skillText('release') }, 'w#1');
    for (let day = 3; day < 13; day += 1) life.session(`u${String(day)}`, at(day), ['release it', 'and again'], { skill: 'release', use: [1, 2] });
    keepGrowth(home, { kind: 'paused', at: at(20).toISOString() });
    const release = await one('release');
    expect([release.view.state, release.more().proof]).toEqual(['on', { how: 'work', turns: 20, bad: 0 }]);
    redone.set(skillText('release'), { at: at(21).toISOString(), tasks: [], came: 'worse' });
    expect(await judgeSkills(home, history, now, proof)).toEqual(['release']);
    expect((await one('release')).view.state).toBe('cut');
  });

  it('worse, and there was a version before it: that one is back in use', async () => {
    const { life, home, history, one, redone, textOf, proof, now } = setup();
    life.session('s1', at(2), ['one', 'two']);
    await life.skill(at(3), 'release', { 'SKILL.md': skillText('release') }, 's1#1');
    await life.skill(at(4), 'release', { 'SKILL.md': skillText('release', '', 'Worse steps.') }, 's1#2');
    redone.set(textOf(join(home.skills, 'release')), { at: at(4, 5).toISOString(), tasks: [], came: 'worse' });
    life.to(at(5));
    expect(await judgeSkills(home, history, now, proof)).toEqual(['release']);
    expect(textOf(join(home.skills, 'release'))).toBe(skillText('release'));
    expect((await one('release')).view.state).toBe('trying');
  });
});

describe('cut and put back, nothing lost', () => {
  it('a note, in the place it had; also one the person wrote, which rests on nothing said', async () => {
    const { life, home, one, limbs, detail, now } = setup();
    life.session('s1', at(2), ['always from the main branch']);
    const file = join(home.notes, 'person.md');
    await life.note(at(2, 3), 'person.md', 'decision', 'Deploys from main only', 'always from the main branch', 's1#1');
    writeFileSync(file, `${readFileSync(file, 'utf8')}Written by hand.\n- 2026-12-03 · fact · Works in UTC · by the person\n`);
    const before = readFileSync(file, 'utf8');
    const ids = (await limbs()).map((one) => one.id);
    for (const name of ['Deploys from main only', 'Written by hand.']) {
      await (await one(name)).cut!();
      expect(readFileSync(file, 'utf8')).not.toContain(name);
      expect((await one(name)).view.state).toBe('cut');
      expect(await detail(name)).toMatchObject({ cut: { by: 'person', at: now().toISOString() } });
      await (await one(name)).back!();
      expect(readFileSync(file, 'utf8')).toBe(before);
    }
    expect((await limbs()).map((one) => one.id)).toEqual(ids);
    expect(readFileSync(join(home.notes, RETIRED), 'utf8').trim()).toBe('');
  });

  it('one the agent let go, and one a later note took the place of, are there as cut, and can come back', async () => {
    const { life, home, one, detail } = setup();
    life.session('s1', at(2), ['always from the main branch', 'no, from release']);
    const line = '- 2026-12-02 · decision · Deploys from main only · said "always from the main branch" · from s1#1';
    writeFileSync(join(home.notes, RETIRED), `${line} · replaced 2026-12-03 by "Deploys from release"\n- 2026-12-02 · fact · Uses npm · said "with npm" · from s1#1\n`);
    mkdirSync(home.derived, { recursive: true });
    writeFileSync(join(home.derived, 'tidy.jsonl'), `${JSON.stringify({ at: at(3).toISOString(), applied: true, moved: 0, merged: 0, retired: 1, tokens: 1, hash: '0', ops: [{ op: 'retire', file: 'person.md', line, later: 'the later one' }] })}\n`);
    keepGrowth(home, { kind: 'cut', at: at(4).toISOString(), of: 'note', by: 'agent', line: '- 2026-12-02 · fact · Uses npm · said "with npm" · from s1#1', about: 'person', why: 'the lock file is of pnpm' });
    expect((await detail('Deploys from main only')).cut).toEqual({ by: 'agent', at: at(3).toISOString(), code: 'replaced', why: 'Deploys from release' });
    expect((await detail('Uses npm')).cut).toEqual({ by: 'agent', at: at(4).toISOString(), code: 'said', why: 'the lock file is of pnpm' });
    await (await one('Deploys from main only')).back!();
    expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toBe(`${line}\n`);
    expect(readFileSync(join(home.notes, RETIRED), 'utf8')).not.toContain('Deploys from main only');
  });

  it('a note of one project that tidying let go, or that was let go before the way was kept: back in that project, and not for all of them', async () => {
    const { life, home, history, shop, limbs, one, detail } = setup();
    const file = relative(home.notes, projectNotesFile(home, shop)).split('\\').join('/');
    life.session('s1', at(2), ['a few facts of the shop']);
    for (const [n, fact] of ['Built with pnpm', 'Orders are in api/orders.ts', 'Orders live in api/orders.ts', 'Data is in SQLite', 'Pictures are in assets', 'Logs go to logs', 'Ships from release', 'Prices are in cents'].entries()) await life.note(at(2, 3 + n), file, 'fact', fact, fact, 's1#1');
    const rows = (): string[] => readFileSync(join(home.notes, file), 'utf8').split('\n').filter((row) => row !== '');
    const [, orders, same, data, , , ships, prices] = rows();
    const draft = { ops: [{ op: 'retire', file, line: data, why: 'it uses another one now' }, { op: 'merge', file, keep: same, drop: [orders] }] };
    const model: Model = { ask: async () => ({ said: [{ type: 'text', text: JSON.stringify(draft) }], calls: [], cost: { in: 1, out: 1 }, finish: 'end' }) };
    life.to(at(3));
    expect(await tidyNotes({ home, model, history, now: () => at(3) })).toMatchObject({ applied: true, merged: 1, retired: 1 });
    // As versions before kept it: the change of the history alone says which notes it stood in.
    for (const [day, line, words] of [[4, ships, 'the person forgot (project): Ships from release'], [5, prices, 'note.drop (fact): Prices are in cents (they are not)']] as const) {
      life.to(at(day));
      writeFileSync(join(home.notes, file), `${rows().filter((row) => row !== line).join('\n')}\n`);
      writeFileSync(join(home.notes, RETIRED), `${readFileSync(join(home.notes, RETIRED), 'utf8')}${line!}${day === 4 ? ' · deleted 2026-12-04' : ''}\n`);
      await history.keep(words);
    }
    const cut = (await limbs()).filter((limb) => limb.state === 'cut');
    expect(cut.map(({ name, project, changed }) => [name, project, changed.slice(0, 10)])).toEqual([
      ['Data is in SQLite', shop, '2026-12-03'],
      ['Orders are in api/orders.ts', shop, '2026-12-03'],
      ['Ships from release', shop, '2026-12-04'],
      ['Prices are in cents', shop, '2026-12-05'],
    ]);
    expect((await detail('Data is in SQLite')).cut).toEqual({ by: 'agent', at: at(3).toISOString(), code: 'said', why: 'it uses another one now' });
    for (const { name } of cut) await (await one(name)).back!();
    expect(new Set(rows()).size).toBe(8);
    expect(existsSync(join(home.notes, 'person.md'))).toBe(false);
  });

  it('one nothing says the place of is there as cut, and is not put among what holds in every project', async () => {
    const { home, one } = setup();
    writeFileSync(join(home.notes, RETIRED), '- 2026-12-02 · fact · Uses npm · said "with npm" · from s1#1\n');
    const uses = await one('Uses npm');
    expect(uses.view).toMatchObject({ state: 'cut' });
    expect(uses.back).toBeUndefined();
  });

  it('a line of the instructions; one taken back as a trial is there with why', async () => {
    const { life, home, history, one, limbs, detail, now } = setup();
    life.session('s1', at(2), ['show me the files first']);
    writeFileSync(home.seed, '- First.\n- Second.\n- Third.\n');
    await (await one('Second.')).cut!();
    expect(rowsIn(seedNow(home))).toEqual(['- First.', '- Third.']);
    expect((await one('Second.')).view).toMatchObject({ kind: 'rule', state: 'cut' });
    await (await one('Second.')).back!();
    expect(rowsIn(seedNow(home))).toEqual(['- First.', '- Second.', '- Third.']);
    // On trial: cut, the change is over and what it took out is back.
    expect(await beginTrial({ home, history, now }, '- First.\n- Fourth.\n- Third.\n', { by: 'agent', began: 'asked', why: 'They asked.', from: { session: 's1', turn: 1 } })).toBeUndefined();
    expect((await one('Second.')).view.state).toBe('cut');
    expect((await detail('Second.')).cut).toMatchObject({ by: 'agent', code: 'said', why: 'They asked.' });
    await (await one('Fourth.')).cut!();
    expect(rowsIn(seedNow(home))).toEqual(['- First.', '- Second.', '- Third.']);
    expect((await limbs()).map(({ name, state }) => [name, state])).toEqual([['First.', 'on'], ['Second.', 'on'], ['Third.', 'on'], ['Fourth.', 'cut']]);
    expect((await detail('Fourth.')).cut).toMatchObject({ by: 'person' });
    expect(await takeBackTrial(home, history, now)).toBe(false);
  });

  it('a heading that a change taken back had put in is no line to put back; the lines of the person are from when they came', async () => {
    const { home, history, limbs, one, to } = setup();
    to(at(2));
    writeFileSync(home.seed, `${seedNow(home)}- Answer in Chinese.\n`);
    utimesSync(home.seed, at(2), at(2));
    await history.keep('the person changed the seed');
    to(at(21));
    expect(await beginTrial({ home, history, now: () => at(21) }, `${seedNow(home)}\n## Tone\n- The result first.\n`, { by: 'program', began: 'gathered', why: 'tone' })).toBeUndefined();
    await takeBackTrial(home, history, () => at(24));
    utimesSync(home.seed, at(27), at(27));
    expect((await limbs()).filter(({ kind }) => kind === 'rule').map(({ name, state }) => [name, state])).toEqual([['Answer in Chinese.', 'on'], ['The result first.', 'cut']]);
    expect((await one('Answer in Chinese.')).view).toMatchObject({ at: at(2).toISOString(), changed: at(2).toISOString() });
  });

  it('a skill: turned off and on; one that was removed comes back whole', async () => {
    const { life, home, one, detail } = setup();
    life.session('s1', at(2), ['one', 'two']);
    await life.skill(at(3), 'release', { 'SKILL.md': skillText('release'), 'run.sh': 'echo run\n' }, 's1#1');
    await (await one('release')).cut!();
    expect((await detail('release')).cut).toMatchObject({ by: 'person' });
    expect(existsSync(join(home.skills, 'release', 'run.sh'))).toBe(true);
    await (await one('release')).back!();
    expect((await one('release')).view.state).toBe('trying');
    await life.skill(at(4), 'release', null, 's1#2');
    expect((await one('release')).view).toMatchObject({ id: 'skill:release', state: 'cut' });
    expect((await detail('release')).cut).toMatchObject({ by: 'agent', code: 'removed' });
    await (await one('release')).back!();
    expect(readFileSync(join(home.skills, 'release', 'run.sh'), 'utf8')).toBe('echo run\n');
    expect((await one('release')).view.state).toBe('trying');
  });

  it('a schedule: set aside and going again; removed, it is set up again as it was offered', async () => {
    const { life, home, shop, one, detail } = setup();
    life.session('s1', at(2), ['summarise the log']);
    const every = { kind: 'day', at: '09:00' } as const;
    keepGrowth(home, { kind: 'offer', at: at(5).toISOString(), id: 'h-1', project: shop, task: 'Summarise the log', every, timeZone: 'UTC', budget: 300_000, seen: [{ session: 's1', turn: 1, at: at(2).toISOString() }] });
    const schedule = addSchedule(home, { project: shop, task: 'Summarise the log', every, budget: 300_000 }, at(6));
    keepGrowth(home, { kind: 'answer', at: at(6).toISOString(), offer: 'h-1', yes: true, schedule: schedule.id });
    await (await one('Summarise the log')).cut!();
    expect(readSchedules(home)[0]!.paused).toBeDefined();
    expect((await one('Summarise the log')).view.state).toBe('cut');
    await (await one('Summarise the log')).back!();
    expect(readSchedules(home)[0]!.paused).toBeUndefined();
    removeSchedule(home, schedule.id);
    expect((await detail('Summarise the log')).cut).toMatchObject({ by: 'person', code: 'removed' });
    await (await one('Summarise the log')).back!();
    expect(readSchedules(home)).toMatchObject([{ task: 'Summarise the log', budget: 300_000, project: shop }]);
    expect((await one('Summarise the log')).view).toMatchObject({ id: 'schedule:h-1', state: 'on' });
  });
});

describe('what stays the same', () => {
  it('a branch is the same one with other words, and with its first words again', async () => {
    const { home, history, limbs, notebook, now } = setup();
    const line = '- 2026-12-03 · fact · Works in UTC · by the person';
    writeFileSync(join(home.notes, 'person.md'), `${line}\n`);
    writeFileSync(home.seed, '- First.\n');
    const ids = (await limbs()).map((one) => one.id);
    const next = await notebook.edit('person', undefined, line, 'Works in Singapore time');
    expect(await changeLine({ home, history, now }, { at: 0, was: '- First.', now: '- The first.' })).toBeUndefined();
    expect((await limbs()).map(({ id, name }) => [id, name])).toEqual([[ids[0], 'The first.'], [ids[1], 'Works in Singapore time']]);
    await notebook.edit('person', undefined, next, 'Works in UTC');
    expect((await limbs()).map((one) => one.id)).toEqual(ids);
  });

  it('words that hold a key are never kept a second time', async () => {
    const { home, one } = setup();
    const key = ['sk', 'proj', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6'].join('-');
    writeFileSync(join(home.notes, 'person.md'), `The service key is ${key}\n`);
    writeFileSync(home.seed, `- Use ${key} there.\n`);
    await (await one(/^The service key/)).cut!();
    await (await one(/^Use /)).cut!();
    expect(existsSync(growthFile(home)) ? readFileSync(growthFile(home), 'utf8') : '').not.toContain(key);
    expect(readGrowth(home).some((line) => line.kind === 'cut')).toBe(false);
  });
});
